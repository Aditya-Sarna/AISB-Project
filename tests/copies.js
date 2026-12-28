// Copy counting: a fake watcher (tail -f on a feed file) stands in for the macOS clipboard watcher.
// Two servers share one data folder; only the tracker-lock owner may count, so nothing is counted twice.
if (process.env.PILOT) delete process.env.SOVEREIGN_EDITION; else process.env.SOVEREIGN_EDITION = '{"server":"","recordAll":false,"nudges":true}'; // the public version, unless PILOT=1
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path"), os = require("os");
const SERVER = path.join(__dirname, "..", "servers", "sovereign-mcp.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sovcopy-"));
const FEED = path.join(dir, "feed");
fs.writeFileSync(FEED, "");
let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const copy = (app, n = 1) => fs.appendFileSync(FEED, JSON.stringify({ n, app }) + "\n");

function server(source) {
  const p = spawn("node", [SERVER], { env: { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_SOURCE: source,
    SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_POLL_MS: "100", SOVEREIGN_FOLLOW_UP_MS: "1500",
    SOVEREIGN_COPY_WATCH_CMD: `exec tail -n 0 -f "${FEED}"` } });
  let buf = "", id = 0; const waiters = {};
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters[m.id]?.(m); } });
  const rpc = (method, params) => new Promise((r) => { const i = ++id; waiters[i] = r; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n"); });
  const call = async (name, args) => { const r = (await rpc("tools/call", { name, arguments: args })).result; return r.isError ? { ERROR: r.content[0].text } : r.structuredContent; };
  return { rpc, call, stop: () => new Promise((r) => { p.on("exit", r); p.stdin.end(); }) };
}
const copies = async (s) => (await s.call("sovereign_usage", { period: "today" })).copies_from_ai_apps;

(async () => {
  const claude = server("claude"), gpt = server("chatgpt");
  await Promise.all([claude, gpt].map((a) => a.rpc("initialize", {})));
  await sleep(600); // first ticks: one of them takes the tracker lock and starts the watcher

  copy("Claude"); copy("ChatGPT", 2); copy("Google Chrome"); copy("Terminal");
  await sleep(400);
  let c = await copies(claude);
  check("copies in AI apps counted once, others ignored", c.total === 3 && c.by_app.Claude === 1 && c.by_app.ChatGPT === 2, JSON.stringify(c.by_app));
  check("not yet judged inside the 3-minute window", c.without_follow_up === 0);

  await sleep(1600); // the first three are now past the window with no request after them
  copy("Claude");
  await sleep(300);
  await gpt.call("sovereign_log", { category: "interpreting_for_others", task: "study" }); // a follow-up question
  await sleep(1600);
  c = await copies(gpt);
  check("no request within the window = without follow-up; a request after = followed up", c.total === 4 && c.without_follow_up === 3, `total ${c.total}, without ${c.without_follow_up}`);

  const owner = fs.readFileSync(path.join(dir, "tracker.lock"), "utf8").split(" ")[1];
  const [own, other] = owner === "claude" ? [claude, gpt] : [gpt, claude];
  await own.stop();
  await sleep(600); // the other server takes over the lock and starts its own watcher
  copy("Claude");
  await sleep(400);
  check("counting carries on after the owning app closes", (await copies(other)).total === 5);

  let s;
  if (!process.env.PILOT) { // the pilot can only be paused
  s = await other.call("sovereign_settings", { track_copies: false });
  check("can be turned off", s.copy_tracking === "off");
  copy("Claude"); await sleep(400);
  check("off: nothing recorded, usage says off", (await copies(other)) === "off");
  }
  await other.call("sovereign_settings", { track_copies: true, paused: true });
  copy("Claude"); await sleep(400);
  await other.call("sovereign_settings", { paused: false });
  check("paused: nothing recorded", (await copies(other)).total === 5);

  const recs = fs.readdirSync(path.join(dir, "events")).flatMap((f) => fs.readFileSync(path.join(dir, "events", f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  const keys = [...new Set(recs.filter((r) => r.type === "copy").flatMap(Object.keys))].sort().join(",");
  check("copy records hold only app, count, time", keys === "app,count,ts,type", keys);

  await other.stop();
  await sleep(200);
  check("lock released", !fs.existsSync(path.join(dir, "tracker.lock")));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
