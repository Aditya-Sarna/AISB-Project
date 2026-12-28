// The study's database: one SQLite file. Prompts, names and emails are encrypted in it (AES-256-GCM, DATA_KEY);
// codes and tokens are kept only as hashes.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const store = require("../servers/sovereign-store"), M = require("../servers/sovereign-measures");
const { fold } = require("../servers/sovereign-metrics");
const { categoryOf } = require("../servers/sovereign-labels");
const DAY = 86400000, MAX_PROMPT = 400000;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"; // no letters that look alike
const newCode = () => "SOV-" + Array.from({ length: 12 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("").replace(/(.{4})(?=.)/g, "$1-");
const plainCode = (c) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^SOV/, "");

// What an event may hold: known fields with simple values. Anything else is dropped.
const TYPES = ["request", "copy", "label", "nudge", "nudge_response", "app_time", "switch"];
const TEXT = ["type", "uid", "id", "site", "category", "task", "app", "day", "response", "request", "ref"], NUMBER = ["ts", "seconds", "count"], FLAG = ["ownAttempt", "triedFirst", "firstResort", "followUp"];
const SIGNALS = ["clicks", "switches", "away", "typing", "pastes", "gap"];
function cleanEvent(r) {
  if (!TYPES.includes(r?.type)) return null;
  const o = {};
  for (const k of TEXT) if (typeof r[k] === "string" && r[k].length <= 80) o[k] = r[k];
  for (const k of NUMBER) if (Number.isFinite(r[k])) o[k] = r[k];
  for (const k of FLAG) if (typeof r[k] === "boolean") o[k] = r[k];
  if (r.signals && typeof r.signals === "object") { const s = Object.fromEntries(SIGNALS.filter((k) => Number.isFinite(r.signals[k])).map((k) => [k, r.signals[k]])); if (Object.keys(s).length) o.signals = s; }
  if (r.type === "request") o.category = categoryOf(r.category);
  return o;
}
function cleanPrompt(r) {
  if (typeof r?.prompt !== "string" || !r.prompt) return null;
  const o = { prompt: r.prompt.slice(0, MAX_PROMPT), ...(r.cut === true || r.prompt.length > MAX_PROMPT ? { cut: true } : {}) };
  for (const k of ["ref", "uid", "site"]) if (typeof r[k] === "string" && r[k].length <= 80) o[k] = r[k];
  for (const k of ["session_id", "segment_id"]) if (Number.isFinite(r[k])) o[k] = r[k];
  return o;
}

function open({ file, dataKey }) {
  const key = Buffer.from(dataKey, "hex");
  if (key.length !== 32) throw new Error("DATA_KEY must be 64 hexadecimal characters. Make one with: openssl rand -hex 32");
  const seal = (s) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv); return Buffer.concat([iv, c.update(s, "utf8"), c.final(), c.getAuthTag()]).toString("base64"); };
  const unseal = (s) => { const b = Buffer.from(s, "base64"), d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8"); };
  const emailId = (e) => crypto.createHmac("sha256", key).update(e.trim().toLowerCase()).digest("hex"); // to find someone without storing the address readably

  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS participants (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, email TEXT UNIQUE, about TEXT NOT NULL, created INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1) STRICT;
    CREATE TABLE IF NOT EXISTS devices (id INTEGER PRIMARY KEY, participant TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, platform TEXT, zone TEXT, created INTEGER NOT NULL, seen INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS items (participant TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL, ts INTEGER NOT NULL, source TEXT NOT NULL, data TEXT NOT NULL, received INTEGER NOT NULL, PRIMARY KEY (participant, kind, id)) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS items_time ON items (participant, kind, ts);
    CREATE TABLE IF NOT EXISTS log (ts INTEGER NOT NULL, what TEXT NOT NULL, participant TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS facts (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;`);
  try { fs.chmodSync(file, 0o600); } catch {}
  const cache = new Map(), q = (sql) => { if (!cache.has(sql)) cache.set(sql, db.prepare(sql)); return cache.get(sql); };
  // A wrong DATA_KEY must stop the server, not fill the database with text nobody can read together.
  const mark = q("SELECT value FROM facts WHERE name = 'key'").get();
  if (!mark) q("INSERT INTO facts VALUES ('key', ?)").run(seal("ok"));
  else try { unseal(mark.value); } catch { throw new Error("DATA_KEY isn't the key this database was made with."); }
  const all = (fn) => { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } };
  const note = (what, participant = null) => q("INSERT INTO log VALUES (?, ?, ?)").run(Date.now(), what, participant);

  function addParticipant({ name = "", email = "" }) {
    const mail = email.trim() ? emailId(email) : null;
    if (mail && q("SELECT 1 FROM participants WHERE email = ?").get(mail)) return null; // already signed up
    return all(() => {
      const n = Number(q("SELECT value FROM facts WHERE name = 'last'").get()?.value ?? 0) + 1, id = `P${String(n).padStart(3, "0")}`, code = newCode(); // a number is never used again
      q("INSERT INTO facts VALUES ('last', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(String(n));
      q("INSERT INTO participants (id, code, email, about, created) VALUES (?, ?, ?, ?, ?)").run(id, sha(plainCode(code)), mail, seal(JSON.stringify({ name: name.trim(), email: email.trim() })), Date.now());
      return { id, code };
    });
  }
  function resetCode(id) { // for a lost code; devices that already joined stay joined
    const code = newCode();
    return q("UPDATE participants SET code = ? WHERE id = ?").run(sha(plainCode(code)), id).changes ? code : null;
  }
  function join(code, { kind, platform, zone }) {
    const p = q("SELECT id, active FROM participants WHERE code = ?").get(sha(plainCode(code)));
    if (!p?.active) return null;
    const token = crypto.randomBytes(32).toString("base64url"), text = (v) => (typeof v === "string" && /^[\w/+\- ]{1,60}$/.test(v) ? v : null);
    try { if (zone) new Intl.DateTimeFormat("en", { timeZone: zone }); } catch { zone = null; }
    q("INSERT INTO devices (participant, token, kind, platform, zone, created) VALUES (?, ?, ?, ?, ?, ?)").run(p.id, sha(token), kind === "browser" ? "browser" : "desktop", text(platform), text(zone), Date.now());
    return { participant: p.id, token };
  }
  const device = (token) => q("SELECT d.id, d.participant FROM devices d JOIN participants p ON p.id = d.participant WHERE d.token = ? AND p.active = 1").get(sha(String(token))) ?? null;
  function save(who, items) {
    const now = Date.now();
    let saved = 0, rejected = 0;
    all(() => {
      for (const i of items) {
        const known = i && ["event", "prompt", "segment"].includes(i.kind) && typeof i.id === "string" && /^[A-Za-z0-9:_-]{1,120}$/.test(i.id) && Number.isFinite(i.ts) && i.ts > now - 400 * DAY && i.ts < now + DAY && typeof i.source === "string";
        const data = !known ? null : i.kind === "event" ? cleanEvent(i.data) : i.kind === "prompt" ? cleanPrompt(i.data) : (() => { const d = M.storedFields(i.data); return d?.segment_id ? d : null; })();
        if (!data) { rejected++; continue; }
        const row = [who.participant, i.kind, i.id, Math.round(i.ts), store.normaliseSource(i.source), i.kind === "prompt" ? seal(JSON.stringify(data)) : JSON.stringify(data), now];
        // A segment grows while someone reads and types, so a newer version replaces it. The rest never changes.
        saved += q(`INSERT INTO items VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO ${i.kind === "segment" ? "UPDATE SET data = excluded.data, received = excluded.received" : "NOTHING"}`).run(...row).changes ? 1 : 0;
      }
      q("UPDATE devices SET seen = ? WHERE id = ?").run(now, who.id);
    });
    return { saved, rejected };
  }

  // ---------- reading ----------
  const people = () => q("SELECT * FROM participants ORDER BY created, id").all().map((p) => ({ id: p.id, ...JSON.parse(unseal(p.about)), created: p.created, active: !!p.active }));
  const person = (id) => people().find((p) => p.id === id) ?? null;
  const devices = (id) => q("SELECT kind, platform, zone, created, seen FROM devices WHERE participant = ? ORDER BY created").all(id);
  const rows = (id, kind) => q("SELECT id, ts, source, data FROM items WHERE participant = ? AND kind = ? ORDER BY ts, id").all(id, kind);
  const events = (id) => rows(id, "event").map((r) => ({ ...JSON.parse(r.data), ts: r.ts, source: r.source }));
  const prompts = (id) => rows(id, "prompt").map((r) => ({ ...JSON.parse(unseal(r.data)), ts: r.ts, source: r.source }));
  const segments = (id) => { const out = {}; for (const r of rows(id, "segment")) (out[r.source] ??= []).push({ key: r.id.slice(r.source.length + 1), ...JSON.parse(r.data), ts: r.ts }); return out; };
  // Every message of one person, from every app, with its label and (where saved) its text.
  function messages(id) {
    const v = fold(store.resolve(events(id))), byRef = new Map(), out = [];
    for (const p of prompts(id)) byRef.set(p.uid ? `uid:${p.uid}` : p.ref ? `${p.source}:${p.ref}` : `alone:${byRef.size}`, p);
    for (const r of v.requests) {
      const k = r.uid ? `uid:${r.uid}` : `${r.source}:${r.ref}`, p = byRef.get(k);
      byRef.delete(k);
      out.push({ ...r, prompt: p?.prompt ?? null, ts: p?.ts ?? r.ts });
    }
    for (const p of byRef.values()) out.push({ type: "request", ts: p.ts, source: p.source, site: p.site, category: null, task: "other", prompt: p.prompt });
    return { ...v, messages: out.sort((a, b) => a.ts - b.ts) };
  }
  const setActive = (id, on) => all(() => { if (!on) q("DELETE FROM devices WHERE participant = ?").run(id); return q("UPDATE participants SET active = ? WHERE id = ?").run(on ? 1 : 0, id).changes > 0; });
  const erase = (id) => { const gone = q("DELETE FROM participants WHERE id = ?").run(id).changes > 0; if (gone) db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); return gone; };
  // A complete copy each day; the newest `keep` stay. Someone erased is gone from the copies once those have been replaced.
  function backup(dir, keep = 7) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const f = path.join(dir, `study-${new Date().toISOString().slice(0, 10)}.db`);
    if (fs.existsSync(f)) return null;
    const part = `${f}.part`; // a crash halfway mustn't leave something that looks like a good copy
    fs.rmSync(part, { force: true });
    q("VACUUM INTO ?").run(part);
    fs.chmodSync(part, 0o600);
    fs.renameSync(part, f);
    for (const old of fs.readdirSync(dir).filter((n) => /^study-[\d-]+\.db$/.test(n)).sort().slice(0, -keep)) fs.unlinkSync(path.join(dir, old));
    return f;
  }
  return { addParticipant, resetCode, join, device, save, people, person, devices, messages, segments, setActive, erase, backup, note, dropDevice: (d) => q("DELETE FROM devices WHERE id = ?").run(d.id), log: () => q("SELECT * FROM log ORDER BY ts DESC LIMIT 200").all(), ok: () => !!q("SELECT 1 AS ok").get().ok, close: () => { cache.clear(); db.close(); } };
}
module.exports = { open };
