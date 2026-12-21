#!/usr/bin/env node
// Sovereign MCP server — local, stdio, zero dependencies.
// Stores only labels and counts, never message text. Data lives in ~/.sovereign/state.json
// (override with SOVEREIGN_DIR). On macOS it also counts time spent with AI apps in front.
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");
const crypto = require("crypto");

const VERSION = "0.1.0";
const DIR = process.env.SOVEREIGN_DIR || path.join(os.homedir(), ".sovereign");
const FILE = path.join(DIR, "state.json");
const DAY = 24 * 3600 * 1000;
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
    message: "Before Claude writes this, try a rough first version yourself, even a few lines. Then ask for feedback on it.",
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

// ---------- storage ----------
function defaults() {
  return {
    version: 1,
    installedAt: Date.now(),
    settings: {
      goals: ["substitution", "delegation"],
      nudgesEnabled: true,
      maxNudgesPerDay: 2,
      baselineDays: 7,
      paused: false,
    },
    snoozed: [],
    events: [],      // {ts, category, ownAttempt, triedFirst}
    nudges: [],      // {id, ts, category, response}
    appTime: {},     // { "YYYY-MM-DD": { appName: seconds } }
  };
}
let state;
function load() {
  try {
    state = Object.assign(defaults(), JSON.parse(fs.readFileSync(FILE, "utf8")));
    state.settings = Object.assign(defaults().settings, state.settings);
  } catch {
    state = defaults();
    save();
  }
}
function save() {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
  fs.renameSync(tmp, FILE);
}
function prune() {
  const cutoff = Date.now() - 60 * DAY;
  state.events = state.events.filter((e) => e.ts >= cutoff);
  state.nudges = state.nudges.filter((n) => n.ts >= cutoff);
  for (const d of Object.keys(state.appTime)) if (new Date(d).getTime() < cutoff) delete state.appTime[d];
}
const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const baselineEnd = () => state.installedAt + state.settings.baselineDays * DAY;

// ---------- app-time tracker (macOS) ----------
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
  if (state.settings.paused) return;
  const app = await frontApp();
  if (!app || !AI_APPS.includes(app.toLowerCase())) return;
  if ((await idleSeconds()) > IDLE_LIMIT_S) return;
  load(); // re-read after the awaits so a label logged meanwhile is not overwritten
  const k = dayKey();
  state.appTime[k] = state.appTime[k] || {};
  state.appTime[k][app] = (state.appTime[k][app] || 0) + POLL_MS / 1000;
  save();
}

// ---------- logic ----------
function pickNudge(category) {
  const s = state.settings, now = Date.now();
  if (s.paused || !s.nudgesEnabled) return { nudge: null, reason: s.paused ? "paused" : "nudges_off" };
  if (now < baselineEnd()) return { nudge: null, reason: "baseline_week" };
  if (!s.goals.includes(category) || !NUDGES[category]) return { nudge: null, reason: "not_a_goal_category" };
  if (state.snoozed.includes(category)) return { nudge: null, reason: "category_snoozed" };
  const today = state.nudges.filter((n) => n.ts >= startOfDay());
  if (today.length >= s.maxNudgesPerDay) return { nudge: null, reason: "daily_limit" };
  const last = state.nudges[state.nudges.length - 1];
  if (last && now - last.ts < COOLDOWN_MS) return { nudge: null, reason: "cooldown" };
  const n = { id: crypto.randomBytes(4).toString("hex"), ts: now, category, response: null };
  state.nudges.push(n);
  return { nudge: { id: n.id, category, ...NUDGES[category], options: ["accepted", "dismissed", "snoozed_category", "disabled"] }, reason: "shown" };
}

function summary(period) {
  const now = Date.now();
  const from = period === "today" ? startOfDay() : now - 7 * DAY;
  const ev = state.events.filter((e) => e.ts >= from);
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const e of ev) counts[e.category]++;
  const total = ev.length;
  const goals = state.settings.goals;
  const goalHits = ev.filter((e) => goals.includes(e.category)).length;
  const otherHandoffs = ev.filter((e) => !goals.includes(e.category) && e.category !== "learning").length;
  const handoffScore = total ? Math.round(100 * Math.min(1, (goalHits + 0.25 * otherHandoffs) / total)) : null;
  const work = ev.filter((e) => e.category === "substitution");
  // app time
  const appTotals = {};
  for (const [d, apps] of Object.entries(state.appTime)) {
    if (new Date(d + "T00:00:00").getTime() < startOfDay(from)) continue;
    for (const [a, s] of Object.entries(apps)) appTotals[a] = (appTotals[a] || 0) + s;
  }
  const minutes = Object.fromEntries(Object.entries(appTotals).map(([a, s]) => [a, Math.round(s / 60)]));
  // streak of days with goal-category requests
  let streak = 0;
  for (let d = 0; d < 60; d++) {
    const s = startOfDay(now - d * DAY), e = s + DAY;
    if (state.events.some((x) => x.ts >= s && x.ts < e && goals.includes(x.category))) streak++; else break;
  }
  return {
    period,
    requests: total,
    mix_percent: Object.fromEntries(CATEGORIES.map((c) => [CATEGORY_NAMES[c], total ? Math.round((100 * counts[c]) / total) : 0])),
    handoff_score: handoffScore,
    handoff_score_help: "Share of requests in the categories you want to keep doing yourself (other hand-offs count a quarter). Lower means you are doing more yourself.",
    own_attempt_included_percent: work.length ? Math.round((100 * work.filter((e) => e.ownAttempt).length) / work.length) : null,
    tried_first_percent: total ? Math.round((100 * ev.filter((e) => e.triedFirst).length) / total) : null,
    goal_category_day_streak: streak,
    nudges_shown: state.nudges.filter((n) => n.ts >= from).length,
    nudges_accepted: state.nudges.filter((n) => n.ts >= from && n.response === "accepted").length,
    minutes_in_ai_apps: trackerSupported() ? minutes : "not available on this computer (macOS only)",
    goals: goals.map((g) => CATEGORY_NAMES[g]),
    in_baseline_week: now < baselineEnd(),
    nudges_start: new Date(baselineEnd()).toISOString().slice(0, 10),
    paused: state.settings.paused,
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
  load();
  prune();
  switch (name) {
    case "sovereign_log": {
      if (!CATEGORIES.includes(a.category)) throw new Error(`category must be one of ${CATEGORIES.join(", ")}`);
      if (state.settings.paused) return { logged: false, nudge: null, reason: "paused" };
      state.events.push({ ts: Date.now(), category: a.category, ownAttempt: !!a.own_attempt, triedFirst: !!a.tried_first });
      const { nudge, reason } = pickNudge(a.category);
      save();
      const out = { logged: true, category: CATEGORY_NAMES[a.category], nudge, reason };
      if (reason === "baseline_week") out.note = `First week: only watching. Nudges start ${new Date(baselineEnd()).toISOString().slice(0, 10)}.`;
      return out;
    }
    case "sovereign_nudge_response": {
      const n = state.nudges.find((x) => x.id === a.nudge_id);
      if (!n) throw new Error("unknown nudge_id");
      n.response = a.response;
      if (a.response === "snoozed_category" && !state.snoozed.includes(n.category)) state.snoozed.push(n.category);
      if (a.response === "disabled") state.settings.nudgesEnabled = false;
      save();
      return { recorded: true, nudges_enabled: state.settings.nudgesEnabled, snoozed: state.snoozed.map((c) => CATEGORY_NAMES[c]) };
    }
    case "sovereign_usage":
      return summary(a.period === "today" ? "today" : "week");
    case "sovereign_settings": {
      if (a.delete_all_data) { state = defaults(); save(); return { deleted: true }; }
      const s = state.settings;
      if (a.goals) s.goals = [...new Set(a.goals)];
      if (typeof a.nudges_enabled === "boolean") s.nudgesEnabled = a.nudges_enabled;
      if (Number.isInteger(a.max_nudges_per_day)) s.maxNudgesPerDay = a.max_nudges_per_day;
      if (typeof a.paused === "boolean") s.paused = a.paused;
      if (a.unsnooze_all) state.snoozed = [];
      save();
      return {
        goals: s.goals.map((g) => CATEGORY_NAMES[g]), nudges_enabled: s.nudgesEnabled, max_nudges_per_day: s.maxNudgesPerDay,
        paused: s.paused, snoozed: state.snoozed.map((c) => CATEGORY_NAMES[c]),
        nudges_start: new Date(baselineEnd()).toISOString().slice(0, 10), data_file: FILE,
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

load();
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
if (trackerSupported()) {
  const t = setInterval(() => { tick().catch(() => {}); }, POLL_MS);
  t.unref();
}
