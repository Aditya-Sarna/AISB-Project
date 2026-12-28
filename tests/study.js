// A real study server for the tests, on a free port.
"use strict";
const { ROOT, tmp } = require("./helpers"), path = require("path"), { spawn } = require("child_process");
const KEYS = { ADMIN_KEY: "test-admin-password-1", SIGNUP_KEY: "test-study-key", DATA_KEY: "ab".repeat(32) };
async function study(more = {}) {
  const dir = more.DATA_DIR || tmp(), env = { ...process.env, ...KEYS, DATA_DIR: dir, PORT: "0", HOST: "127.0.0.1", INSECURE_COOKIES: "1", ...more };
  const p = spawn(process.execPath, [path.join(ROOT, "central", "server.js")], { env });
  let out = "", err = "";
  p.stderr.on("data", (d) => { err += d; });
  const port = await new Promise((ok) => { p.stdout.on("data", (d) => { out += d; const m = /port (\d+)/.exec(out); if (m) ok(Number(m[1])); }); p.on("exit", () => ok(null)); });
  const url = `http://127.0.0.1:${port}`;
  let cookie = "";
  const page = async (route, form, headers = {}) => { const r = await fetch(url + route, { redirect: "manual", method: form ? "POST" : "GET", headers: { cookie, ...(form ? { origin: url, "content-type": "application/x-www-form-urlencoded" } : {}), ...headers }, body: form && new URLSearchParams(form).toString() }); return { status: r.status, headers: r.headers, text: await r.text() }; };
  const login = async () => { const r = await page("/admin/login", { key: KEYS.ADMIN_KEY }); cookie = r.headers.get("set-cookie")?.split(";")[0] ?? ""; return r; };
  const signup = async (name, email) => /SOV-[A-Z0-9-]{14}/.exec((await page("/signup", { name, email, key: KEYS.SIGNUP_KEY, agreed: "yes" })).text)?.[0];
  const api = async (method, route, token, body) => { const r = await fetch(url + route, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  return { url, port, dir, page, login, signup, api, err: () => err, stop: () => new Promise((r) => { if (p.exitCode !== null) return r(); p.on("exit", r); p.kill("SIGTERM"); }) };
}
module.exports = { study, KEYS };
