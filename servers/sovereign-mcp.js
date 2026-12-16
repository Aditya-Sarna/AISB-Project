#!/usr/bin/env node
// Sovereign MCP server — local, stdio, zero dependencies.
// The same server runs inside Claude, the ChatGPT desktop app and Gemini CLI; SOVEREIGN_SOURCE says which.
// Stores only labels and counts, never message text, in ~/.sovereign (override with SOVEREIGN_DIR).
// On macOS it also counts time spent with AI apps in front.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const crypto = require("crypto");

const store = require("./sovereign-store");

const VERSION = "0.2.0";
const DAY = store.DAY;
const COOLDOWN_MS = Number(process.env.SOVEREIGN_COOLDOWN_MS || 2 * 3600 * 1000);
const POLL_MS = Number(process.env.SOVEREIGN_POLL_MS || 15000);
const IDLE_LIMIT_S = 120;

const CATEGORIES = ["lookup", "learning", "substitution", "delegation", "emotional"];
const CATEGORY_NAMES = {
  lookup: "Looking things up",
  learning: "Learning with help",
  substitution: "AI does the work",
  delegation: "AI makes the decision",
  emotional: "Emotional support",
};
const NUDGES = {
  substitution: {
    message: "Before ASSISTANT writes this, try a rough first version yourself, even a few lines. Then ask for feedback on it.",
    why: "You said you want to keep doing this kind of work yourself, and this request hands the whole thing over.",
  },
  delegation: {
    message: "Before reading the answer, jot down what you'd decide and why. Then compare.",
    why: "You said you want to keep making personal decisions yourself.",
  },
  emotional: {
    message: "Is there someone you could also talk to about this today?",
    why: "You said you don't want AI to be a main source of comfort or company.",
  },
  lookup: {
    message: "Want to try finding this yourself first, then check against the answer?",
    why: "You said you want to keep looking things up yourself.",
  },
};
const AI_APPS = (process.env.SOVEREIGN_AI_APPS ||
  "Claude,ChatGPT,Perplexity,Copilot,Microsoft Copilot,Gemini,Le Chat,DeepSeek,Cursor")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

// ---------- storage (shared with other apps' servers; see sovereign-store.js) ----------
// SOURCE names the app this server runs in. Each app's package sets it: claude, chatgpt, gemini.
const SOURCE = store.normaliseSource(process.env.SOVEREIGN_SOURCE || "claude");
const SOURCE_NAMES = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini", chrome: "Browser extension" };
const FLUSH_MS = Number(process.env.SOVEREIGN_FLUSH_MS || 60000);
const LOCK = path.join(store.DIR, "tracker.lock");
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const baselineEnd = (cfg) => cfg.installedAt + cfg.settings.baselineDays * DAY;

// Folds the raw records into requests, nudges (with their latest response) and app time.
function view(since) {
  const recs = store.readAll(since);
  const requests = [], nudges = [], byId = {}, appTime = [];
  for (const r of recs) {
    if (r.type === "request" && CATEGORIES.includes(r.category)) requests.push(r);
    else if (r.type === "nudge") { const n = { ...r, response: null }; nudges.push(n); byId[r.id] = n; }
    else if (r.type === "nudge_response" && byId[r.id]) byId[r.id].response = r.response;
    else if (r.type === "app_time" && typeof r.seconds === "number") appTime.push(r);
  }
  return { requests, nudges, byId, appTime };
}

// ---------- app-time tracker (macOS) ----------
// Every app's server could track time, which would count the same minutes two or three times. Only the
// server holding ~/.sovereign/tracker.lock counts. The others retry each tick, so one takes over when the
// owner's app closes. Seconds are batched in memory and written once a minute.
let trackerOwner = false, pending = {}, lastFlush = Date.now();
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }
function lockPid() { try { return Number(fs.readFileSync(LOCK, "utf8").split(" ")[0]); } catch { return null; } }
function claimLock() {
  fs.mkdirSync(store.DIR, { recursive: true });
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
  if (store.readSettings().settings.paused) return;
  if (trackerOwner && lockPid() !== process.pid) { trackerOwner = false; pending = {}; } // another server took over
  if (!trackerOwner) trackerOwner = claimLock();
  if (!trackerOwner) return;
  const app = await frontApp();
  if (app && AI_APPS.includes(app.toLowerCase()) && (await idleSeconds()) <= IDLE_LIMIT_S) {
    pending[app] = (pending[app] || 0) + POLL_MS / 1000;
  }
  if (Date.now() - lastFlush >= FLUSH_MS) flush();
}

// ---------- logic ----------
// Checking the limits and writing a nudge must happen as one step across apps, or two apps logging at the same
// moment could both see room for one more nudge. A lock file makes it one step; it's held for a few milliseconds.
const NUDGE_LOCK = path.join(store.DIR, ".nudge.lock");
function withNudgeLock(fn) {
  const until = Date.now() + 500;
  for (;;) {
    try { fs.closeSync(fs.openSync(NUDGE_LOCK, "wx")); break; }
    catch {
      try { if (Date.now() - fs.statSync(NUDGE_LOCK).mtimeMs > 5000) fs.unlinkSync(NUDGE_LOCK); } catch {} // left by a crash
      if (Date.now() > until) return { nudge: null, reason: "busy" };
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try { return fn(); } finally { try { fs.unlinkSync(NUDGE_LOCK); } catch {} }
}
function pickNudge(category, cfg) {
  return withNudgeLock(() => pickNudgeLocked(category, cfg, view(startOfDay())));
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
  const text = { message: NUDGES[category].message.replace("ASSISTANT", SOURCE_NAMES[SOURCE] || "the assistant"), why: NUDGES[category].why };
  return { nudge: { id: n.id, category, ...text, options: ["accepted", "dismissed", "snoozed_category", "disabled"] }, reason: "shown" };
}

function handoff(ev, goals) {
  if (!ev.length) return null;
  const goalHits = ev.filter((e) => goals.includes(e.category)).length;
  const other = ev.filter((e) => !goals.includes(e.category) && e.category !== "learning").length;
  return Math.round(100 * Math.min(1, (goalHits + 0.25 * other) / ev.length));
}

function summary(period) {
  const cfg = store.readSettings();
  const now = Date.now();
  const from = period === "today" ? startOfDay() : now - 7 * DAY;
  const v = view(Math.min(from, now - 60 * DAY));
  const ev = v.requests.filter((e) => e.ts >= from);
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const e of ev) counts[e.category]++;
  const total = ev.length;
  const goals = cfg.settings.goals;
  const work = ev.filter((e) => e.category === "substitution");
  // app time: written records plus this server's unwritten seconds
  const appTotals = {};
  for (const r of v.appTime) {
    if (new Date(r.day + "T00:00:00").getTime() < startOfDay(from)) continue;
    appTotals[r.app] = (appTotals[r.app] || 0) + r.seconds;
  }
  for (const [a, s] of Object.entries(pending)) appTotals[a] = (appTotals[a] || 0) + s;
  const minutes = Object.fromEntries(Object.entries(appTotals).map(([a, s]) => [a, Math.round(s / 60)]));
  // per-app breakdown of requests
  const bySource = {};
  for (const src of [...new Set(ev.map((e) => e.source))].sort()) {
    const se = ev.filter((e) => e.source === src);
    bySource[SOURCE_NAMES[src] || src] = { requests: se.length, handoff_score: handoff(se, goals) };
  }
  // streak of days with goal-category requests
  let streak = 0;
  for (let d = 0; d < 60; d++) {
    const s = startOfDay(now - d * DAY), e = s + DAY;
    if (v.requests.some((x) => x.ts >= s && x.ts < e && goals.includes(x.category))) streak++; else break;
  }
  const nudges = v.nudges.filter((n) => n.ts >= from);
  return {
    period,
    requests: total,
    mix_percent: Object.fromEntries(CATEGORIES.map((c) => [CATEGORY_NAMES[c], total ? Math.round((100 * counts[c]) / total) : 0])),
    handoff_score: handoff(ev, goals),
    handoff_score_help: "Share of requests in the categories you want to keep doing yourself (other hand-offs count a quarter). Lower means you are doing more yourself.",
    by_app: bySource,
    own_attempt_included_percent: work.length ? Math.round((100 * work.filter((e) => e.ownAttempt).length) / work.length) : null,
    tried_first_percent: total ? Math.round((100 * ev.filter((e) => e.triedFirst).length) / total) : null,
    goal_category_day_streak: streak,
    nudges_shown: nudges.length,
    nudges_accepted: nudges.filter((n) => n.response === "accepted").length,
    minutes_in_ai_apps: trackerSupported() ? minutes : "not available on this computer (macOS only)",
    goals: goals.map((g) => CATEGORY_NAMES[g]),
    in_baseline_week: now < baselineEnd(cfg),
    nudges_start: new Date(baselineEnd(cfg)).toISOString().slice(0, 10),
    paused: cfg.settings.paused,
  };
}

// ---------- tools ----------
const TOOLS = [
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
      },
      required: ["category"],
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
        response: { type: "string", enum: ["accepted", "dismissed", "snoozed_category", "disabled"] },
      },
      required: ["nudge_id", "response"],
      additionalProperties: false,
    },
  },
  {
    name: "sovereign_usage",
    description: "Get the user's Sovereign summary: mix of request types, hand-off score, own-attempt rate, streak, nudges, and minutes spent in AI apps (macOS). Use when the user asks how their AI use is going or for their weekly review.",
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
        goals: { type: "array", items: { type: "string", enum: ["lookup", "substitution", "delegation", "emotional"] }, description: "Categories the user wants to keep doing themselves; nudges only cover these." },
        nudges_enabled: { type: "boolean" },
        max_nudges_per_day: { type: "integer", minimum: 0, maximum: 5 },
        paused: { type: "boolean" },
        unsnooze_all: { type: "boolean" },
        delete_all_data: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
];

function callTool(name, a = {}) {
  switch (name) {
    case "sovereign_log": {
      if (!CATEGORIES.includes(a.category)) throw new Error(`category must be one of ${CATEGORIES.join(", ")}`);
      const cfg = store.readSettings();
      if (cfg.settings.paused) return { logged: false, nudge: null, reason: "paused" };
      store.append(SOURCE, { type: "request", ts: Date.now(), category: a.category, ownAttempt: !!a.own_attempt, triedFirst: !!a.tried_first });
      const { nudge, reason } = pickNudge(a.category, cfg);
      const out = { logged: true, category: CATEGORY_NAMES[a.category], nudge, reason };
      if (reason === "baseline_week") out.note = `First week: only watching. Nudges start ${new Date(baselineEnd(cfg)).toISOString().slice(0, 10)}.`;
      return out;
    }
    case "sovereign_nudge_response": {
      const n = view().byId[a.nudge_id];
      if (!n) throw new Error("unknown nudge_id");
      store.append(SOURCE, { type: "nudge_response", ts: Date.now(), id: n.id, response: a.response });
      const cfg = store.updateSettings((c) => {
        if (a.response === "snoozed_category" && !c.snoozed.includes(n.category)) c.snoozed.push(n.category);
        if (a.response === "disabled") c.settings.nudgesEnabled = false;
      });
      return { recorded: true, nudges_enabled: cfg.settings.nudgesEnabled, snoozed: cfg.snoozed.map((c) => CATEGORY_NAMES[c]) };
    }
    case "sovereign_usage":
      return summary(a.period === "today" ? "today" : "week");
    case "sovereign_settings": {
      if (a.delete_all_data) { pending = {}; store.deleteAll(); store.readSettings(); return { deleted: true }; }
      const cfg = store.updateSettings((c) => {
        const s = c.settings;
        if (a.goals) s.goals = [...new Set(a.goals)];
        if (typeof a.nudges_enabled === "boolean") s.nudgesEnabled = a.nudges_enabled;
        if (Number.isInteger(a.max_nudges_per_day)) s.maxNudgesPerDay = a.max_nudges_per_day;
        if (typeof a.paused === "boolean") s.paused = a.paused;
        if (a.unsnooze_all) c.snoozed = [];
      });
      const s = cfg.settings;
      return {
        goals: s.goals.map((g) => CATEGORY_NAMES[g]), nudges_enabled: s.nudgesEnabled, max_nudges_per_day: s.maxNudgesPerDay,
        paused: s.paused, snoozed: cfg.snoozed.map((c) => CATEGORY_NAMES[c]),
        nudges_start: new Date(baselineEnd(cfg)).toISOString().slice(0, 10), data_folder: store.DIR, this_app: SOURCE_NAMES[SOURCE] || SOURCE,
        app_time_tracking: trackerSupported() ? "on" : "not available on this computer (macOS only)",
      };
    }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

// ---------- JSON-RPC over stdio ----------
function send(msg) { process.stdout.write(JSON.stringify(msg) + "\n"); }
function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return; // notification
  try {
    if (method === "initialize") {
      return send({ jsonrpc: "2.0", id, result: {
        protocolVersion: (params && params.protocolVersion) || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "sovereign", version: VERSION },
        instructions: "Sovereign helps the user notice over-reliance on AI. Log a category label for each request with sovereign_log; never send message text.",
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

try { store.migrate(); } catch {}
try { store.prune(); } catch {}
store.readSettings();
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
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
if (trackerSupported()) {
  const t = setInterval(() => { tick().catch(() => {}); }, POLL_MS);
  t.unref();
}
