// Sovereign shared store — zero dependencies. Used by every app's server, the browser bridge and the command-line
// tool. Several processes may use it at once, so:
//   - each source appends to its own monthly file: events/<source>.<YYYY-MM>.jsonl (one write per batch, so lines
//     never interleave, and nothing is ever rewritten in place);
//   - pruning only deletes whole monthly files, so it can't race an append;
//   - settings (rarely written) live in state.json: changed under a lock, written atomically, with a backup.
// Files are readable by the current user only. Only labels, counts and app names are stored, never message text
// (except in prompts/, if the user turns that on: sovereign-prompts.js).
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { categoryOf, GOALS, DEFAULT_GOALS, upgradeGoals, TASKS, STYLES } = require("./sovereign-labels");
const { checkProfile, toSettings, personalise } = require("./sovereign-profile");

const DIR = process.env.SOVEREIGN_DIR || path.join(os.homedir(), ".sovereign");
const EVENTS_DIR = path.join(DIR, "events");
const SETTINGS_FILE = path.join(DIR, "state.json");
const BACKUP_FILE = path.join(DIR, "state.backup.json");
const DAY = 24 * 3600 * 1000;
const RETENTION_DAYS = 60;
// pilot.json, next to this file: the pilot version records everything from the first start (its participants agreed to that
// in writing). The build for Claude's public directory switches recordAll off.
// SOVEREIGN_EDITION (the same JSON) replaces it in tests.
const EDITION = { server: "", recordAll: false, nudges: true, ...(process.env.SOVEREIGN_EDITION ? JSON.parse(process.env.SOVEREIGN_EDITION) : readJson(path.join(__dirname, "pilot.json")).value ?? {}) };
const RECORD_ALL = { researchMetrics: true, copiedText: true, promptText: true, trackCopies: true, trackActivity: true };
// The pilot: everything is recorded, whatever was saved before, and there are no nudges. Pausing still works.
function forEdition(s) {
  if (EDITION.recordAll) Object.assign(s.settings, RECORD_ALL);
  if (EDITION.nudges === false) s.settings.nudgesEnabled = false;
  return s;
}
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const FILE_RE = /^([a-z0-9][a-z0-9-]{0,31})\.(\d{4})-(\d{2})\.jsonl$/;

function normaliseSource(s) {
  s = String(s || "").trim().toLowerCase();
  return SOURCE_RE.test(s) ? s : "other";
}
function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
}
// Older versions created these readable by other accounts on the computer. Best effort: Windows ignores modes.
function securePermissions() {
  const fix = (p, mode) => { try { if ((fs.statSync(p).mode & 0o077) !== 0) fs.chmodSync(p, mode); } catch {} };
  fix(DIR, 0o700); fix(EVENTS_DIR, 0o700); fix(SETTINGS_FILE, 0o600); fix(BACKUP_FILE, 0o600);
  for (const f of listFiles()) fix(path.join(EVENTS_DIR, f.name), 0o600);
}

// ---------- locks ----------
// A lock file makes a read-then-write step atomic across processes. Locks are held for milliseconds, so one older
// than 5 s was left by a crash and is taken over. Returns `busy` if the lock can't be had within waitMs.
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function withLock(name, waitMs, fn, busy) {
  ensureDir(DIR);
  const file = path.join(DIR, name), until = Date.now() + waitMs;
  for (;;) {
    try { fs.closeSync(fs.openSync(file, "wx", 0o600)); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(file).mtimeMs > 5000) fs.unlinkSync(file); } catch {}
      if (Date.now() >= until) return busy;
      sleep(5);
    }
  }
  try { return fn(); } finally { try { fs.unlinkSync(file); } catch {} }
}

// ---------- settings ----------
function defaultSettings() {
  return {
    version: 2,
    installedAt: Date.now(),
    settings: {
      goals: [...DEFAULT_GOALS], nudgesEnabled: true, maxNudgesPerDay: 2, baselineDays: 7, paused: false,
      excludedTasks: [], nudgeStyle: "gentle", setupDone: false, setupPostponedUntil: 0, trackCopies: true, trackActivity: true, researchMetrics: false, copiedText: false, promptText: false, profile: null,
    },
    snoozed: [],
  };
}
// Every value is checked, so a hand-edited or damaged file can't break the servers.
function clean(raw) {
  const d = defaultSettings(), s = d.settings, r = raw && typeof raw.settings === "object" && raw.settings ? raw.settings : {};
  const list = (v, allowed, dflt) => (Array.isArray(v) ? [...new Set(v.filter((x) => allowed.includes(x)))] : dflt);
  const int = (v, lo, hi, dflt) => (Number.isInteger(v) && v >= lo && v <= hi ? v : dflt);
  const bool = (v, dflt) => (typeof v === "boolean" ? v : dflt);
  const installedAt = Number(raw.installedAt);
  return {
    version: 2,
    installedAt: installedAt > 0 && installedAt <= Date.now() + DAY ? installedAt : d.installedAt,
    settings: {
      goals: list(upgradeGoals(r.goals), GOALS, s.goals),
      nudgesEnabled: bool(r.nudgesEnabled, s.nudgesEnabled),
      maxNudgesPerDay: int(r.maxNudgesPerDay, 0, 5, s.maxNudgesPerDay),
      baselineDays: int(r.baselineDays, 0, 90, s.baselineDays),
      paused: bool(r.paused, s.paused),
      excludedTasks: list(r.excludedTasks, TASKS.filter((t) => t !== "other"), s.excludedTasks),
      nudgeStyle: STYLES.includes(r.nudgeStyle) ? r.nudgeStyle : s.nudgeStyle,
      setupDone: bool(r.setupDone, s.setupDone),
      setupPostponedUntil: Number(r.setupPostponedUntil) > 0 ? Number(r.setupPostponedUntil) : 0,
      trackCopies: bool(r.trackCopies, s.trackCopies),
      trackActivity: bool(r.trackActivity, s.trackActivity),
      researchMetrics: bool(r.researchMetrics, s.researchMetrics),
      copiedText: bool(r.copiedText, s.copiedText),
      promptText: bool(r.promptText, s.promptText),
      profile: checkProfile(r.profile),
    },
    snoozed: list(upgradeGoals(raw.snoozed), GOALS, []),
  };
}
function readJson(file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) { return { missing: e.code === "ENOENT", error: e }; }
  try { const value = JSON.parse(text); if (value && typeof value === "object" && !Array.isArray(value)) return { value }; } catch {}
  return { damaged: true };
}
function readSettings() {
  const r = readJson(SETTINGS_FILE);
  if (r.value) return forEdition(clean(r.value));
  if (r.error && !r.missing) throw new Error(`Sovereign can't read ${SETTINGS_FILE}: ${r.error.code}`);
  // Damaged: keep the file for inspection and go back to the last good settings. Missing: first run.
  if (r.damaged) { try { fs.renameSync(SETTINGS_FILE, path.join(DIR, `state.damaged-${Date.now()}.json`)); } catch {} }
  const backup = r.damaged ? readJson(BACKUP_FILE).value : null;
  const s = backup ? clean(backup) : defaultSettings();
  forEdition(s);
  writeSettings(s);
  return s;
}
function writeSettings(s) {
  ensureDir(DIR);
  const text = JSON.stringify(s, null, 1);
  for (const file of [SETTINGS_FILE, BACKUP_FILE]) {
    const tmp = `${file}.${process.pid}.tmp`; // per-process tmp so two writers never share one
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
}
function updateSettings(fn) {
  const busy = {};
  const out = withLock(".settings.lock", 2000, () => {
    const s = readSettings();
    fn(s);
    const c = forEdition(clean(s));
    writeSettings(c);
    return c;
  }, busy);
  if (out === busy) throw new Error("Sovereign settings are being changed by another app. Try again.");
  return out;
}

// ---------- profile and skill files ----------
// Skill files carry a section written from the survey answers. The installer lists the files it puts in place in
// skills.json; each app's server also keeps its own copy up to date when it starts.
const SKILLS_FILE = path.join(DIR, "skills.json");
const listSkills = () => { const v = readJson(SKILLS_FILE).value?.files; return Array.isArray(v) ? v.filter((f) => typeof f === "string" && path.isAbsolute(f) && f.endsWith(".md")) : []; };
function rememberSkills(files) {
  ensureDir(DIR);
  fs.writeFileSync(SKILLS_FILE, JSON.stringify({ files: [...new Set([...listSkills(), ...files])].filter((f) => fs.existsSync(f)) }, null, 1), { mode: 0o600 });
}
function writeProfile(file, profile) { // true if the file is there and now matches the profile
  try {
    const old = fs.readFileSync(file, "utf8"), next = personalise(old, profile);
    if (next !== old) { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, next, { mode: fs.statSync(file).mode & 0o777 }); fs.renameSync(tmp, file); }
    return true;
  } catch { return false; }
}
function applyProfile(profile) {
  const cfg = updateSettings((c) => { Object.assign(c.settings, toSettings(profile)); c.snoozed = []; });
  for (const f of listSkills()) writeProfile(f, cfg.settings.profile);
  return cfg;
}

// ---------- events ----------
const pad = (n) => String(n).padStart(2, "0");
const monthOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${monthOf(t)}-${pad(d.getDate())}`; }; // local date

function append(source, recs) {
  ensureDir(EVENTS_DIR);
  const byMonth = {};
  for (const rec of Array.isArray(recs) ? recs : [recs]) (byMonth[monthOf(rec.ts)] ??= []).push(JSON.stringify(rec) + "\n");
  for (const [month, lines] of Object.entries(byMonth)) {
    fs.appendFileSync(path.join(EVENTS_DIR, `${normaliseSource(source)}.${month}.jsonl`), lines.join(""), { mode: 0o600 });
  }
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

// A `label` record corrects the category of an earlier request. A category from before 3.1 becomes one of today's ten;
// the files keep what was written. Changes the records in place.
function resolve(records) {
  for (const r of records) if (r.category) r.category = categoryOf(r.category) ?? r.category;
  const labels = new Map(records.filter((r) => r.type === "label").map((r) => [`${r.source}:${r.request}`, r.category]));
  if (labels.size) for (const r of records) if (r.type === "request" && r.uid) r.category = labels.get(`${r.source}:${r.uid}`) ?? r.category;
  return records.sort((a, b) => a.ts - b.ts);
}
// Returns every record since `since` (ms), each with its `source`, sorted by time. A record with a `uid` (sent by
// the browser, which may retry) is returned once. A `label` record corrects the category of an earlier request. Damaged lines are skipped.
function readAll(since = Date.now() - RETENTION_DAYS * DAY, onlySource = null) {
  const out = [], seen = new Set();
  for (const f of listFiles()) {
    if (f.monthEnd <= since || (onlySource && f.source !== onlySource)) continue;
    let text;
    try { text = fs.readFileSync(path.join(EVENTS_DIR, f.name), "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      if (!line) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; } // a line still being written
      if (!r || typeof r.ts !== "number" || r.ts < since) continue;
      if (r.uid) { const k = `${f.source}:${r.uid}`; if (seen.has(k)) continue; seen.add(k); }
      r.source = f.source;
      out.push(r);
    }
  }
  return resolve(out);
}

// Deletes monthly files that hold nothing newer than the retention window.
function prune() {
  const cutoff = Date.now() - RETENTION_DAYS * DAY;
  for (const f of listFiles()) if (f.monthEnd <= cutoff) { try { fs.unlinkSync(path.join(EVENTS_DIR, f.name)); } catch {} }
}

// Erases all records and settings, including backups and damaged copies.
function deleteAll() {
  fs.rmSync(EVENTS_DIR, { recursive: true, force: true });
  for (const d of ["metrics", "prompts", "asked"]) fs.rmSync(path.join(DIR, d), { recursive: true, force: true });
  // Still in the pilot: stay in it, but the files start again, so what was already sent has to be forgotten.
  const pilot = readJson(path.join(DIR, "pilot.json")).value;
  if (pilot) fs.writeFileSync(path.join(DIR, "pilot.json"), JSON.stringify({ ...pilot, files: {}, segments: {} }), { mode: 0o600 });
  let names = [];
  try { names = fs.readdirSync(DIR); } catch {}
  for (const n of names) if (/^(state(\.|$)|lexicon\.json$|activity\.json$|report\.html$)/.test(n)) { try { fs.unlinkSync(path.join(DIR, n)); } catch {} }
}

// ---------- migration from v0.1 (everything in state.json, Claude only) ----------
// Runs at start and again before every tool call and tracker tick, because a v0.1 server may still be running
// (an app that hasn't been updated) and keep adding records to state.json. They're moved over as they appear.
const isLegacy = (raw) => !!raw && (Array.isArray(raw.events) || Array.isArray(raw.nudges) || (!!raw.appTime && typeof raw.appTime === "object"));
function migrate() {
  if (!isLegacy(readJson(SETTINGS_FILE).value)) return false;
  return withLock(".settings.lock", 200, () => {
    const raw = readJson(SETTINGS_FILE).value; // re-read under the lock
    if (!isLegacy(raw)) return false;
    const recs = [];
    for (const e of raw.events || []) recs.push({ type: "request", ts: e.ts, category: e.category, task: "other", ownAttempt: !!e.ownAttempt, triedFirst: !!e.triedFirst });
    for (const n of raw.nudges || []) {
      recs.push({ type: "nudge", ts: n.ts, id: n.id, category: n.category });
      if (n.response) recs.push({ type: "nudge_response", ts: n.ts, id: n.id, response: n.response });
    }
    for (const [day, apps] of Object.entries(raw.appTime || {})) {
      const ts = new Date(day + "T12:00:00").getTime();
      for (const [app, seconds] of Object.entries(apps)) recs.push({ type: "app_time", ts, day, app, seconds });
    }
    append("claude", recs.filter((r) => typeof r.ts === "number" && r.ts > 0));
    writeSettings(clean(raw)); // keeps installedAt, settings, snoozed; drops the arrays
    return { migrated: true, hadAppTime: Object.keys(raw.appTime || {}).length > 0 };
  }, false);
}

module.exports = {
  DIR, EVENTS_DIR, SETTINGS_FILE, DAY, RETENTION_DAYS, EDITION,
  normaliseSource, ensureDir, securePermissions, withLock, readSettings, writeSettings, updateSettings,
  rememberSkills, writeProfile, applyProfile, readJson,
  append, readAll, resolve, prune, deleteAll, migrate, dayKey,
};
