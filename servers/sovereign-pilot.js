// The pilot study. Someone who has joined (with the code the researchers gave them) sends their records, detailed metrics
// and exact prompts to the study's server, where the data from all their apps comes together. Nobody else's data is sent.
// ~/.sovereign/pilot.json: { server, participant, token, joinedAt, files, segments, promptsTo, lastSync, error }.
// Everything has a fixed id, so sending something twice never counts it twice.
//   node sovereign-pilot.js sync     what kick() runs in the background
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), { spawn } = require("child_process");
const store = require("./sovereign-store");
const FILE = path.join(store.DIR, "pilot.json"), LOCK = path.join(store.DIR, "pilot.lock"), LAST = path.join(store.DIR, "pilot.last");
const MAX_ITEMS = 400, MAX_BYTES = 1024 * 1024, KICK_MS = Number(process.env.SOVEREIGN_PILOT_KICK_MS || 30000), SEGMENT_DAYS = 4;
const MAX_PROMPT = 400000; // what the server keeps of one message; sending more could make it refuse the whole batch, every time
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 24);

const study = () => ({ ...store.EDITION, ...(process.env.SOVEREIGN_PILOT_SERVER ? { server: process.env.SOVEREIGN_PILOT_SERVER } : {}) });
const read = () => store.readJson(FILE).value ?? {};
const joined = (p = read()) => !!(p.server && p.token);
function write(change) {
  store.ensureDir(store.DIR);
  const next = { ...read(), ...change }, tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
  return next;
}
// https only, except a server on this computer (for testing).
function checkServer(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error("This copy of Sovereign has no study server set. Ask the researchers for the pilot version."); }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))) throw new Error("The study server must use https.");
  return u.origin;
}
async function call(server, route, { method = "POST", token, body } = {}) {
  let r;
  try {
    r = await fetch(server + route, { method, redirect: "error", signal: AbortSignal.timeout(30000), headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  } catch { throw new Error("The study server can't be reached. Your data stays on this computer and is sent later."); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error || `The study server answered ${r.status}`), { status: r.status });
  return out;
}
async function join(code, { server = study().server } = {}) {
  const origin = checkServer(server), before = read();
  if (joined(before)) throw new Error("This computer has already joined the study. To use another code, leave first: sovereign pilot leave");
  const r = await call(origin, "/v1/join", { body: { code: String(code), kind: "desktop", platform: process.platform, zone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
  const again = before.participant === r.participant && before.server === origin; // rejoined: carry on where it stopped
  write({ server: origin, participant: r.participant, token: r.token, joinedAt: again ? before.joinedAt : Date.now(), ...(again ? {} : { files: {}, segments: {}, promptsTo: 0 }), error: null });
  // Participants have agreed to all of this in writing before they get a code.
  store.updateSettings((c) => { Object.assign(c.settings, { researchMetrics: true, copiedText: true, promptText: true, trackActivity: true, trackCopies: true, paused: false, ...(study().nudges === false ? { nudgesEnabled: false } : {}) }); });
  return { participant: r.participant };
}
async function leave({ erase = false } = {}) {
  const p = read();
  if (!joined(p)) return { left: false };
  await call(p.server, erase ? "/v1/me" : "/v1/device", { method: "DELETE", token: p.token }).catch((e) => { if (erase || (e.status !== 401 && e.status !== undefined)) throw e; });
  write({ token: null, error: null });
  return { left: true, erased: erase };
}
const status = () => { const p = read(); return { joined: joined(p), participant: p.participant ?? null, server: p.server ?? null, lastSync: p.lastSync ?? null, error: p.error ?? null }; };

// ---------- sending ----------
function* newEvents(p, files) {
  let names = [];
  try { names = fs.readdirSync(store.EVENTS_DIR).filter((n) => n.endsWith(".jsonl")); } catch {}
  for (const name of names.sort()) {
    const file = path.join(store.EVENTS_DIR, name), size = fs.statSync(file).size, source = name.split(".")[0];
    let at = files[name];
    if (!at || size < at.offset) at = files[name] = { offset: 0, epoch: crypto.randomBytes(8).toString("hex") }; // new, or started again
    if (size === at.offset) continue;
    const fd = fs.openSync(file, "r"), buf = Buffer.alloc(size - at.offset);
    try { fs.readSync(fd, buf, 0, buf.length, at.offset); } finally { fs.closeSync(fd); }
    for (let i = 0, j; (j = buf.indexOf(10, i)) >= 0; i = j + 1) {
      const start = at.offset, next = start + (j - i) + 1;
      let r;
      try { r = JSON.parse(buf.subarray(i, j).toString("utf8")); } catch {}
      yield { item: r && r.ts >= p.joinedAt ? { kind: "event", id: r.uid || `${at.epoch}:${start}`, ts: r.ts, source, data: r } : null, done: () => { files[name] = { ...files[name], offset: next }; } };
      at = { ...at, offset: next };
    }
  }
}
function* newPrompts(p, state) {
  const prompts = require("./sovereign-prompts");
  for (const r of prompts.readAll()) { // a minute's overlap: chats running side by side may save slightly out of order
    if (r.ts < p.joinedAt || r.ts < (p.promptsTo || 0) - 60000) continue;
    const { source, ts, id, ...data } = r;
    yield { item: { kind: "prompt", id: id || hash(`${source}:${ts}:${r.prompt}`), ts, source, data: r.prompt.length > MAX_PROMPT ? { ...data, prompt: r.prompt.slice(0, MAX_PROMPT), cut: true } : data }, done: () => { state.promptsTo = Math.max(state.promptsTo || 0, ts); } };
  }
}
function* newSegments(p, sent) {
  const recent = Date.now() - SEGMENT_DAYS * store.DAY;
  for (const [key, v] of Object.entries(sent)) if (v.ts < recent - store.DAY) delete sent[key];
  for (const [source, rows] of Object.entries(require("./sovereign-segments").current())) for (const r of rows) {
    if (r.ts < p.joinedAt || (p.lastSync && r.ts < Math.min(recent, p.lastSync - store.DAY))) continue;
    const id = `${source}:${r.key}`, h = hash(JSON.stringify(r));
    if (sent[id]?.h === h) continue;
    yield { item: { kind: "segment", id, ts: r.ts, source, data: r }, done: () => { sent[id] = { h, ts: r.ts }; } };
  }
}
function takeLock() {
  try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 120000) fs.unlinkSync(LOCK); } catch {}
  try { fs.closeSync(fs.openSync(LOCK, "wx", 0o600)); return true; } catch { return false; }
}
async function sync() {
  const p = read();
  if (!joined(p)) return { sent: 0, reason: "not_joined" };
  if (!takeLock()) return { sent: 0, reason: "busy" };
  const state = { files: { ...p.files }, segments: { ...p.segments }, promptsTo: p.promptsTo || 0 };
  let sent = 0, rejected = 0, batch = [], bytes = 0, done = [];
  // Someone may leave, or join with another code, while this runs: then nothing of this run may be written over that.
  const mine = () => read().token === p.token;
  const flush = async () => {
    if (!mine()) throw Object.assign(new Error("Left the study"), { changed: true });
    if (batch.length) {
      write({ files: { ...p.files, ...Object.fromEntries(Object.entries(state.files).map(([n, f]) => [n, { epoch: f.epoch, offset: p.files?.[n]?.epoch === f.epoch ? p.files[n].offset : 0 }])) } }); // ids first, so a crash can't change them
      const r = await call(p.server, "/v1/items", { token: p.token, body: { items: batch } });
      sent += r.saved; rejected += r.rejected;
      const now = new Date();
      fs.utimesSync(LOCK, now, now);
    }
    if (!mine()) throw Object.assign(new Error("Left the study"), { changed: true });
    for (const d of done) d();
    p.files = { ...state.files };
    write(state);
    batch = []; done = []; bytes = 0;
  };
  try {
    for (const list of [newEvents(p, state.files), newPrompts(p, state), newSegments(p, state.segments)]) for (const { item, done: d } of list) {
      const size = item ? Buffer.byteLength(JSON.stringify(item)) : 0;
      if (batch.length >= MAX_ITEMS || (batch.length && bytes + size > MAX_BYTES)) await flush();
      if (item) { batch.push(item); bytes += size; }
      done.push(d);
    }
    await flush();
    write({ lastSync: Date.now(), error: null });
    return { sent, rejected };
  } catch (e) {
    if (!e.changed && mine()) write({ error: e.message, ...(e.status === 401 ? { token: null } : {}) }); // 401: removed from the study
    throw e;
  } finally { try { fs.unlinkSync(LOCK); } catch {} }
}
// Sends in a separate process, so no app ever waits for the network. At most once every half minute.
function kick() {
  try {
    if (!joined()) return;
    try { if (Date.now() - fs.statSync(LAST).mtimeMs < KICK_MS) return; } catch {}
    fs.writeFileSync(LAST, "", { mode: 0o600 });
    const c = spawn(process.execPath, [__filename, "sync"], { detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, SOVEREIGN_DIR: store.DIR } });
    c.on("error", () => {});
    c.unref();
  } catch { /* the next message tries again */ }
}
module.exports = { study, joined, join, leave, status, sync, kick };
if (require.main === module && process.argv[2] === "sync") sync().then(() => process.exit(0), () => process.exit(1));
