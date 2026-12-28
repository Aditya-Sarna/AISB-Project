// Makes sure every request is logged. The prompt hook gives each message a random reference; sovereign_log stores it with
// the label; when the reply is done, the hook looks for references without a record. Only references and times are kept.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const store = require("./sovereign-store");
const DIR = path.join(store.DIR, "asked");
const REF = /^[0-9a-f]{8}$/, REST = 3600 * 1000; // after asking again didn't help, don't ask for an hour: the tools may be missing

const file = (source, session) => path.join(DIR, `${store.normaliseSource(source)}.${crypto.createHash("sha256").update(String(session || "")).digest("hex").slice(0, 12)}.json`);
const read = (f) => { const v = store.readJson(f).value; return { waiting: Array.isArray(v?.waiting) ? v.waiting.filter((w) => REF.test(w?.ref) && w.ts > Date.now() - store.DAY) : [], restUntil: Number(v?.restUntil) || 0, turn: v?.turn ?? null, asking: v?.asking === true }; };
function write(f, value) { store.ensureDir(DIR); fs.writeFileSync(f, JSON.stringify(value), { mode: 0o600 }); }
function prune() {
  let names = [];
  try { names = fs.readdirSync(DIR); } catch {}
  for (const n of names) try { if (fs.statSync(path.join(DIR, n)).mtimeMs < Date.now() - store.DAY) fs.unlinkSync(path.join(DIR, n)); } catch {}
}
// A message was sent. Returns its reference.
function add(source, session) {
  prune();
  const f = file(source, session), a = read(f), ref = crypto.randomBytes(4).toString("hex");
  write(f, { ...a, waiting: [...a.waiting, { ref, ts: Date.now() }] });
  return ref;
}
// The reply is done. Returns the references to ask for again; without canAsk, or once asking didn't help, the requests are
// recorded without a label instead, so none is lost.
// done(ref): another way to know, for a chat in the cloud, where the labels are kept elsewhere.
function settle(source, session, canAsk, askedAlready, done = () => false) {
  const f = file(source, session), a = read(f);
  if (!a.waiting.length) return [];
  const mine = store.readAll(a.waiting[0].ts - 1, store.normaliseSource(source)).filter((r) => r.type === "request");
  const known = new Set(mine.map((r) => r.ref).filter(Boolean)), loose = mine.filter((r) => !r.ref).map((r) => r.ts); // logged without its reference
  const missing = a.waiting.filter((w) => {
    if (known.has(w.ref) || done(w.ref)) return false;
    const i = loose.findIndex((ts) => ts >= w.ts);
    if (i >= 0) loose.splice(i, 1);
    return i < 0;
  });
  if (missing.length && canAsk && !askedAlready && Date.now() >= a.restUntil) { write(f, { ...a, waiting: missing, asking: true }); return missing.map((w) => w.ref); }
  if (missing.length) store.append(source, missing.map((w) => ({ type: "request", ts: w.ts, category: null, task: "other", ownAttempt: false, triedFirst: false, ref: w.ref })));
  write(f, { turn: a.turn, waiting: [], restUntil: !missing.length ? 0 : askedAlready ? Date.now() + REST : a.restUntil });
  return [];
}
// For an app that only reports model calls: is this the first one for a new message? Not when it's still the answer to the
// same message, and not when we asked for a label ourselves.
function isNew(source, session, turn, first) {
  const f = file(source, session), a = read(f);
  if (a.asking && turn === a.turn) return false;
  if (turn === a.turn && !first) return false;
  write(f, { ...a, turn, asking: false });
  return true;
}
// Did a hook on this computer hand out this reference?
function ours(source, ref) {
  let names = [];
  try { names = fs.readdirSync(DIR).filter((n) => n.startsWith(`${store.normaliseSource(source)}.`)); } catch {}
  return names.some((n) => read(path.join(DIR, n)).waiting.some((w) => w.ref === ref));
}
module.exports = { ours, REF, add, settle, isNew };
