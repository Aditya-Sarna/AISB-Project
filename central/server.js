#!/usr/bin/env node
// The study's server. Participants' apps send data to it (they can never read any); the researchers sign in to see it.
// Needs Node 24 and nothing else. Put it behind https: see central/README.md.
"use strict";
const http = require("http"), crypto = require("crypto"), path = require("path");
const { open } = require("./db"), { STYLE, pages, messagesCsv, metricsCsv } = require("./pages");
const MAX_BODY = 4 * 1024 * 1024, SESSION_MS = 8 * 3600 * 1000;

function start(env = process.env) {
  for (const [name, least] of [["ADMIN_KEY", 16], ["SIGNUP_KEY", 8], ["DATA_KEY", 64]]) if ((env[name] ?? "").length < least) throw new Error(`Set ${name} (at least ${least} characters). See central/README.md.`);
  if (env.ADMIN_KEY === env.SIGNUP_KEY) throw new Error("ADMIN_KEY and SIGNUP_KEY must be different: participants get to know SIGNUP_KEY.");
  const dir = env.DATA_DIR || path.join(__dirname, "data"), db = open({ file: path.join(dir, "study.db"), dataKey: env.DATA_KEY });
  const secret = crypto.createHmac("sha256", env.DATA_KEY).update(`session:${env.ADMIN_KEY}`).digest(), secure = env.INSECURE_COOKIES !== "1";
  const same = (a, b) => crypto.timingSafeEqual(crypto.createHash("sha256").update(String(a)).digest(), crypto.createHash("sha256").update(String(b)).digest());
  const sign = (until) => `${until}.${crypto.createHmac("sha256", secret).update(String(until)).digest("base64url")}`;
  const COOKIE = secure ? "__Host-study" : "study", cookie = (v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;
  const signedIn = (req) => { const v = (req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1), until = Number(v?.split(".")[0]); return until > Date.now() && same(v, sign(until)); };

  // Limits: wrong passwords and codes per address (right ones don't count: a whole class may join from one address), and uploads per device.
  const seen = new Map();
  const ip = (req) => (env.TRUST_PROXY === "1" ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim() : "") || req.socket.remoteAddress;
  function tooMany(name, max, ms) {
    const now = Date.now(), e = seen.get(name);
    if (!e || e.until < now) { seen.set(name, { n: 1, until: now + ms }); return false; }
    return ++e.n > max;
  }
  const blocked = (name, max) => { const e = seen.get(name); return !!e && e.until > Date.now() && e.n >= max; };

  const HEAD = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", ...(secure ? { "Strict-Transport-Security": "max-age=31536000" } : {}) };
  const fail = (status, message) => Object.assign(new Error(message), { status });
  function body(req) {
    return new Promise((ok, no) => {
      const parts = []; let size = 0;
      req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { no(fail(413, "Too much at once")); req.removeAllListeners("data"); req.resume(); } else parts.push(c); });
      req.on("end", () => ok(Buffer.concat(parts).toString("utf8")));
      req.on("error", no);
    });
  }
  const form = async (req) => Object.fromEntries(new URLSearchParams(await body(req)));
  async function json(req) { let v; try { v = JSON.parse(await body(req)); } catch (e) { throw e.status ? e : fail(400, "Not valid JSON"); } if (!v || typeof v !== "object") throw fail(400, "Not valid JSON"); return v; }

  async function api(req, res, route) {
    const origin = req.headers.origin, extension = /^chrome-extension:\/\/[a-p]{32}$/.test(origin ?? "");
    const send = (status, v) => { res.writeHead(status, { ...HEAD, "Content-Type": "application/json", ...(extension ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}) }); res.end(v ? JSON.stringify(v) : ""); };
    try {
      if (req.method === "OPTIONS") { if (!extension) return send(403); res.setHeader("Access-Control-Allow-Methods", "POST, DELETE"); res.setHeader("Access-Control-Allow-Headers", "authorization, content-type"); res.setHeader("Access-Control-Max-Age", "86400"); return send(204); }
      if (route === "POST /v1/join") {
        if (blocked(`join:${ip(req)}`, 20)) throw fail(429, "Too many tries. Wait ten minutes.");
        const m = await json(req), r = db.join(m.code, m);
        if (!r) tooMany(`join:${ip(req)}`, 20, 10 * 60000);
        if (!r) throw fail(403, "That code isn't right. Check it, or ask the researchers for a new one.");
        db.note("joined on a device", r.participant);
        return send(200, r);
      }
      const who = db.device((req.headers.authorization ?? "").replace(/^Bearer /, ""));
      if (!who) { if (tooMany(`token:${ip(req)}`, 100, 60000)) throw fail(429, "Too many tries"); throw fail(401, "This device isn't in the study any more."); }
      if (route === "POST /v1/items") {
        if (tooMany(`items:${who.id}`, 300, 60000)) throw fail(429, "Too many requests. The rest is sent later.");
        const m = await json(req);
        if (!Array.isArray(m.items) || m.items.length > 500) throw fail(400, "Send up to 500 items");
        return send(200, db.save(who, m.items));
      }
      if (route === "DELETE /v1/device") { db.dropDevice(who); db.note("left on a device", who.participant); return send(200, { ok: true }); }
      if (route === "DELETE /v1/me") { db.erase(who.participant); db.note("erased by the participant", who.participant); return send(200, { ok: true }); }
      throw fail(404, "Not found");
    } catch (e) { if (!e.status) console.error(new Date().toISOString(), e); send(e.status ?? 500, { error: e.status ? e.message : "Something went wrong on the study server" }); }
  }

  async function site(req, res, url, route) {
    const page = (status, text, more = {}) => { res.writeHead(status, { ...HEAD, "Content-Type": "text/html; charset=utf-8", ...more }); res.end(text); };
    const go = (to, more = {}) => { res.writeHead(303, { ...HEAD, Location: to, ...more }); res.end(); };
    if (route === "GET /style.css") { res.writeHead(200, { ...HEAD, "Cache-Control": "max-age=3600", "Content-Type": "text/css" }); return res.end(STYLE); }
    if (route === "GET /health") { res.writeHead(db.ok() ? 200 : 500, HEAD); return res.end("ok"); }
    if (route === "GET /") return go("/signup");
    if (req.method === "POST") { // only from our own pages
      let from = null;
      try { from = new URL(req.headers.origin).host; } catch {}
      if (from !== req.headers.host) return page(403, pages.message("Not allowed", "Open the page again and retry."));
    }
    if (route === "GET /signup") return page(200, pages.signup());
    if (route === "POST /signup") {
      if (blocked(`signup:${ip(req)}`, 20)) return page(429, pages.signup("Too many tries. Wait ten minutes."));
      const f = await form(req);
      if (!same(f.key, env.SIGNUP_KEY)) tooMany(`signup:${ip(req)}`, 20, 10 * 60000);
      if (!same(f.key, env.SIGNUP_KEY)) return page(403, pages.signup("That study key isn't right."));
      if (!f.name?.trim() || !/^\S+@\S+$/.test(f.email?.trim() ?? "") || f.name.length > 100 || f.email.length > 200) return page(400, pages.signup("Fill in your name and email address."));
      if (f.agreed !== "yes") return page(400, pages.signup("You can join once you've signed the agreement."));
      const r = db.addParticipant(f);
      if (!r) return page(409, pages.signup("This address has already signed up. Ask the researchers for a new code."));
      db.note("signed up", r.id);
      return page(200, pages.code(r, false));
    }
    if (!url.pathname.startsWith("/admin")) return page(404, pages.message("Not found", "There's nothing here."));
    if (route === "POST /admin/login") {
      if (blocked(`login:${ip(req)}`, 10)) return page(429, pages.login("Too many tries. Wait ten minutes."));
      const f = await form(req);
      if (!same(f.key, env.ADMIN_KEY)) { tooMany(`login:${ip(req)}`, 10, 10 * 60000); db.note("wrong password"); return page(403, pages.login("That password isn't right.")); }
      db.note("signed in");
      return go("/admin", { "Set-Cookie": cookie(sign(Date.now() + SESSION_MS), SESSION_MS / 1000) });
    }
    if (!signedIn(req)) return page(route === "GET /admin" ? 200 : 401, pages.login());
    if (route === "POST /admin/logout") return go("/admin", { "Set-Cookie": cookie("", 0) });
    if (route === "GET /admin") return page(200, pages.people(db));
    if (route === "GET /admin/log") return page(200, pages.log(db));
    if (route === "POST /admin/add") {
      const r = db.addParticipant(await form(req));
      if (!r) return page(409, pages.message("Already there", "Someone with this email address is already in the study.", true));
      db.note("added", r.id);
      return page(200, pages.code(r, true));
    }
    const csv = /^\/admin\/export\/(messages|metrics)\.csv$/.exec(url.pathname);
    if (csv && req.method === "GET") {
      const p = url.searchParams.get("p"), ids = p ? [p] : db.people().map((x) => x.id);
      if (p && !db.person(p)) return page(404, pages.message("Not found", "There's no such participant.", true));
      db.note(`exported ${csv[1]}`, p);
      res.writeHead(200, { ...HEAD, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${csv[1]}${p ? `-${p}` : ""}.csv"` });
      for (const line of (csv[1] === "messages" ? messagesCsv : metricsCsv)(db, ids)) {
        if (res.destroyed) return; // the download was stopped
        if (!res.write(line)) await new Promise((r) => { const go = () => { res.off("drain", go); res.off("close", go); r(); }; res.on("drain", go); res.on("close", go); });
      }
      return res.end();
    }
    const m = /^\/admin\/p\/(P\d+)(?:\/(code|stop|start|erase))?$/.exec(url.pathname), p = m && db.person(m[1]);
    if (!p) return page(404, pages.message("Not found", "There's no such page.", true));
    if (req.method === "GET" && !m[2]) { db.note("viewed", p.id); return page(200, pages.person(db, p, Number(url.searchParams.get("page")))); }
    if (req.method === "GET" && m[2] === "erase") return page(200, pages.erase(p));
    if (req.method !== "POST" || !m[2]) return page(405, pages.message("Not allowed", "That doesn't work here.", true));
    db.note({ code: "new code", stop: "stopped", start: "allowed again", erase: "erased" }[m[2]], p.id);
    if (m[2] === "code") return page(200, pages.code({ id: p.id, code: db.resetCode(p.id) }, true));
    if (m[2] === "erase") { db.erase(p.id); return go("/admin"); }
    db.setActive(p.id, m[2] === "start");
    return go(`/admin/p/${p.id}`);
  }

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, "http://x"); } catch { res.writeHead(400, HEAD); return res.end(); }
    const route = `${req.method} ${url.pathname}`;
    (url.pathname.startsWith("/v1/") ? api(req, res, route) : site(req, res, url, route)).catch((e) => {
      if (!e.status) console.error(new Date().toISOString(), e);
      if (!res.headersSent) res.writeHead(e.status ?? 500, HEAD);
      res.end(e.status ? e.message : "Something went wrong.");
    });
  });
  server.requestTimeout = 60000; server.headersTimeout = 15000;
  const daily = () => { for (const [k, e] of seen) if (e.until < Date.now()) seen.delete(k); try { db.backup(path.join(dir, "backups")); } catch (e) { console.error(new Date().toISOString(), "backup failed", e); } };
  const timer = setInterval(daily, 3600000);
  daily();
  const stop = () => new Promise((r) => { clearInterval(timer); server.close(() => { db.close(); r(); }); server.closeIdleConnections(); });
  return new Promise((ok, no) => { server.once("error", no); server.listen(Number(env.PORT ?? 8787), env.HOST || "0.0.0.0", () => ok({ port: server.address().port, db, stop })); });
}
// Hosts hand over a disk that belongs to root. In the container this starts as root, makes the disk its own, then gives root up.
function dropRoot(env = process.env, p = process) {
  if (!env.RUN_AS || p.getuid?.() !== 0) return;
  const fs = require("fs"), { uid, gid } = fs.statSync(env.RUN_AS), dir = env.DATA_DIR;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of [dir, ...fs.readdirSync(dir, { recursive: true }).map((n) => path.join(dir, n))]) fs.lchownSync(f, uid, gid);
  p.setgroups([]); p.setgid(gid); p.setuid(uid);
}
module.exports = { start, dropRoot };
if (require.main === module) Promise.resolve().then(() => dropRoot()).then(() => start()).then((s) => {
  console.log(`Study server on port ${s.port}`);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => s.stop().then(() => process.exit(0)));
}, (e) => { console.error(e.message); process.exit(1); });
