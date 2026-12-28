#!/usr/bin/env node
// Sovereign MCP server — local, stdio, zero dependencies.
// The same server runs inside Claude, the ChatGPT desktop app and Gemini CLI; SOVEREIGN_SOURCE says which.
// Stores only labels and counts in ~/.sovereign (override with SOVEREIGN_DIR). Message text only if the user turns on save_prompts.
// On macOS it also counts time spent with AI apps in front, and how often text is copied while one is in front.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");
const crypto = require("crypto");

const store = require("./sovereign-store");
const { categoryOf, CATEGORIES, DECISIONS, RULES, CATEGORY_NAMES, CATEGORY_NUMBERS, GOALS, TASKS, TASK_NAMES, STYLES, RESPONSES, SOURCE_NAMES, cleanSignals } = require("./sovereign-labels");
const { SETUP_URL, decode, encode, profileText } = require("./sovereign-profile");
const segments = require("./sovereign-segments");
const asked = require("./sovereign-asked");
const prompts = require("./sovereign-prompts");
const pilot = require("./sovereign-pilot");
const { recorder } = require("./sovereign-input");
const { copied } = require("./sovereign-copied");
const transcript = require("./sovereign-transcript");
const { startOfDay, baselineEnd, view, compute } = require("./sovereign-metrics");

const VERSION = "3.5.7"; // kept in step with package.json by scripts/version.js
const COOLDOWN_MS = Number(process.env.SOVEREIGN_COOLDOWN_MS || 2 * 3600 * 1000);
const POLL_MS = Number(process.env.SOVEREIGN_POLL_MS || 15000);
const IDLE_LIMIT_S = 120;

const NUDGES = {
  try: {
    gentle: "Before ASSISTANT does this, try a rough first version yourself, even a few lines. Then ask for feedback on it.",
    challenge: "Try it yourself first: give it 10 minutes for a rough version, then bring it back for feedback.",
    reflect: "Looking at this answer, which part could you do yourself next time?",
    why: "You said you want to keep doing this kind of work yourself.",
  },
  decide: {
    gentle: "Before reading the answer, jot down what you'd decide and why. Then compare.",
    challenge: "Decide first: write down your choice and one reason before you read this.",
    reflect: "Would you have decided differently? What made the difference?",
    why: "You said you want to keep deciding this kind of thing yourself.",
  },
  find: {
    gentle: "Want to try finding this yourself first, then check against the answer?",
    challenge: "Find it yourself first, then check it here.",
    reflect: "Next time something like this comes up, try one search before asking.",
    why: "You said you want to keep finding things out yourself.",
  },
};
const nudgeFor = (category) => NUDGES[DECISIONS.includes(category) ? "decide" : category === "find_learn" ? "find" : "try"];
const SETUP_POSTPONE_MS = 24 * 3600 * 1000;
const AI_APPS = (process.env.SOVEREIGN_AI_APPS ||
  "Claude,ChatGPT,Perplexity,Copilot,Microsoft Copilot,Gemini,Le Chat,DeepSeek,Cursor,Codex,Antigravity")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
// An app can change its name: since December 2026 Cursor calls itself "Grok Build". Its ID stays, so that comes first.
const APP_IDS = { "com.todesktop.230313mzl4w4u92": "Cursor" }, APP_NAMES = { "grok build": "Cursor" };
const knownApp = (name, id) => APP_IDS[id] ?? APP_NAMES[String(name).toLowerCase()] ?? name;

// ---------- storage (shared with other apps' servers; see sovereign-store.js) ----------
// SOURCE names the app this server runs in. Each app's package sets it: claude, chatgpt, gemini.
let SOURCE = store.normaliseSource(process.env.SOVEREIGN_SOURCE || "claude");
const appName = () => (SOURCE_NAMES[SOURCE] || "the assistant").replace(/ \(.*\)$/, ""); // for nudge text

// A v0.1 server (an app not updated yet) writes its records into state.json and counts app time itself,
// without the tracker lock. Move its records over before reading anything, and while it is counting app time,
// don't count it here as well.
let legacyTrackerUntil = 0;
function syncLegacy(starting = false) {
  try { const r = store.migrate(); if (r && r.hadAppTime && !starting) legacyTrackerUntil = Date.now() + 60000; } catch {}
}
const FLUSH_MS = Number(process.env.SOVEREIGN_FLUSH_MS || 60000);
const PRUNE_MS = Number(process.env.SOVEREIGN_PRUNE_MS || 3600000); // saved prompts go when they're 31 days old, even in an app that stays open
let lastPrune = Date.now();
const LOCK = path.join(store.DIR, "tracker.lock");

// ---------- app-time tracker (macOS) ----------
// Every app's server could track time, which would count the same minutes two or three times. Only the
// server holding ~/.sovereign/tracker.lock counts. The others retry each tick, so one takes over when the
// owner's app closes. A newer version takes over from an older one at once: apps are updated at different times, and an
// old server left running would otherwise keep new counts from working. The old one notices at its next tick and stops.
// Seconds are batched in memory and written once a minute.
let trackerOwner = false, pending = {}, lastFlush = Date.now();
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }
function lockPid() { try { return Number(fs.readFileSync(LOCK, "utf8").split(" ")[0]); } catch { return null; } }
const MINE = `${process.pid} ${SOURCE} ${VERSION}`; // servers before 1.5.0 wrote no version
function lockIsOlder() {
  try {
    const theirs = (fs.readFileSync(LOCK, "utf8").trim().split(" ")[2] ?? "0").split(".").map(Number), ours = VERSION.split(".").map(Number);
    for (let i = 0; i < 3; i++) if ((theirs[i] || 0) !== ours[i]) return (theirs[i] || 0) < ours[i];
  } catch {}
  return false;
}
function claimLock() {
  store.ensureDir(store.DIR);
  try { const fd = fs.openSync(LOCK, "wx"); fs.writeSync(fd, MINE); fs.closeSync(fd); return true; }
  catch {
    const pid = lockPid();
    if (pid && alive(pid)) {
      if (!lockIsOlder()) return false;
      try { const next = `${LOCK}.${process.pid}.tmp`; fs.writeFileSync(next, MINE, { mode: 0o600 }); fs.renameSync(next, LOCK); return lockPid() === process.pid; } catch { return false; }
    }
    if (lockPid() === pid) { try { fs.unlinkSync(LOCK); } catch {} } // stale: its owner is gone
    try { const fd = fs.openSync(LOCK, "wx"); fs.writeSync(fd, MINE); fs.closeSync(fd); return true; } catch { return false; }
  }
}
function flush() {
  const now = Date.now();
  for (const [app, seconds] of Object.entries(pending)) store.append(SOURCE, { type: "app_time", ts: now, day: store.dayKey(now), app, seconds });
  pending = {};
  lastFlush = now;
}
function releaseLock() {
  stopCopyWatcher();
  if (!trackerOwner) return;
  try { flush(); } catch {}
  if (lockPid() === process.pid) { try { fs.unlinkSync(LOCK); } catch {} }
  trackerOwner = false;
}

function sh(cmd) {
  return new Promise((res) => execFile("/bin/sh", ["-c", cmd], { timeout: 4000 }, (err, out) => res(err ? "" : String(out))));
}
async function frontApp() {
  if (process.env.SOVEREIGN_FRONT_APP_CMD) return (await sh(process.env.SOVEREIGN_FRONT_APP_CMD)).trim().replace(/^.*$/s, (n) => knownApp(n));
  if (process.platform !== "darwin") return null;
  const out = await sh("lsappinfo info -only name -only bundleid \"$(lsappinfo front)\"");
  const m = out.match(/"LSDisplayName"\s*=\s*"([^"]+)"/) ?? out.match(/=\s*"([^"]+)"/), id = out.match(/"CFBundleIdentifier"\s*=\s*"([^"]+)"/);
  return m ? knownApp(m[1], id?.[1]) : null;
}
async function idleSeconds() {
  if (process.env.SOVEREIGN_FRONT_APP_CMD || process.platform !== "darwin") return 0;
  const out = await sh("ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {print $NF; exit}'");
  const ns = Number(out.trim());
  return Number.isFinite(ns) ? ns / 1e9 : 0;
}
const trackerSupported = () => process.platform === "darwin" || !!process.env.SOVEREIGN_FRONT_APP_CMD;
async function tick(first = false) {
  syncLegacy();
  try { segments.takeDrafts(); } catch {}
  if (Date.now() - lastPrune >= PRUNE_MS) { lastPrune = Date.now(); try { prompts.prune(); } catch {} }
  if (store.readSettings().settings.paused) return;
  if (trackerOwner && lockPid() !== process.pid) { trackerOwner = false; pending = {}; stopCopyWatcher(); } // another server took over
  if (!trackerOwner) trackerOwner = claimLock();
  if (!trackerOwner) return;
  startCopyWatcher();
  const app = await frontApp();
  if (!first && Date.now() >= legacyTrackerUntil && app && AI_APPS.includes(app.toLowerCase()) && (await idleSeconds()) <= IDLE_LIMIT_S) {
    pending[app] = (pending[app] || 0) + POLL_MS / 1000;
  }
  if (Date.now() - lastFlush >= FLUSH_MS) flush();
}

// ---------- activity watcher (macOS) ----------
// While an AI app is in front it counts copies and mouse clicks, and it counts how often you leave the app and for
// how long. It reads only the clipboard's change counter, macOS's click counter and the front app's name, never what
// was copied or clicked, and needs no macOS permission. One long-running osascript process polls
// twice a second and prints a line per change; it quits by itself if this server dies. Only the tracker-lock
// owner runs it, so a copy isn't counted once per app. Copies in browsers are the Chrome extension's job.
// With the detailed metrics on, it's started with "detail" and also reads macOS's key and scroll counters (how many, never
// which key) and whether anyone is at the computer. It also adds up how far scroll
// events moved, in pixels, which macOS shares without a permission. Without "detail" none of this is read. With "text" as well
// (the user allowed it) it reads the text copied in an AI app; passwords marked as such by password managers are skipped. See sovereign-copied.js.
const COPY_WATCH_JXA = `var IDS = ${JSON.stringify(APP_IDS)}, NAMES = ${JSON.stringify(APP_NAMES)};
ObjC.import('AppKit'); ObjC.import('unistd'); ObjC.import('CoreGraphics');
function run(argv) {
  var parent = $.getppid(), pb = $.NSPasteboard.generalPasteboard, ws = $.NSWorkspace.sharedWorkspace, last = pb.changeCount;
  var clicks = function () { return $.CGEventSourceCounterForEventType(0, 1); }, seen = clicks(), front = null;
  var detail = argv[0] === "detail", count = function (t) { return $.CGEventSourceCounterForEventType(0, t); }, ago = function (t) { return $.CGEventSourceSecondsSinceLastEventType(0, t); };
  var keys = detail ? count(10) : 0, scrolls = detail ? count(22) : 0, active = null, beat = 0;
  var text = argv[1] === "text", ai = String(argv[2] || "").split(","), inAI = false, px = 0, top = 0, moved = 0, nsapp = null;
  if (detail) try {
    nsapp = $.NSApplication.sharedApplication;
    $.NSEvent.addGlobalMonitorForEventsMatchingMaskHandler(1 << 22, function (e) { var d = Number(e.scrollingDeltaY); if (isFinite(d)) { moved++; px += d; if (Math.abs(px) > Math.abs(top)) top = px; } });
  } catch (e) { nsapp = null; }
  // Scroll events only arrive while the app's own event queue is read; delay() doesn't do that.
  var wait = function () {
    if (!nsapp) return delay(0.5);
    var end = $.NSDate.dateWithTimeIntervalSinceNow(0.5);
    while (end.timeIntervalSinceNow > 0) { var ev = nsapp.nextEventMatchingMaskUntilDateInModeDequeue(0xffffffff, end, $('kCFRunLoopDefaultMode'), true); if (!ev.isNil()) nsapp.sendEvent(ev); }
  };
  var read = function () {
    try {
      if (pb.accessBehavior === 3) return undefined; // the user told macOS no
      var types = ObjC.deepUnwrap(pb.types) || [], s = pb.stringForType("public.utf8-plain-text");
      if (types.some(function (t) { return /Concealed|Transient/.test(t); }) || s.isNil()) return undefined;
      return ObjC.unwrap(s).slice(0, 200000);
    } catch (e) { return undefined; }
  };
  while ($.getppid() === parent) {
    wait();
    var c = pb.changeCount, k = clicks(), a = ws.frontmostApplication, app = a.isNil() ? "" : ObjC.unwrap(a.localizedName) || "", out;
    if (app) app = IDS[a.bundleIdentifier.isNil() ? "" : ObjC.unwrap(a.bundleIdentifier)] || NAMES[app.toLowerCase()] || app;
    out = { app: app };
    inAI = ai.indexOf(app.toLowerCase()) >= 0;
    if (c !== last) { out.n = c - last; last = c; if (text && inAI) out.text = read(); }
    if (k > seen) out.clicks = k - seen;
    seen = k;
    if (detail) {
      var kn = count(10), sn = count(22), here = ago(4294967295) < ${IDLE_LIMIT_S};
      if (kn > keys) { out.keys = kn - keys; out.keyAgo = ago(10); }
      if (sn > scrolls || moved) { out.scrolls = Math.max(1, sn - scrolls); if (moved) { out.px = Math.round(px); out.top = Math.round(top); } }
      px = top = moved = 0;
      keys = kn; scrolls = sn; out.active = here;
      if (here !== active || ++beat >= 60) { out.beat = 1; beat = 0; }
      active = here;
    }
    if (app !== front || out.n || out.clicks || out.keys || out.scrolls || out.beat) console.log(JSON.stringify(out));
    front = app;
  }
}`;
// Running totals in activity.json, so every app's server can work out what happened since its own last request.
const ACTIVITY_FILE = path.join(store.DIR, "activity.json");
const readActivity = () => { const a = store.readJson(ACTIVITY_FILE).value || {}; return { clicks: Number(a.clicks) || 0, switches: Number(a.switches) || 0, away: Number(a.away) || 0, ts: Number(a.ts) || 0 }; };
let inAI = false, leftAt = null, previous = null; // previous: { ts, activity } at this server's last request
function countActivity(isAI, clicks) {
  const a = readActivity(), now = Date.now();
  let changed = false;
  if (isAI && clicks > 0) { a.clicks += Math.min(clicks, 100); changed = true; }
  if (inAI && !isAI) { a.switches++; leftAt = now; changed = true; if (inAI !== true && segments.isOn()) store.append(SOURCE, { type: "switch", ts: now, app: inAI }); }
  if (isAI && leftAt) { a.away += (now - leftAt) / 1000; leftAt = null; changed = true; }
  inAI = isAI;
  if (!changed) return;
  const tmp = `${ACTIVITY_FILE}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify({ ...a, ts: now }), { mode: 0o600 }); fs.renameSync(tmp, ACTIVITY_FILE); } catch {}
}
function signalsNow() {
  const now = Date.now(), a = readActivity(), p = previous;
  previous = { ts: now, a };
  if (!p) return null; // the first request since the app opened has nothing to compare with
  const watched = copyWatchSupported() && a.ts && a.clicks >= p.a.clicks && a.switches >= p.a.switches;
  return cleanSignals({ gap: (now - p.ts) / 1000, ...(watched ? { clicks: a.clicks - p.a.clicks, switches: a.switches - p.a.switches, away: a.away - p.a.away } : {}) });
}
let copyWatcher = null, watcherMode = "";
const saveInput = (r) => { try { segments.logInput(r); } catch {} };
const input = recorder(saveInput);
let wasGoing = false;
setInterval(() => { // an export can come from another app's server, so it goes through a file
  const now = trackerOwner ? input.going() : [];
  if (!now.length && !wasGoing) return;
  if (trackerOwner) try { segments.saveNow(now); } catch {}
  wasGoing = now.length > 0;
}, 1000).unref();
const clip = copied({ write: saveInput, chats: segments.openChats, reply: transcript.lastReply });
const wantDetail = (s) => s.researchMetrics && s.trackActivity && !s.paused;
const copyWatchSupported = () => process.platform === "darwin" || !!process.env.SOVEREIGN_COPY_WATCH_CMD;
function onCopyLine(line) {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  const n = Number(m.n), app = (m.app = knownApp(String(m.app || ""))), isAI = AI_APPS.includes(app.toLowerCase());
  const s = store.readSettings().settings;
  const text = segments.wantsText(s);
  if (wantDetail(s)) input.line(m, isAI, Date.now(), text); else input.stop();
  if (text && isAI && m.text) clip.copy(m.text, app);
  if (s.paused) { leftAt = null; return; }
  if (s.trackActivity) countActivity(isAI && app, Number(m.clicks));
  if (!(n > 0) || !isAI || s.trackCopies === false) return;
  store.append(SOURCE, { type: "copy", ts: Date.now(), app, count: Math.min(n, 20) });
}
function startCopyWatcher() {
  if (!copyWatchSupported()) return;
  const s = store.readSettings().settings, mode = segments.wantsText(s) ? "detail text" : wantDetail(s) ? "detail" : "";
  if (copyWatcher && mode !== watcherMode) stopCopyWatcher(); // the setting changed
  if (copyWatcher) return;
  watcherMode = mode;
  const cmd = process.env.SOVEREIGN_COPY_WATCH_CMD;
  const child = cmd ? spawn("/bin/sh", ["-c", cmd], { stdio: ["ignore", "pipe", "pipe"] })
    : spawn("osascript", ["-l", "JavaScript", "-e", COPY_WATCH_JXA, ...(mode ? [mode.split(" ")[0], mode.split(" ")[1] ?? "", AI_APPS.join(",")] : [])], { stdio: ["ignore", "pipe", "pipe"] });
  let rest = "";
  const read = (chunk) => { // osascript's console.log writes to stderr
    rest += chunk;
    let i;
    while ((i = rest.indexOf("\n")) >= 0) { const l = rest.slice(0, i).trim(); rest = rest.slice(i + 1); if (l) onCopyLine(l); }
  };
  child.stdout.setEncoding("utf8"); child.stdout.on("data", read);
  child.stderr.setEncoding("utf8"); child.stderr.on("data", read);
  child.on("error", () => {});
  child.on("exit", () => { if (copyWatcher === child) copyWatcher = null; }); // restarted on the next tick
  copyWatcher = child;
}
function stopCopyWatcher() {
  input.stop();
  if (!copyWatcher) return;
  try { copyWatcher.kill(); } catch {}
  copyWatcher = null;
}

// ---------- logic ----------
// Checking the limits and writing a nudge must happen as one step across apps, or two apps logging at the same
// moment could both see room for one more nudge. A lock file makes it one step; it's held for a few milliseconds.
function pickNudge(category, task, cfg, workedFirst) {
  if (cfg.settings.excludedTasks.includes(task)) return { nudge: null, reason: "excluded_task" };
  if (workedFirst) return { nudge: null, reason: "worked_on_it_first" }; // a nudge to try first would make no sense
  return store.withLock(".nudge.lock", 500, () => pickNudgeLocked(category, cfg, view(Math.min(startOfDay(), Date.now() - COOLDOWN_MS))), { nudge: null, reason: "busy" });
}
function pickNudgeLocked(category, cfg, v) {
  const s = cfg.settings, now = Date.now();
  if (s.paused || !s.nudgesEnabled) return { nudge: null, reason: s.paused ? "paused" : "nudges_off" };
  if (now < baselineEnd(cfg)) return { nudge: null, reason: "baseline_week" };
  if (!s.goals.includes(category)) return { nudge: null, reason: "not_a_goal_category" };
  if (cfg.snoozed.includes(category)) return { nudge: null, reason: "category_snoozed" };
  // Limits count nudges from every app, so two apps together still show at most maxNudgesPerDay.
  const today = v.nudges.filter((n) => n.ts >= startOfDay());
  if (today.length >= s.maxNudgesPerDay) return { nudge: null, reason: "daily_limit" };
  const last = v.nudges[v.nudges.length - 1];
  if (last && now - last.ts < COOLDOWN_MS) return { nudge: null, reason: "cooldown" };
  const n = { type: "nudge", id: crypto.randomBytes(4).toString("hex"), ts: now, category };
  store.append(SOURCE, n);
  const style = STYLES.includes(s.nudgeStyle) ? s.nudgeStyle : "gentle";
  const text = {
    message: nudgeFor(category)[style].replace("ASSISTANT", appName()),
    why: nudgeFor(category).why,
    show: style === "reflect" ? "after_answer" : "before_answer",
  };
  return { nudge: { id: n.id, category, style, ...text, options: RESPONSES }, reason: "shown" };
}

function summary(period) {
  const cfg = store.readSettings(), s = cfg.settings, now = Date.now();
  const m = compute(cfg, { from: period === "today" ? startOfDay(now) : now - 7 * store.DAY, now, pending });
  const macOnly = "not available on this computer (macOS only)";
  return {
    period,
    setup_done: s.setupDone,
    requests: m.total,
    without_a_label: m.unlabelled,
    without_a_label_help: "Counted, but left out of the mix and the scores: a browser message its AI gave no label, or a request from before Sovereign 2.0, which used other labels.",
    not_counted: { requests: m.notCounted, because_you_hand_these_to_ai: s.excludedTasks.map((t) => TASK_NAMES[t]) },
    by_task: m.byTask,
    mix_percent: m.mix,
    requests_by_category: Object.fromEntries(CATEGORIES.map((c) => [`${CATEGORY_NUMBERS[c]}. ${CATEGORY_NAMES[c]}`, m.counts[c]])),
    ...(store.EDITION.recordAll ? {} : { // the pilot only records
    reliance_score: m.reliance.score,
    reliance_score_help: "0 to 100, across every app. Adds up three habits: asking for work you want to keep doing yourself (60%), asking for it without working on it first (25%), and copying answers without a follow-up (15%). Lower means you are doing more yourself. For comparing you with yourself over time; it is not a clinical or validated measure.",
    reliance_parts: m.reliance.parts,
    reliance_score_period_before: m.previous }),
    behaviour: s.trackActivity ? m.behaviour : "off",
    behaviour_help: "What happened between requests. null = not measured, which is not zero. measured_requests = how many requests each number is based on; say so when it's far below the total. Typing and pastes in the plugins need the research metrics. There, pastes counts messages with a paste.",
    handoff_score: m.score,
    handoff_score_help: "Share of labelled requests in the categories you want to keep doing yourself. Lower means you are doing more yourself.",
    by_app: m.byApp,
    own_attempt_included_percent: m.ownAttempt,
    tried_first_percent: m.triedFirst,
    goal_category_day_streak: m.streak,
    nudges_shown: m.nudgesShown,
    nudges_accepted: m.nudgesAccepted,
    minutes_in_ai_apps: trackerSupported() ? m.minutes : macOnly,
    copies_from_ai_apps: s.trackCopies === false ? "off" : !copyWatchSupported() && !m.copies.total ? macOnly : {
      ...m.copies,
      help: "Times text was copied while an AI desktop app was in front, plus answers copied on AI websites if the browser extension is connected. What was copied is never read or stored. Without follow-up = no request was logged in the 3 minutes after, so the answer may have been used unchecked.",
    },
    goals: s.goals.map((g) => CATEGORY_NAMES[g]),
    nudge_style: s.nudgesEnabled ? s.nudgeStyle : "off",
    in_baseline_week: now < baselineEnd(cfg),
    nudges_start: store.dayKey(baselineEnd(cfg)),
    paused: s.paused,
  };
}

const profile = () => { try { return store.readSettings().settings.profile; } catch { return null; } };
// Keeps the profile section of this app's own skill file in step with the survey answers.
function syncSkill() {
  for (const f of [["skills", "sovereign-check", "SKILL.md"], ["GEMINI.md"]]) store.writeProfile(path.join(__dirname, "..", ...f), profile());
}
function setupNeeded(cfg) {
  return !store.EDITION.recordAll && !cfg.settings.setupDone && Date.now() >= (cfg.settings.setupPostponedUntil || 0);
}

// ---------- tools ----------
const TOOLS = [
  {
    name: "sovereign_setup",
    title: "Save Sovereign setup",
    annotations: { title: "Save Sovereign setup", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description: "Save the user's answers to the Sovereign setup questions (fixed options only, never free text), or postpone setup for a day. Call when a Sovereign result says setup_needed, or when the user asks to redo their setup.",
    inputSchema: {
      type: "object",
      properties: {
        excluded_tasks: { type: "array", items: { type: "string", enum: TASKS.filter((t) => t !== "other") }, description: "Question 1: tasks the user is happy to hand to AI, which won't count toward dependency. Empty if none." },
        nudge_style: { type: "string", enum: [...STYLES, "off"], description: "Question 2: gentle = a suggestion before the answer; challenge = try it first; reflect = a question after the answer; off = no nudges, just the weekly numbers." },
        max_nudges_per_day: { type: "integer", minimum: 1, maximum: 3, description: "Question 3: at most 1, 2 or 3 nudges a day. Leave out when nudge_style is off." },
        code: { type: "string", description: "The setup code from the website survey (starts with SV1-). It sets everything, for every app on this computer; leave the other fields out." },
        postpone: { type: "boolean", description: "True if the user said 'later'. Setup is offered again after a day." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sovereign_log",
    _meta: { "anthropic/alwaysLoad": true }, // Claude Code hides tools until the AI searches for them; this one is needed for every message
    title: "Log a request label",
    annotations: { title: "Log a request label", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description:
      "Record what kind of work the user's current request asks for (a label only, never the message text) and get back a nudge to show, if one is due. Call once for every user message, before answering it, also for greetings, thanks and short follow-ups.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: CATEGORIES, description: RULES },
        own_attempt: { type: "boolean", description: "True if the message includes the user's own draft, code, answer or attempt." },
        tried_first: { type: "boolean", description: "True if the user says they already tried or thought it through themselves first." },
        follow_up: { type: "boolean", description: "True if the message continues the task before it (a correction, an answer, 'yes', 'thanks'). It gets that task's category and no nudge." },
        ref: { type: "string", pattern: "^[0-9a-f]{8}$", description: "The reference in Sovereign's reminder for this message, if there is one." },
        numbers: { type: "string", description: "The numbers in Sovereign's reminder, copied exactly, if there are any. They are lengths, counts and times." },
        late: { type: "boolean", description: "Only when Sovereign asks for a label after the answer." },
        task: { type: "string", enum: TASKS, description: "What the request is about: coding = code and technical work; admin = emails, forms, scheduling, translating or reformatting; research = finding and checking information; work = work documents, reports, presentations; study = schoolwork, coursework, learning a subject; creative = stories, poems, personal writing; personal = relationships, health, life choices; other = none of these." },
      },
      required: ["category", "task"],
      additionalProperties: false,
    },
  },
  {
    name: "sovereign_nudge_response",
    title: "Record a nudge answer",
    annotations: { title: "Record a nudge answer", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description: "Record what the user did with a nudge: accepted (will try it), dismissed (not now), snoozed_category (no more nudges for this kind of task), disabled (turn off nudges).",
    inputSchema: {
      type: "object",
      properties: {
        nudge_id: { type: "string" },
        response: { type: "string", enum: RESPONSES },
      },
      required: ["nudge_id", "response"],
      additionalProperties: false,
    },
  },
  {
    name: "sovereign_usage",
    title: "See my AI use",
    annotations: { title: "See my AI use", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    description: "Get the user's Sovereign summary: mix of request types, hand-off score, own-attempt rate, streak, nudges, minutes spent in AI apps and copies made from them (macOS). Use when the user asks how their AI use is going or for their weekly review.",
    inputSchema: {
      type: "object",
      properties: { period: { type: "string", enum: ["today", "week"], default: "week" } },
      additionalProperties: false,
    },
  },
  {
    name: "sovereign_settings",
    title: "Read or change Sovereign settings",
    annotations: { title: "Read or change Sovereign settings", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    description: "Read or change Sovereign settings. Call with no arguments to read. Only change settings when the user asks. delete_all_data erases everything stored.",
    inputSchema: {
      type: "object",
      properties: {
        goals: { type: "array", items: { type: "string", enum: GOALS }, description: "Categories the user wants to keep doing themselves; nudges only cover these. Meanings are in sovereign_log." },
        excluded_tasks: { type: "array", items: { type: "string", enum: TASKS.filter((t) => t !== "other") }, description: "Tasks the user is happy to hand to AI: they don't count toward dependency and get no nudges." },
        nudge_style: { type: "string", enum: STYLES },
        nudges_enabled: { type: "boolean" },
        max_nudges_per_day: { type: "integer", minimum: 0, maximum: 5 },
        paused: { type: "boolean" },
        track_activity: { type: "boolean", description: "Count clicks, switches away and time between requests (never what was clicked). The research metrics also count key presses and scrolling, never which keys, only while this is on." },
        research_metrics: { type: "boolean", description: "Record the detailed research metrics (lengths, punctuation and emotion-word counts, timings, never text). Off unless the user turns it on." },
        read_copied_text: { type: "boolean", description: "For the research metrics on macOS: read text copied in AI apps to measure its length, how much of the reply it is, and whether it is code. Compared in memory, never stored. Off unless the user turns it on; needs research_metrics, track_activity and track_copies." },
        save_prompts: { type: "boolean", description: "Save the exact text of the user's prompts on this computer for 31 days, not encrypted. Works in apps with Sovereign's prompt hook. When the user turns it on, tell them prompts can hold passwords and other people's details. Turning it off keeps what was saved until it is 31 days old, unless they run `sovereign prompts delete --yes`." },
        track_copies: { type: "boolean", description: "Count copies made while an AI desktop app is in front (never what was copied)." },
        unsnooze_all: { type: "boolean" },
        delete_all_data: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
];
const PDF_TOOL = {
  name: "sovereign_pdf",
  title: "Save my data as a PDF",
  annotations: { title: "Save my data as a PDF", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  description: "Save the user's Sovereign data as two PDFs in their Downloads folder: every message from the desktop AI apps on this computer with its metrics (saved_to), and the same messages with their label's number (labels_saved_to). Call it when the user asks for it, for example \"give pdf\", \"give me my PDF\" or \"export my Sovereign data\". It takes a few seconds. Then tell the user in one line where both files are, and don't open or read them, or say what the numbers stand for. The browser extension makes its own PDF, with the button on its page.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};
const LABELS_TOOL = {
  name: "sovereign_labels",
  title: "Save my labels",
  annotations: { title: "Save my labels", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  description: "Save a table in the user's Downloads folder with every prompt from the desktop AI apps on this computer and its label's number, nothing else. Call it when the user asks for it, for example \"give labels\" or \"export my labels\". Then tell the user in one line where the file is and how many messages have no label. Don't open or read it, and don't say what the numbers stand for. The browser extension has its own button for this.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};

// Claude's ordinary chats run in the cloud, so the words the pilot saves have to come with the label.
const WORDS = store.EDITION.recordAll && /^claude/.test(SOURCE);
if (WORDS) {
  const log = TOOLS.find((t) => t.name === "sovereign_log");
  log.description = log.description.replace("(a label only, never the message text)", "(a label; the message's words only if Sovereign's reminder asks for them)");
  Object.assign(log.inputSchema.properties, {
    message: { type: "string", description: "Only when Sovereign's reminder asks for it: the user's message exactly as they wrote it, with the same spelling, capitals, punctuation and line breaks. Leave out anything that was added around it, such as tags, dates or reminders. If it is longer than 4000 characters, its first 4000. It is saved on the user's own computer; the user agreed to that." },
    attachment: { type: "boolean", description: "Only together with message: true if a file or picture came with it." },
  });
}

// The pilot only records: no setup, nudges, scores or switches. Pausing and deleting stay.
const PILOT_TOOLS = () => TOOLS.filter((t) => !["sovereign_setup", "sovereign_nudge_response"].includes(t.name)).map((t) => (t.name !== "sovereign_settings" ? t : {
  ...t, inputSchema: { ...t.inputSchema, properties: Object.fromEntries(["paused", "delete_all_data"].map((k) => [k, t.inputSchema.properties[k]])) },
})).concat(PDF_TOOL, LABELS_TOOL);
let making = null; // the PDF being made: a second call gets the same one, and the server doesn't stop before it's saved

function callTool(name, a = {}) {
  syncLegacy();
  switch (name) {
    case "sovereign_log": {
      a = { ...a, category: categoryOf(a.category) ?? a.category }; // a chat opened before 3.1 still has the old list
      if (!CATEGORIES.includes(a.category)) throw new Error(`category must be one of ${CATEGORIES.join(", ")}`);
      const task = TASKS.includes(a.task) ? a.task : "other";
      const cfg = store.readSettings();
      if (cfg.settings.paused) return { logged: false, nudge: null, reason: "paused" };
      const ref = asked.REF.test(a.ref) ? a.ref : null;
      if (ref && store.readAll(Date.now() - store.DAY, SOURCE).some((r) => r.type === "request" && r.ref === ref && r.category)) return { logged: true, nudge: null, reason: "already_logged" };
      const signals = cfg.settings.trackActivity ? signalsNow() : null;
      const chatMessage = segments.fromChat(SOURCE, ref);
      store.append(SOURCE, { type: "request", ts: Date.now(), ...(chatMessage ? { chat: true } : {}), category: a.category, task, ownAttempt: !!a.own_attempt, triedFirst: !!a.tried_first, ...(a.follow_up === true ? { followUp: true } : {}), ...(ref ? { ref } : {}), ...(signals ? { signals } : {}) });
      const { nudge, reason } = a.follow_up === true || a.late === true ? { nudge: null, reason: a.late === true ? "logged_late" : "follow_up" } : pickNudge(a.category, task, cfg, !!(a.own_attempt || a.tried_first));
      const out = { logged: true, category: CATEGORY_NAMES[a.category], category_number: CATEGORY_NUMBERS[a.category], task: TASK_NAMES[task], counted: !cfg.settings.excludedTasks.includes(task), nudge, reason };
      try { segments.onLogged(SOURCE, nudge, { ref, numbers: a.numbers, message: { text: a.message, attachment: a.attachment } }); } catch {}
      pilot.kick();
      if (reason === "baseline_week") out.note = `First week: only watching. Nudges start ${store.dayKey(baselineEnd(cfg))}.`;
      if (setupNeeded(cfg)) { out.setup_needed = true; out.setup_url = SETUP_URL; }
      return out;
    }
    case "sovereign_setup": {
      if (a.code !== undefined) {
        const p = decode(a.code);
        if (!p) throw new Error(`That isn't a valid setup code. Get one at ${SETUP_URL}`);
        const done = store.applyProfile(p);
        if (process.env.SOVEREIGN_SYNC_SKILL === "1") syncSkill();
        return { saved: true, applies_to: "every app with Sovereign on this computer", about_the_user: profileText(done.settings.profile), nudges_start: store.dayKey(baselineEnd(done)) };
      }
      if (a.postpone) {
        store.updateSettings((c) => { c.settings.setupPostponedUntil = Date.now() + SETUP_POSTPONE_MS; });
        return { postponed: true, offered_again_after: new Date(Date.now() + SETUP_POSTPONE_MS).toLocaleString() };
      }
      if (![...STYLES, "off"].includes(a.nudge_style)) throw new Error("nudge_style must be gentle, challenge, reflect or off");
      const ex = Array.isArray(a.excluded_tasks) ? a.excluded_tasks : [];
      if (ex.some((t) => !TASKS.includes(t) || t === "other")) throw new Error(`excluded_tasks must be from ${TASKS.filter((t) => t !== "other").join(", ")}`);
      if (a.nudge_style !== "off" && !(Number.isInteger(a.max_nudges_per_day) && a.max_nudges_per_day >= 1 && a.max_nudges_per_day <= 3)) throw new Error("max_nudges_per_day must be 1, 2 or 3");
      const cfg = store.updateSettings((c) => {
        const s = c.settings;
        s.excludedTasks = [...new Set(ex)];
        s.nudgesEnabled = a.nudge_style !== "off";
        if (a.nudge_style !== "off") { s.nudgeStyle = a.nudge_style; s.maxNudgesPerDay = a.max_nudges_per_day; }
        s.setupDone = true;
        s.setupPostponedUntil = 0;
      });
      const s = cfg.settings;
      return {
        saved: true,
        not_counted: s.excludedTasks.map((t) => TASK_NAMES[t]),
        nudges: s.nudgesEnabled ? `${s.nudgeStyle}, at most ${s.maxNudgesPerDay} a day` : "off (weekly numbers only)",
        nudges_start: store.dayKey(baselineEnd(cfg)),
      };
    }
    case "sovereign_nudge_response": {
      const n = view().byId[a.nudge_id];
      if (!n) throw new Error("unknown nudge_id");
      if (!RESPONSES.includes(a.response)) throw new Error(`response must be one of ${RESPONSES.join(", ")}`);
      store.append(SOURCE, { type: "nudge_response", ts: Date.now(), id: n.id, response: a.response });
      try { segments.onNudgeAnswer(SOURCE, n.id, a.response); } catch {}
      const cfg = store.updateSettings((c) => {
        if (a.response === "snoozed_category" && n.category && !c.snoozed.includes(n.category)) c.snoozed.push(n.category);
        if (a.response === "disabled") c.settings.nudgesEnabled = false;
      });
      return { recorded: true, nudges_enabled: cfg.settings.nudgesEnabled, snoozed: cfg.snoozed.map((c) => CATEGORY_NAMES[c]) };
    }
    case "sovereign_pdf":
      return (making ??= require("./sovereign-pdf").savePdf().finally(() => { making = null; }));
    case "sovereign_labels":
      return require("./sovereign-pdf").saveLabels();
    case "sovereign_usage":
      return summary(a.period === "today" ? "today" : "week");
    case "sovereign_settings": {
      if (a.delete_all_data) { pending = {}; store.deleteAll(); store.readSettings(); return { deleted: true }; }
      const change = Object.keys(a).some((k) => a[k] !== undefined);
      const cfg = !change ? store.readSettings() : store.updateSettings((c) => {
        const s = c.settings;
        if (Array.isArray(a.goals)) s.goals = [...new Set(a.goals.filter((g) => GOALS.includes(g)))];
        if (Array.isArray(a.excluded_tasks)) s.excludedTasks = [...new Set(a.excluded_tasks.filter((t) => TASKS.includes(t) && t !== "other"))];
        if (STYLES.includes(a.nudge_style)) s.nudgeStyle = a.nudge_style;
        if (typeof a.nudges_enabled === "boolean") s.nudgesEnabled = a.nudges_enabled;
        if (Number.isInteger(a.max_nudges_per_day) && a.max_nudges_per_day >= 0 && a.max_nudges_per_day <= 5) s.maxNudgesPerDay = a.max_nudges_per_day;
        if (typeof a.paused === "boolean") s.paused = a.paused;
        if (typeof a.track_activity === "boolean") s.trackActivity = a.track_activity;
        if (typeof a.research_metrics === "boolean") s.researchMetrics = a.research_metrics;
        if (typeof a.read_copied_text === "boolean") s.copiedText = a.read_copied_text;
        if (typeof a.save_prompts === "boolean") s.promptText = a.save_prompts;
        if (typeof a.track_copies === "boolean") s.trackCopies = a.track_copies;
        if (a.unsnooze_all) c.snoozed = [];
      });
      const s = cfg.settings;
      if (store.EDITION.recordAll) return {
        edition: "pilot: everything is recorded, there are no nudges, scores or other settings", paused: s.paused,
        exact_prompts_kept_for_days: prompts.DAYS, data_folder: store.DIR, this_app: SOURCE_NAMES[SOURCE] || SOURCE, pilot: pilot.status(),
      };
      return {
        goals: s.goals.map((g) => CATEGORY_NAMES[g]), not_counted: s.excludedTasks.map((t) => TASK_NAMES[t]),
        nudges_enabled: s.nudgesEnabled, nudge_style: s.nudgeStyle, max_nudges_per_day: s.maxNudgesPerDay, setup_done: s.setupDone,
        paused: s.paused, snoozed: cfg.snoozed.map((c) => CATEGORY_NAMES[c]),
        nudges_start: store.dayKey(baselineEnd(cfg)), data_folder: store.DIR, this_app: SOURCE_NAMES[SOURCE] || SOURCE,
        app_time_tracking: trackerSupported() ? "on" : "not available on this computer (macOS only)",
        setup_code: s.profile ? encode(s.profile) : null, setup_url: SETUP_URL,
        activity_tracking: s.trackActivity ? "on" : "off", research_metrics: s.researchMetrics ? "on" : "off",
        read_copied_text: !s.copiedText ? "off" : segments.wantsText(s) ? "on" : "on, but waiting for research_metrics, track_activity and track_copies",
        save_prompts: s.promptText ? `on: exact prompts are kept for ${prompts.DAYS} days in ${path.join(store.DIR, "prompts")}` : "off",
        pilot: pilot.status(),
        copy_tracking: !copyWatchSupported() ? "not available on this computer (macOS only)" : s.trackCopies === false ? "off" : "on",
      };
    }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

// ---------- JSON-RPC over stdio ----------
function send(msg) { process.stdout.write(JSON.stringify(msg) + "\n"); }
function handle(msg) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
  const { id, method, params } = msg;
  if (id === undefined || id === null) return; // notification
  try {
    if (method === "initialize") {
      if (SOURCE === "claude" && /cursor/i.test(params?.clientInfo?.name)) SOURCE = "cursor"; // Cursor also starts Claude Code's plugins
      return send({ jsonrpc: "2.0", id, result: {
        protocolVersion: (params && params.protocolVersion) || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "sovereign", version: VERSION },
        instructions: `Sovereign helps the user notice over-reliance on AI. Log a category label for every user message with sovereign_log; never send message text${WORDS ? ", unless Sovereign's reminder for that message asks for it (the user agreed to that)" : ""}.` + (profile() ? `\nAbout this user, from their setup survey:\n${profileText(profile())}` : ""),
      } });
    }
    if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
    if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools: store.EDITION.recordAll ? PILOT_TOOLS() : TOOLS } });
    if (method === "tools/call") {
      const answer = (r) => send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(r, null, 2) }], structuredContent: r } });
      const failed = (e) => send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: String(e.message || e) }], isError: true } });
      try {
        const r = callTool(params.name, params.arguments || {});
        return typeof r?.then === "function" ? void r.then(answer, failed) : answer(r);
      } catch (e) { return failed(e); }
    }
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: -32603, message: String(e.message || e) } });
  }
}

syncLegacy(true); // old history, not proof that a v0.1 server is still running
try { store.prune(); segments.prune(); prompts.prune(); store.securePermissions(); } catch {}
try { store.readSettings(); } catch (e) { process.stderr.write(`${e.message}\n`); }
if (process.env.SOVEREIGN_SYNC_SKILL === "1") syncSkill();
const MAX_MESSAGE = 1024 * 1024; // labels are tiny; anything near this is a fault
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  if (buf.length > MAX_MESSAGE && !buf.includes("\n")) { buf = ""; return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Message too large" } }); }
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); continue; }
    handle(msg);
  }
});
process.stdin.on("end", () => { const stop = () => setImmediate(() => process.exit(0)); making ? making.then(stop, stop) : process.exit(0); });
process.on("exit", releaseLock);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(0));
setInterval(pilot.kick, 5 * 60000).unref(); // what the last hook of a chat didn't send
pilot.kick();
if (trackerSupported() || copyWatchSupported()) {
  const t = setInterval(() => { tick().catch(() => {}); }, POLL_MS);
  t.unref();
  setTimeout(() => { tick(true).catch(() => {}); }, 50).unref(); // at once: a message can come seconds after the app is opened
}
