#!/usr/bin/env node
// Sovereign browser bridge — Chrome starts this process to pass labels from the browser extension to the shared
// store (native messaging: a 4-byte length, then JSON, over stdin/stdout). Chrome only lets the extension IDs
// listed in the host manifest start it. Every record is rebuilt from known fields, so nothing else can be stored.
"use strict";
const store = require("./sovereign-store");
const { categoryOf, RESPONSES, SITE_NAMES, cleanSignals } = require("./sovereign-labels");
const { decode, encode } = require("./sovereign-profile");
const segments = require("./sovereign-segments");
const { report } = require("./sovereign-metrics");
const MAX_MESSAGE = 1024 * 1024, MAX_RECORDS = 500;
const REQUEST_ID = /^[a-z0-9]{8,32}-q\d{1,12}$/;
const UID = /^[a-z0-9]{8,32}-[qcnrl]\d{1,12}$/, NUDGE_ID = /^[a-z0-9]{8,32}-n\d{1,12}$/;

function toRecord(r, now) {
  if (!r || typeof r !== "object" || !UID.test(r.uid) || !Number.isFinite(r.ts)) return null;
  if (r.ts < now - (store.RETENTION_DAYS + 1) * store.DAY || r.ts > now + store.DAY) return null;
  const base = { type: r.type, ts: Math.round(r.ts), uid: r.uid }, hasSite = Object.hasOwn(SITE_NAMES, r.site);
  switch (r.type) {
    case "request":
      if (!hasSite || (r.category !== null && !categoryOf(r.category))) return null; // null: its AI has given no label yet
      const signals = cleanSignals(r.signals);
      return { ...(signals ? { signals } : {}), ...base, site: r.site, category: categoryOf(r.category), task: "other", ownAttempt: r.ownAttempt === true, triedFirst: false, firstResort: r.firstResort === true };
    case "copy": return hasSite ? { ...base, site: r.site, app: "browser", count: 1 } : null;
    case "label": return REQUEST_ID.test(r.request) && categoryOf(r.category) ? { ...base, request: r.request, category: categoryOf(r.category) } : null; // a corrected label
    case "nudge": return { ...base, id: r.uid, category: categoryOf(r.category) };
    case "nudge_response": return NUDGE_ID.test(r.nudge) && RESPONSES.includes(r.response) ? { ...base, id: r.nudge, response: r.response } : null;
    default: return null;
  }
}
function handle(m) {
  const setup = () => { const { settings: s } = store.readSettings(); return { profile: s.profile ? encode(s.profile) : null }; };
  if (m?.type === "hello") return { ok: true, ...setup() };
  if (m?.type === "profile") { const p = decode(m.code); if (!p) return { ok: false, error: "bad setup code" }; store.applyProfile(p); return { ok: true, ...setup() }; }
  if (m?.type === "report") return { ok: true, report: report([7, 30, 60].includes(m.days) ? m.days : 7) };
  if (m?.type === "segments" && Array.isArray(m.rows) && m.rows.length <= MAX_RECORDS) { // the extension's own switch turns these on; log() keeps known fields only
    const now = Date.now(), rows = m.rows.filter((r) => r && typeof r === "object" && r.ts > now - (store.RETENTION_DAYS + 1) * store.DAY && r.ts < now + store.DAY);
    segments.log("chrome", rows);
    return { ok: true, added: rows.length };
  }
  if (m?.type !== "records" || !Array.isArray(m.records) || m.records.length > MAX_RECORDS) return { ok: false, error: "bad request" };
  const now = Date.now(), valid = m.records.map((r) => toRecord(r, now)).filter(Boolean);
  const busy = {};
  const added = store.withLock(".bridge.lock", 2000, () => {
    const known = new Set(store.readAll(0, "chrome").map((r) => r.uid));
    const fresh = valid.filter((r) => !known.has(r.uid) && known.add(r.uid));
    if (fresh.length) store.append("chrome", fresh);
    return fresh.length;
  }, busy);
  return added === busy ? { ok: false, error: "busy" } : { ok: true, added, skipped: m.records.length - added };
}
function reply(value) {
  const body = Buffer.from(JSON.stringify(value)), size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([size, body]));
}

let buf = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const size = buf.readUInt32LE(0);
    if (size > MAX_MESSAGE) { reply({ ok: false, error: "message too large" }); process.stdin.destroy(); return; }
    if (buf.length < 4 + size) return;
    const body = buf.subarray(4, 4 + size).toString("utf8");
    buf = buf.subarray(4 + size);
    let out;
    try { out = handle(JSON.parse(body)); } catch (e) { out = { ok: false, error: e instanceof SyntaxError ? "bad request" : `can't save: ${e.code || e.message}` }; }
    reply(out);
  }
});
