#!/usr/bin/env node
// Sovereign MCP server — local, stdio, zero dependencies.
// The same server runs inside Claude, the ChatGPT desktop app and Gemini CLI; SOVEREIGN_SOURCE says which.
// Stores only labels and counts, never message text, in ~/.sovereign (override with SOVEREIGN_DIR).
// On macOS it also counts time spent with AI apps in front, and how often text is copied while one is in front.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");
const crypto = require("crypto");

const store = require("./sovereign-store");
const { CATEGORIES, CATEGORY_NAMES, GOALS, TASKS, TASK_NAMES, STYLES, RESPONSES, SOURCE_NAMES, cleanSignals } = require("./sovereign-labels");
const { SETUP_URL, decode, encode, profileText } = require("./sovereign-profile");
const { startOfDay, baselineEnd, view, compute } = require("./sovereign-metrics");

const VERSION = "1.2.0"; // kept in step with package.json by scripts/version.js
const COOLDOWN_MS = Number(process.env.SOVEREIGN_COOLDOWN_MS || 2 * 3600 * 1000);
const POLL_MS = Number(process.env.SOVEREIGN_POLL_MS || 15000);
const IDLE_LIMIT_S = 120;

const NUDGES = {
  substitution: {
    gentle: "Before ASSISTANT writes this, try a rough first version yourself, even a few lines. Then ask for feedback on it.",
    challenge: "Try it yourself first: give it 10 minutes for a rough version, then bring it back for feedback.",
    reflect: "Looking at this answer, which part could you do yourself next time?",
    why: "You said you want to keep doing this kind of work yourself, and this request hands the whole thing over.",
  },
  delegation: {
    gentle: "Before reading the answer, jot down what you'd decide and why. Then compare.",
    challenge: "Decide first: write down your choice and one reason before you read this.",
    reflect: "Would you have decided differently? What made the difference?",
    why: "You said you want to keep making personal decisions yourself.",
  },
  emotional: {
    gentle: "Is there someone you could also talk to about this today?",
    challenge: "Could you message someone you trust about this today, as well as talking here?",
    reflect: "Later today, think about who else in your life could help with this.",
    why: "You said you don't want AI to be a main source of comfort or company.",
  },
  lookup: {
    gentle: "Want to try finding this yourself first, then check against the answer?",
    challenge: "Find it yourself first, then check it here.",
    reflect: "Next time something like this comes up, try one search before asking.",
    why: "You said you want to keep looking things up yourself.",
  },
};
const SETUP_POSTPONE_MS = 24 * 3600 * 1000;
const AI_APPS = (process.env.SOVEREIGN_AI_APPS ||
  "Claude,ChatGPT,Perplexity,Copilot,Microsoft Copilot,Gemini,Le Chat,DeepSeek,Cursor,Codex,Antigravity")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

// ---------- storage (shared with other apps' servers; see sovereign-store.js) ----------
// SOURCE names the app this server runs in. Each app's package sets it: claude, chatgpt, gemini.
const SOURCE = store.normaliseSource(process.env.SOVEREIGN_SOURCE || "claude");
const appName = () => (SOURCE_NAMES[SOURCE] || "the assistant").replace(/ \(.*\)$/, ""); // for nudge text

// A v0.1 server (an app not updated yet) writes its records into state.json and counts app time itself,
// without the tracker lock. Move its records over before reading anything, and while it is counting app time,
// don't count it here as well.
let legacyTrackerUntil = 0;
function syncLegacy(starting = false) {
  try { const r = store.migrate(); if (r && r.hadAppTime && !starting) legacyTrackerUntil = Date.now() + 60000; } catch {}
}
const FLUSH_MS = Number(process.env.SOVEREIGN_FLUSH_MS || 60000);
const LOCK = path.join(store.DIR, "tracker.lock");

// ---------- app-time tracker (macOS) ----------
// Every app's server could track time, which would count the same minutes two or three times. Only the
// server holding ~/.sovereign/tracker.lock counts. The others retry each tick, so one takes over when the
// owner's app closes. Seconds are batched in memory and written once a minute.
let trackerOwner = false, pending = {}, lastFlush = Date.now();
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }
function lockPid() { try { return Number(fs.readFileSync(LOCK, "utf8").split(" ")[0]); } catch { return null; } }
function claimLock() {
  store.ensureDir(store.DIR);
  try { const fd = fs.openSync(LOCK, "wx"); fs.writeSync(fd, `${process.pid} ${SOURCE}`); fs.closeSync(fd); return true; }
  catch {
    const pid = lockPid();
    if (pid && alive(pid)) return false;
    if (lockPid() === pid) { try { fs.unlinkSync(LOCK); } catch {} } // stale: its owner is gone
    try { const fd = fs.openSync(LOCK, "wx"); fs.writeSync(fd, `${process.pid} ${SOURCE}`); fs.closeSync(fd); return true; } catch { return false; }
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
  if (process.env.SOVEREIGN_FRONT_APP_CMD) return (await sh(process.env.SOVEREIGN_FRONT_APP_CMD)).trim();
  if (process.platform !== "darwin") return null;
  const out = await sh("lsappinfo info -only name \"$(lsappinfo front)\"");
  const m = out.match(/=\s*"([^"]+)"/);
  return m ? m[1] : null;
}
async function idleSeconds() {
  if (process.env.SOVEREIGN_FRONT_APP_CMD || process.platform !== "darwin") return 0;
  const out = await sh("ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {print $NF; exit}'");
  const ns = Number(out.trim());
  return Number.isFinite(ns) ? ns / 1e9 : 0;
}
const trackerSupported = () => process.platform === "darwin" || !!process.env.SOVEREIGN_FRONT_APP_CMD;
async function tick() {
  syncLegacy();
  if (store.readSettings().settings.paused) return;
  if (trackerOwner && lockPid() !== process.pid) { trackerOwner = false; pending = {}; stopCopyWatcher(); } // another server took over
  if (!trackerOwner) trackerOwner = claimLock();
  if (!trackerOwner) return;
  startCopyWatcher();
  const app = await frontApp();
  if (Date.now() >= legacyTrackerUntil && app && AI_APPS.includes(app.toLowerCase()) && (await idleSeconds()) <= IDLE_LIMIT_S) {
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
const COPY_WATCH_JXA = `ObjC.import('AppKit'); ObjC.import('unistd'); ObjC.import('CoreGraphics');
function run() {
  var parent = $.getppid(), pb = $.NSPasteboard.generalPasteboard, ws = $.NSWorkspace.sharedWorkspace, last = pb.changeCount;
  var clicks = function () { return $.CGEventSourceCounterForEventType(0, 1); }, seen = clicks(), front = null;
  while ($.getppid() === parent) {
    delay(0.5);
    var c = pb.changeCount, k = clicks(), a = ws.frontmostApplication, app = a.isNil() ? "" : ObjC.unwrap(a.localizedName), out = { app: app };
    if (c !== last) { out.n = c - last; last = c; }
    if (k > seen) out.clicks = k - seen;
    seen = k;
    if (app !== front || out.n || out.clicks) console.log(JSON.stringify(out));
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
  if (inAI && !isAI) { a.switches++; leftAt = now; changed = true; }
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
let copyWatcher = null;
const copyWatchSupported = () => process.platform === "darwin" || !!process.env.SOVEREIGN_COPY_WATCH_CMD;
function onCopyLine(line) {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  const n = Number(m.n), app = String(m.app || ""), isAI = AI_APPS.includes(app.toLowerCase());
  const s = store.readSettings().settings;
  if (s.paused) { leftAt = null; return; }
  if (s.trackActivity) countActivity(isAI, Number(m.clicks));
  if (!(n > 0) || !isAI || s.trackCopies === false) return;
  store.append(SOURCE, { type: "copy", ts: Date.now(), app, count: Math.min(n, 20) });
}
function startCopyWatcher() {
  if (copyWatcher || !copyWatchSupported()) return;
  const cmd = process.env.SOVEREIGN_COPY_WATCH_CMD;
  const child = cmd ? spawn("/bin/sh", ["-c", cmd], { stdio: ["ignore", "pipe", "pipe"] })
    : spawn("osascript", ["-l", "JavaScript", "-e", COPY_WATCH_JXA], { stdio: ["ignore", "pipe", "pipe"] });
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
  if (!copyWatcher) return;
  try { copyWatcher.kill(); } catch {}
  copyWatcher = null;
}

// ---------- logic ----------
// Checking the limits and writing a nudge must happen as one step across apps, or two apps logging at the same
// moment could both see room for one more nudge. A lock file makes it one step; it's held for a few milliseconds.
function pickNudge(category, task, cfg) {
  if (cfg.settings.excludedTasks.includes(task)) return { nudge: null, reason: "excluded_task" };
  return store.withLock(".nudge.lock", 500, () => pickNudgeLocked(category, cfg, view(Math.min(startOfDay(), Date.now() - COOLDOWN_MS))), { nudge: null, reason: "busy" });
}
function pickNudgeLocked(category, cfg, v) {
  const s = cfg.settings, now = Date.now();
  if (s.paused || !s.nudgesEnabled) return { nudge: null, reason: s.paused ? "paused" : "nudges_off" };
  if (now < baselineEnd(cfg)) return { nudge: null, reason: "baseline_week" };
  if (!s.goals.includes(category) || !NUDGES[category]) return { nudge: null, reason: "not_a_goal_category" };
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
    message: NUDGES[category][style].replace("ASSISTANT", appName()),
    why: NUDGES[category].why,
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
    not_counted: { requests: m.notCounted, because_you_hand_these_to_ai: s.excludedTasks.map((t) => TASK_NAMES[t]) },
    by_task: m.byTask,
    mix_percent: m.mix,
    reliance_score: m.reliance.score,
    reliance_score_help: "0 to 100, across every app. Adds up three habits: what you handed over (60%), going straight to AI without working on it first (25%), and copying answers without a follow-up (15%). Lower means you are doing more yourself. For comparing you with yourself over time; it is not a clinical or validated measure.",
    reliance_parts: m.reliance.parts,
    reliance_score_period_before: m.previous,
    behaviour: s.trackActivity ? m.behaviour : "off",
    handoff_score: m.score,
    handoff_score_help: "Share of requests in the categories you want to keep doing yourself (other hand-offs count a quarter). Lower means you are doing more yourself.",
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
  return !cfg.settings.setupDone && Date.now() >= (cfg.settings.setupPostponedUntil || 0);
}

// ---------- tools ----------
const TOOLS = [
  {
    name: "sovereign_setup",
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
    description:
      "Record the category of the user's current request (a label only, never the message text) and get back a nudge to show, if one is due. Call once per user request, before answering it.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: CATEGORIES, description: "lookup = facts/references; learning = wants to understand or be taught, asks for hints/feedback on own work; substitution = asks the assistant to produce work for them; delegation = asks the assistant to make a personal decision; emotional = comfort, company, venting." },
        own_attempt: { type: "boolean", description: "True if the message includes the user's own draft, code, answer or attempt." },
        tried_first: { type: "boolean", description: "True if the user says they already tried or thought it through themselves first." },
        task: { type: "string", enum: TASKS, description: "What the request is about: coding = code and technical work; admin = emails, forms, scheduling, translating or reformatting; research = finding and checking information; work = work documents, reports, presentations; study = schoolwork, coursework, learning a subject; creative = stories, poems, personal writing; personal = relationships, health, life choices; other = none of these." },
      },
      required: ["category", "task"],
      additionalProperties: false,
    },
  },
  {
    name: "sovereign_nudge_response",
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
    description: "Get the user's Sovereign summary: mix of request types, hand-off score, own-attempt rate, streak, nudges, minutes spent in AI apps and copies made from them (macOS). Use when the user asks how their AI use is going or for their weekly review.",
    inputSchema: {
      type: "object",
      properties: { period: { type: "string", enum: ["today", "week"], default: "week" } },
      additionalProperties: false,
    },
  },
  {
    name: "sovereign_settings",
    description: "Read or change Sovereign settings. Call with no arguments to read. Only change settings when the user asks. delete_all_data erases everything stored.",
    inputSchema: {
      type: "object",
      properties: {
        goals: { type: "array", items: { type: "string", enum: GOALS }, description: "Categories the user wants to keep doing themselves; nudges only cover these." },
        excluded_tasks: { type: "array", items: { type: "string", enum: TASKS.filter((t) => t !== "other") }, description: "Tasks the user is happy to hand to AI: they don't count toward dependency and get no nudges." },
        nudge_style: { type: "string", enum: STYLES },
        nudges_enabled: { type: "boolean" },
        max_nudges_per_day: { type: "integer", minimum: 0, maximum: 5 },
        paused: { type: "boolean" },
        track_activity: { type: "boolean", description: "Count clicks, switches away and time between requests (never what was clicked)." },
        track_copies: { type: "boolean", description: "Count copies made while an AI desktop app is in front (never what was copied)." },
        unsnooze_all: { type: "boolean" },
        delete_all_data: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
];

function callTool(name, a = {}) {
  syncLegacy();
  switch (name) {
    case "sovereign_log": {
      if (!CATEGORIES.includes(a.category)) throw new Error(`category must be one of ${CATEGORIES.join(", ")}`);
      const task = TASKS.includes(a.task) ? a.task : "other";
      const cfg = store.readSettings();
      if (cfg.settings.paused) return { logged: false, nudge: null, reason: "paused" };
      const signals = cfg.settings.trackActivity ? signalsNow() : null;
      store.append(SOURCE, { type: "request", ts: Date.now(), category: a.category, task, ownAttempt: !!a.own_attempt, triedFirst: !!a.tried_first, ...(signals ? { signals } : {}) });
      const { nudge, reason } = pickNudge(a.category, task, cfg);
      const out = { logged: true, category: CATEGORY_NAMES[a.category], task: TASK_NAMES[task], counted: !cfg.settings.excludedTasks.includes(task), nudge, reason };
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
      const cfg = store.updateSettings((c) => {
        if (a.response === "snoozed_category" && n.category && !c.snoozed.includes(n.category)) c.snoozed.push(n.category);
        if (a.response === "disabled") c.settings.nudgesEnabled = false;
      });
      return { recorded: true, nudges_enabled: cfg.settings.nudgesEnabled, snoozed: cfg.snoozed.map((c) => CATEGORY_NAMES[c]) };
    }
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
        if (typeof a.track_copies === "boolean") s.trackCopies = a.track_copies;
        if (a.unsnooze_all) c.snoozed = [];
      });
      const s = cfg.settings;
      return {
        goals: s.goals.map((g) => CATEGORY_NAMES[g]), not_counted: s.excludedTasks.map((t) => TASK_NAMES[t]),
        nudges_enabled: s.nudgesEnabled, nudge_style: s.nudgeStyle, max_nudges_per_day: s.maxNudgesPerDay, setup_done: s.setupDone,
        paused: s.paused, snoozed: cfg.snoozed.map((c) => CATEGORY_NAMES[c]),
        nudges_start: store.dayKey(baselineEnd(cfg)), data_folder: store.DIR, this_app: SOURCE_NAMES[SOURCE] || SOURCE,
        app_time_tracking: trackerSupported() ? "on" : "not available on this computer (macOS only)",
        setup_code: s.profile ? encode(s.profile) : null, setup_url: SETUP_URL,
        activity_tracking: s.trackActivity ? "on" : "off",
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
      return send({ jsonrpc: "2.0", id, result: {
        protocolVersion: (params && params.protocolVersion) || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "sovereign", version: VERSION },
        instructions: "Sovereign helps the user notice over-reliance on AI. Log a category label for each request with sovereign_log; never send message text." + (profile() ? `\nAbout this user, from their setup survey:\n${profileText(profile())}` : ""),
      } });
    }
    if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
    if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    if (method === "tools/call") {
      try {
        const r = callTool(params.name, params.arguments || {});
        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(r, null, 2) }], structuredContent: r } });
      } catch (e) {
        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: String(e.message || e) }], isError: true } });
      }
    }
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: -32603, message: String(e.message || e) } });
  }
}

syncLegacy(true); // old history, not proof that a v0.1 server is still running
try { store.prune(); store.securePermissions(); } catch {}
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
process.stdin.on("end", () => process.exit(0));
process.on("exit", releaseLock);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(0));
if (trackerSupported() || copyWatchSupported()) {
  const t = setInterval(() => { tick().catch(() => {}); }, POLL_MS);
  t.unref();
}
