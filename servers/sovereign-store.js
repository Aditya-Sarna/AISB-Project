// Sovereign shared store — zero dependencies. Used by every app's server (Claude, ChatGPT desktop, Gemini CLI)
// and by the central reader. Several processes may use it at once, so:
//   - each app appends to its own monthly file: events/<source>.<YYYY-MM>.jsonl (one write per line, so lines
//     never interleave, and nothing is ever rewritten in place);
//   - pruning only deletes whole monthly files, so it can't race an append;
//   - settings (rarely written, only when the user asks) live in state.json, written atomically.
// Only labels, counts and app names are stored, never message text.
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");

const DIR = process.env.SOVEREIGN_DIR || path.join(os.homedir(), ".sovereign");
const EVENTS_DIR = path.join(DIR, "events");
const SETTINGS_FILE = path.join(DIR, "state.json");
const DAY = 24 * 3600 * 1000;
const RETENTION_DAYS = 60;
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const FILE_RE = /^([a-z0-9][a-z0-9-]{0,31})\.(\d{4})-(\d{2})\.jsonl$/;

function normaliseSource(s) {
  s = String(s || "").trim().toLowerCase();
  return SOURCE_RE.test(s) ? s : "other";
}

// ---------- settings ----------
function defaultSettings() {
  return {
    version: 2,
    installedAt: Date.now(),
    settings: { goals: ["substitution", "delegation"], nudgesEnabled: true, maxNudgesPerDay: 2, baselineDays: 7, paused: false },
    snoozed: [],
  };
}
function readSettings() {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")); } catch { raw = null; }
  if (!raw) { const d = defaultSettings(); writeSettings(d); return d; }
  const d = defaultSettings();
  return {
    version: 2,
    installedAt: Number(raw.installedAt) || d.installedAt,
    settings: Object.assign(d.settings, raw.settings),
    snoozed: Array.isArray(raw.snoozed) ? raw.snoozed : [],
  };
}
function writeSettings(s) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${SETTINGS_FILE}.${process.pid}.tmp`; // per-process tmp so two writers never share one
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
  fs.renameSync(tmp, SETTINGS_FILE);
}
function updateSettings(fn) {
  const s = readSettings();
  fn(s);
  writeSettings(s);
  return s;
}

// ---------- events ----------
const monthOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function append(source, rec) {
  fs.mkdirSync(EVENTS_DIR, { recursive: true });
  const line = JSON.stringify(rec) + "\n";
  fs.appendFileSync(path.join(EVENTS_DIR, `${normaliseSource(source)}.${monthOf(rec.ts)}.jsonl`), line);
}

function listFiles() {
  let names;
  try { names = fs.readdirSync(EVENTS_DIR); } catch { return []; }
  const out = [];
  for (const name of names) {
    const m = FILE_RE.exec(name);
    if (!m) continue;
    const y = Number(m[2]), mo = Number(m[3]);
    out.push({ name, source: m[1], monthStart: new Date(y, mo - 1, 1).getTime(), monthEnd: new Date(y, mo, 1).getTime() });
  }
  return out;
}

// Returns every record since `since` (ms), each with its `source`, sorted by time.
function readAll(since = Date.now() - RETENTION_DAYS * DAY) {
  const out = [];
  for (const f of listFiles()) {
    if (f.monthEnd <= since) continue;
    let text;
    try { text = fs.readFileSync(path.join(EVENTS_DIR, f.name), "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      if (!line) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; } // a line still being written
      if (r && typeof r.ts === "number" && r.ts >= since) { r.source = f.source; out.push(r); }
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

// Deletes monthly files that hold nothing newer than the retention window.
function prune() {
  const cutoff = Date.now() - RETENTION_DAYS * DAY;
  for (const f of listFiles()) if (f.monthEnd <= cutoff) { try { fs.unlinkSync(path.join(EVENTS_DIR, f.name)); } catch {} }
}

function deleteAll() {
  fs.rmSync(EVENTS_DIR, { recursive: true, force: true });
  try { fs.unlinkSync(SETTINGS_FILE); } catch {}
}

// ---------- one-time migration from v0.1 (everything in state.json, Claude only) ----------
function migrate() {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")); } catch { return false; }
  if (!raw || !(Array.isArray(raw.events) || Array.isArray(raw.nudges) || (raw.appTime && typeof raw.appTime === "object"))) return false;
  const lock = path.join(DIR, ".migrate.lock");
  let fd;
  try { fd = fs.openSync(lock, "wx"); } catch { return false; } // another process is migrating
  try {
    raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")); // re-read under the lock
    if (!(Array.isArray(raw.events) || Array.isArray(raw.nudges) || raw.appTime)) return false;
    for (const e of raw.events || []) append("claude", { type: "request", ts: e.ts, category: e.category, ownAttempt: !!e.ownAttempt, triedFirst: !!e.triedFirst });
    for (const n of raw.nudges || []) {
      append("claude", { type: "nudge", ts: n.ts, id: n.id, category: n.category });
      if (n.response) append("claude", { type: "nudge_response", ts: n.ts, id: n.id, response: n.response });
    }
    for (const [day, apps] of Object.entries(raw.appTime || {})) {
      const ts = new Date(day + "T12:00:00").getTime();
      for (const [app, seconds] of Object.entries(apps)) append("claude", { type: "app_time", ts, day, app, seconds });
    }
    const s = readSettings(); // keeps installedAt, settings, snoozed; drops the arrays
    writeSettings(s);
    return true;
  } finally {
    fs.closeSync(fd);
    try { fs.unlinkSync(lock); } catch {}
  }
}

module.exports = {
  DIR, EVENTS_DIR, SETTINGS_FILE, DAY, RETENTION_DAYS,
  normaliseSource, readSettings, writeSettings, updateSettings,
  append, readAll, prune, deleteAll, migrate, dayKey,
};
