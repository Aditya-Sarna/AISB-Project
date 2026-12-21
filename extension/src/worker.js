// Service worker: classifies messages on this device, stores labels, decides on nudges.
import { DAY, FOLLOW_UP_MS, SITE, startOfDay } from "../lib/common.js";
import { Store } from "../lib/db.js";
import { Classifier } from "../lib/classifier.js";
import { pickNudge } from "../lib/nudges.js";
import { pickLang, text } from "../lib/ui.js";
import { connect, disconnect, send, sync } from "../lib/bridge.js";
import { settingsFrom } from "../lib/profile.js";

// After an update, take over from the previous version at once instead of waiting for its pages to close.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const db = new Store();
let classifier = null;
function loadClassifier() {
  classifier ??= fetch(chrome.runtime.getURL("model.json")).then((r) => r.json()).then((m) => new Classifier(m));
  classifier.catch(() => { classifier = null; }); // try again next time
  return classifier;
}

// One at a time, so two tabs can't both pass the daily nudge limit.
let queue = Promise.resolve();
const inOrder = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };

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
  if (settings.paused || settings.disabledSites.includes(m.site)) return { nudge: null };
  const label = (await loadClassifier()).classify(m.text);
  const record = {
    ts: m.ts, site: m.site, category: label.category, confidence: Math.round(label.confidence * 100) / 100, lang: label.lang,
    length: m.text.length, hasDraft: label.hasDraft, firstResort: m.firstResort,
    ...(settings.trackActivity && m.signals ? { signals: m.signals } : {}),
    ...(settings.keepText ? { text: m.text } : {}),
  };
  record.id = await db.add("queries", record);
  const unverified = await settleCopies(m.site, m.ts);
  const nudge = pickNudge({
    record, settings, now: m.ts,
    recent: await db.since("queries", m.ts - 7 * DAY),
    nudgesToday: await db.since("nudges", startOfDay(m.ts)),
    lastNudge: (await db.since("nudges", m.ts - DAY)).at(-1) ?? null,
  }, unverified);
  if (!nudge) return { nudge: null };
  const id = await db.add("nudges", { ts: m.ts, kind: nudge.kind, category: nudge.category });
  const lang = pickLang(settings.uiLang);
  return {
    nudge: {
      id, lang, category: nudge.category, message: text(lang, nudge.messageKey), why: text(lang, nudge.evidenceKey),
      labels: Object.fromEntries(["btn_try", "btn_not_now", "btn_not_this", "btn_off", "toast_why", "toast_title"].map((k) => [k, text(lang, k)])),
    },
  };
}
async function onCopy(m) {
  const s = await db.settings();
  if (s.trackCopies && !s.paused && !s.disabledSites.includes(m.site)) await db.add("copies", { ts: m.ts, site: m.site });
  return { ok: true };
}
async function onNudgeResponse(m) {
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

const records = { prompt: onPrompt, copy: onCopy, nudgeResponse: onNudgeResponse }; // from the AI sites and our pages
const actions = { bridgeConnect: () => connect(db), bridgeDisconnect: () => disconnect(db) }; // from our pages only
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  const fromOurPage = sender.url?.startsWith(chrome.runtime.getURL(""));
  const page = sender.url ? new URL(sender.url) : null, fromSite = page?.origin === SITE && ["/setup", "/report"].includes(page.pathname);
  const run = fromSite && Object.hasOwn(site, m?.type) ? site[m.type](m) : records[m?.type] && !fromSite ? inOrder(() => records[m.type](m)) : fromOurPage && actions[m?.type] ? actions[m.type]() : null;
  if (!run) return false;
  run.then((r) => { reply(r); if (records[m.type]) sync(db); }, (e) => {
    console.error("Sovereign:", e);
    reply({ nudge: null, ok: false, error: String(e?.message ?? e) });
  });
  return true; // replies later
});

async function housekeeping() {
  if (!(await chrome.alarms.get("housekeeping"))) await chrome.alarms.create("housekeeping", { periodInMinutes: 60 });
  await db.purgeText(!(await db.settings()).keepText);
  await sync(db);
}
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.alarms.clear("purge"); // the name used by 1.0.0
  if (!(await db.settings()).installedAt) await db.saveSettings({ installedAt: Date.now() });
  if (reason === "install") { // the website's download puts the survey answers next to the extension
    const own = await fetch(chrome.runtime.getURL("profile.json")).then((r) => r.json()).catch(() => null);
    const change = own && settingsFrom(own.code);
    if (change) await db.saveSettings({ ...change, onboarded: false });
  }
  if (reason === "install") await chrome.tabs.create({ url: chrome.runtime.getURL("onboarding.html") });
  await housekeeping();
});
chrome.runtime.onStartup.addListener(housekeeping);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "housekeeping") return housekeeping(); });
