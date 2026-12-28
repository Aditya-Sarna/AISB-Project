// Service worker: stores messages' labels (given by the AI they were sent to) and counts, decides on nudges.
import { BY_NUMBER, TAG_INSTRUCTION } from "../lib/activities.js";
import { AI_SITES, DAY, FOLLOW_UP_MS, pilotConfig, SITE, startOfDay } from "../lib/common.js";
import { Store } from "../lib/db.js";
import { detectLang, hasOwnDraft } from "../lib/text.js";
import { nudgeForCopies, nudgeForLabel } from "../lib/nudges.js";
import { pickLang, text } from "../lib/ui.js";
import { connect, disconnect, send, sync } from "../lib/bridge.js";
import { settingsFrom } from "../lib/profile.js";
import { pilotJoin, pilotLeave, pilotSync } from "../lib/pilot.js";
import { pageFields, SEGMENT_KEY, startFields, storedFields, textStats } from "../lib/measures.js";

// After an update, take over from the previous version at once instead of waiting for its pages to close.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const db = new Store();
const isKey = (k) => typeof k === "string" && SEGMENT_KEY.test(k); // a page that isn't measuring yet sends none
// One at a time, so two tabs can't both pass the daily nudge limit.
let queue = Promise.resolve();
const inOrder = (fn) => { const p = queue.then(fn); queue = Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 4000))]); return p; }; // one that hangs doesn't hold up the rest

// Marks earlier copies as followed up (a message on the same site within 3 minutes) or not.
// Returns how many of today's copies had no follow-up.
async function settleCopies(site, now) {
  let unverified = 0;
  for (const c of await db.since("copies", now - 7 * DAY)) {
    if (c.followedUp === undefined) {
      if (now - c.ts > FOLLOW_UP_MS) c.followedUp = false;
      else if (c.site === site) c.followedUp = true;
      if (c.followedUp !== undefined) await db.update("copies", c.id, { followedUp: c.followedUp });
    }
    if (c.followedUp === false && c.ts >= startOfDay(now)) unverified++;
  }
  return unverified;
}

async function onPrompt(m) {
  const settings = await db.settings();
  if (settings.paused || settings.disabledSites.includes(m.site)) return { nudge: null, metrics: false };
  const record = {
    ts: m.ts, site: m.site, category: null, lang: detectLang(m.text), // the category comes with the AI's reply
    length: m.text.length, hasDraft: hasOwnDraft(m.text), firstResort: m.firstResort,
    ...(settings.trackActivity && m.signals ? { signals: m.signals } : {}),
    ...(settings.keepText ? { text: m.text } : {}),
  };
  // Asked again: it may have been saved before something went wrong.
  const saved = m.again && (await db.since("queries", m.ts)).find((q) => q.ts === m.ts && q.site === m.site && q.length === record.length);
  record.id = saved ? saved.id : await db.add("queries", record);
  const segment = settings.researchMetrics && isKey(m.segment?.key) ? m.segment.key : null;
  if (segment && !(m.again && await db.segment(segment))) await db.saveSegment(segment, storedFields({ ...startFields(m.ts, await db.lastSegment()), ...textStats(m.text, await db.lexicons()), ...pageFields(m.segment.page), site: m.site }), true);
  const unverified = await settleCopies(m.site, m.ts);
  const nudge = nudgeForCopies(await nudgeContext(record, settings, m.ts), unverified);
  return { id: record.id, metrics: settings.researchMetrics, nudge: await showable(nudge, settings, segment, m.ts) };
}
async function nudgeContext(record, settings, now) {
  return { record, settings, now, nudgesToday: await db.since("nudges", startOfDay(now)), lastNudge: (await db.since("nudges", now - DAY)).at(-1) ?? null };
}
// Saves a nudge and returns what the page needs to show it.
async function showable(nudge, settings, segment, now) {
  if (!nudge) return null;
  const id = await db.add("nudges", { ts: now, kind: nudge.kind, category: nudge.category });
  if (segment) await db.saveSegment(segment, storedFields({ nudge_kind: nudge.kind, nudge_id: String(id), nudge_ts: now }));
  const lang = pickLang(settings.uiLang);
  return {
    id, lang, category: nudge.category, message: text(lang, nudge.messageKey), why: text(lang, nudge.evidenceKey),
    labels: Object.fromEntries(["btn_try", "btn_not_now", "btn_not_this", "btn_off", "toast_why", "toast_title"].map((k) => [k, text(lang, k)])),
  };
}
// Every label comes from the AI the message was sent to (Gemini labels Gemini's, Claude labels Claude's): the number in
// the tag at the end of its reply. Without a tag the message stays unlabelled; nothing here guesses.
const wantsLabels = (s, site) => !s.paused && !s.disabledSites.includes(site) && Object.hasOwn(AI_SITES, site);
async function onLabel(m) {
  const settings = await db.settings(), category = Object.hasOwn(BY_NUMBER, m.number) ? BY_NUMBER[m.number] : null; // 1 to 38: an instruction pasted before 3.1
  if (!wantsLabels(settings, m.site) || !category) return { ok: false };
  const now = Date.now(), row = (await db.since("queries", now - DAY)).find((q) => q.id === m.id);
  if (!row || row.site !== m.site || row.labelledBy) return { ok: false };
  await db.update("queries", row.id, { labelledBy: "ai", category });
  if (settings.aiProblem && settings.aiProblem.site === row.site) await db.saveSettings({ aiProblem: null });
  const nudge = nudgeForLabel(await nudgeContext({ ...row, category }, settings, now));
  return { ok: true, nudge: await showable(nudge, settings, settings.researchMetrics && isKey(m.segment) ? m.segment : null, now) };
}
async function onLabelCheck(m) {
  if (m.reason === "in_chat" && Object.hasOwn(AI_SITES, m.site)) await db.saveSettings({ pastedInChat: { ...(await db.settings()).pastedInChat, [m.site]: Date.now() } });
  if (["no_replies", "no_tag"].includes(m.reason) && Object.hasOwn(AI_SITES, m.site)) await db.saveSettings({ aiProblem: { site: m.site, reason: m.reason } });
  return { ok: true };
}
const onLabelMode = async (m) => ({ labels: wantsLabels(await db.settings(), m.site) });
// The steps for setting up an AI, shown on its own site after "Copy and open settings", until Done or for half an hour.
async function onGuide(m) {
  const s = await db.settings(), a = AI_SITES[m.site];
  if (m.done) { await db.saveSettings({ guide: null }); return { ok: true }; }
  if (!a || s.guide?.site !== m.site || Date.now() - s.guide.ts > 30 * 60 * 1000) return null;
  const lang = pickLang(s.uiLang), t = (k, ...x) => text(lang, k, ...x);
  return { lang, title: t("guide_title", a.name), steps: [t("guide_open", a.where), t("guide_paste"), t("guide_save")], copy: t("btn_copy_instruction"), copied: t("btn_copied"), done: t("guide_done"), instruction: TAG_INSTRUCTION };
}
async function onCopy(m) {
  const s = await db.settings();
  if (m.again && (await db.since("copies", m.ts)).some((c) => c.ts === m.ts && c.site === m.site)) return { ok: true };
  if (s.trackCopies && !s.paused && !s.disabledSites.includes(m.site)) await db.add("copies", { ts: m.ts, site: m.site });
  return { ok: true };
}
// The detailed metrics of a segment, as they come in from the page. Only known fields with values of the right kind are kept.
async function onSegment(m) {
  const s = await db.settings();
  if (s.researchMetrics && !s.paused && isKey(m.key) && !(await db.saveSegment(m.key, pageFields(m.page)))) return { ok: false, error: "no_message_yet" }; // the message itself is being sent again
  return { ok: true };
}
async function onSegmentMode() { const s = await db.settings(); return { metrics: s.researchMetrics && !s.paused }; }
async function onNudgeResponse(m) {
  const segment = (await db.segments(Date.now() - DAY)).find((x) => x.nudge_id === String(m.nudgeId));
  if (segment) await db.saveSegment(segment.key, storedFields({ nudge_answer: m.response }));
  await db.update("nudges", m.nudgeId, { response: m.response, respondedAt: Date.now() });
  if (m.response === "snoozed_category" && m.category) {
    const { snoozedUntil } = await db.settings();
    await db.saveSettings({ snoozedUntil: { ...snoozedUntil, [m.category]: Date.now() + 7 * DAY } });
  }
  if (m.response === "disabled") await db.saveSettings({ nudgesEnabled: false });
  return { ok: true };
}

// ---------- Sovereign's own website ----------
// The combined report: this browser and every connected app, worked out by Sovereign on this computer.
async function onSiteReport(m) {
  if ((await pilotConfig()).recordAll) return { ok: false, error: "pilot" }; // it shows labels; the pilot shows none
  if (!(await db.bridge()).connected) return { ok: false, error: "not_connected" };
  await sync(db); // include the latest messages
  return send({ type: "report", days: m.days });
}
async function useSetup(code) {
  const change = settingsFrom(code);
  if (!change) return { ok: false, error: "bad_code" };
  await db.saveSettings(change);
  if (!(await db.bridge()).connected) return { ok: true, everywhere: false };
  await send({ type: "profile", code });
  return { ok: true, everywhere: true };
}
const site = { siteReport: onSiteReport, siteSetup: (m) => useSetup(m.code) };

const records = { prompt: onPrompt, label: onLabel, labelMode: onLabelMode, labelCheck: onLabelCheck, guide: onGuide, copy: onCopy, segment: onSegment, segmentMode: onSegmentMode, nudgeResponse: onNudgeResponse }; // from the AI sites and our pages
const actions = { bridgeConnect: () => connect(db), bridgeDisconnect: () => disconnect(db), pilotLeave: () => pilotLeave(db), pilotJoin: async (m) => { const r = await pilotJoin(db, m.code); if (r.ok) await pilotSync(db); return r; } }; // from our pages only
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  const fromOurPage = sender.url?.startsWith(chrome.runtime.getURL(""));
  const page = sender.url ? new URL(sender.url) : null, fromSite = page?.origin === SITE && ["/setup", "/report"].includes(page.pathname);
  const run = fromSite && Object.hasOwn(site, m?.type) ? site[m.type](m) : records[m?.type] && !fromSite ? inOrder(() => records[m.type](m)) : fromOurPage && actions[m?.type] ? actions[m.type](m) : null;
  if (!run) return false;
  run.then((r) => { reply(r); if (records[m.type]) { sync(db); pilotSync(db); } }, (e) => {
    console.error("Sovereign:", e);
    reply({ nudge: null, ok: false, error: String(e?.message ?? e) });
  });
  return true; // replies later
});

async function housekeeping() {
  if (!(await chrome.alarms.get("housekeeping"))) await chrome.alarms.create("housekeeping", { periodInMinutes: 60 });
  await db.purgeText(!(await db.settings()).keepText);
  await sync(db);
  await pilotSync(db);
}
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.alarms.clear("purge"); // the name used by 1.0.0
  if (!(await db.settings()).installedAt) await db.saveSettings({ installedAt: Date.now() });
  if (reason === "install") { // the website's download puts the survey answers next to the extension
    const own = await fetch(chrome.runtime.getURL("profile.json")).then((r) => r.json()).catch(() => null);
    const change = own && settingsFrom(own.code);
    if (change) await db.saveSettings({ ...change, onboarded: false });
  }
  if (reason === "install") await chrome.tabs.create({ url: chrome.runtime.getURL((await pilotConfig()).recordAll ? "dashboard.html" : "onboarding.html") });
  await housekeeping();
});
chrome.runtime.onStartup.addListener(housekeeping);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "housekeeping") return housekeeping(); });
