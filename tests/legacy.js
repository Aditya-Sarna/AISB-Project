// A v0.1 server (an app not updated yet) running next to v0.3 on one data folder.
// Usage: node tests/legacy.js <path to the v0.1 sovereign-mcp.js>
if (process.env.PILOT) delete process.env.SOVEREIGN_EDITION; else process.env.SOVEREIGN_EDITION = '{"server":"","recordAll":false,"nudges":true}'; // the public version, unless PILOT=1
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path"), os = require("os");
const V03 = path.join(__dirname, "..", "servers", "sovereign-mcp.js");
const V01 = process.argv[2];
if (!V01 || !fs.existsSync(V01)) { console.log("usage: node tests/legacy.js <v0.1 server>"); process.exit(2); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sovlegacy-"));
let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function server(file, source) {
  const p = spawn("node", [file], { env: { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_SOURCE: source, SOVEREIGN_FRONT_APP_CMD: "echo Claude", SOVEREIGN_POLL_MS: "200", SOVEREIGN_FLUSH_MS: "200", SOVEREIGN_COPY_WATCH_CMD: "sleep 60" } });
  let buf = "", id = 0; const waiters = {};
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters[m.id]?.(m); } });
  const rpc = (method, params) => new Promise((r) => { const i = ++id; waiters[i] = r; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n"); });
  const call = async (name, args) => { const r = (await rpc("tools/call", { name, arguments: args })).result; return r.isError ? { ERROR: r.content[0].text } : r.structuredContent || JSON.parse(r.content[0].text); };
  return { rpc, call, stop: () => new Promise((r) => { p.on("exit", r); p.stdin.end(); }) };
}
(async () => {
  const old = server(V01, "claude");
  await old.rpc("initialize", {});
  for (let i = 0; i < 3; i++) await old.call("sovereign_log", { category: "substitution" });
  const desk = server(V03, "claude-desktop");
  await desk.rpc("initialize", {});
  let u = await desk.call("sovereign_usage", { period: "today" });
  check("0.3 sees 0.1's earlier requests", u.requests === 3, `requests ${u.requests}`);

  await old.call("sovereign_log", { category: "lookup" });       // 0.1 keeps writing into state.json
  await desk.call("sovereign_log", { category: "interpreting_for_others", task: "study" });
  await desk.call("sovereign_settings", { nudge_style: "challenge" }); // a 0.3 settings write
  await old.call("sovereign_log", { category: "delegation" });
  u = await desk.call("sovereign_usage", { period: "today" });
  check("requests from both versions counted once each", u.requests === 6, `requests ${u.requests}`);
  check("by app: Claude (0.1) and Claude (chat)", u.by_app.Claude?.requests === 5 && u.by_app["Claude (chat)"]?.requests === 1, JSON.stringify(u.by_app));

  await sleep(2500); // both trackers tick with "Claude" in front
  await desk.stop(); await old.stop();
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json")));
  const v01Secs = Object.values(st.appTime || {}).flatMap(Object.values).reduce((a, b) => a + b, 0);
  const v03Secs = fs.readdirSync(path.join(dir, "events")).filter((f) => f.startsWith("claude-desktop."))
    .flatMap((f) => fs.readFileSync(path.join(dir, "events", f), "utf8").trim().split("\n").map((l) => JSON.parse(l))).filter((r) => r.type === "app_time").reduce((a, r) => a + r.seconds, 0);
  check("app time counted by 0.1 only, not twice", v03Secs === 0, `0.3 wrote ${v03Secs}s`);
  check("settings kept as 0.3 wrote them", st.settings.nudgeStyle === "challenge");
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
