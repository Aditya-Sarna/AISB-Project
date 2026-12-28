// Runs three servers (Claude, ChatGPT, Gemini) on one data folder at once and checks:
// no lost logs, per-app counts, shared nudge limits, one app-time tracker, takeover, and v0.1 migration.
const { spawn } = require("child_process");
process.env.SOVEREIGN_EDITION = '{"server":"","recordAll":false,"nudges":true}'; // the public version
const fs = require("fs"), path = require("path"), os = require("os");
const SERVER = path.join(__dirname, "..", "servers", "sovereign-mcp.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sovmulti-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); if (!ok) fails++; };

function server(source) {
  const p = spawn("node", [SERVER], { env: { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_SOURCE: source,
    SOVEREIGN_FRONT_APP_CMD: "echo Claude", SOVEREIGN_POLL_MS: "50", SOVEREIGN_FLUSH_MS: "200", SOVEREIGN_COOLDOWN_MS: "0" } });
  let buf = "", id = 0; const waiters = {};
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters[m.id]?.(m); } });
  p.stderr.on("data", (d) => console.log(source, "STDERR", String(d)));
  const rpc = (method, params) => new Promise((r) => { const i = ++id; waiters[i] = r; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n"); });
  const call = async (name, args) => (await rpc("tools/call", { name, arguments: args })).result.structuredContent;
  const exited = new Promise((r) => p.on("exit", r));
  return { p, rpc, call, stop: () => { p.stdin.end(); return exited; } };
}

(async () => {
  // v0.1 state with 3 events, a nudge and app time, started 10 days ago
  const old = Date.now() - 10 * 864e5;
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ version: 1, installedAt: old,
    settings: { goals: ["substitution", "delegation"], nudgesEnabled: true, maxNudgesPerDay: 2, baselineDays: 7, paused: false }, snoozed: [],
    events: [1, 2, 3].map((k) => ({ ts: Date.now() - k * 1000, category: "lookup", ownAttempt: false, triedFirst: false })),
    nudges: [{ id: "old1", ts: Date.now() - 864e5 * 2, category: "substitution", response: "accepted" }],
    appTime: { [new Date(Date.now() - 864e5 * 2).toISOString().slice(0, 10)]: { Claude: 600 } } }));

  const apps = ["claude", "chatgpt", "gemini"].map(server);
  await Promise.all(apps.map((a) => a.rpc("initialize", {})));
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json")));
  check("migration emptied state.json", !st.events && !st.nudges && !st.appTime && st.installedAt === old);

  // 50 concurrent logs from each app (lookup: never nudges)
  await Promise.all(apps.flatMap((a) => Array.from({ length: 50 }, () => a.call("sovereign_log", { category: "find_learn" }))));
  let u = await apps[1].call("sovereign_usage", { period: "today" });
  check("labels from before 2.0 are counted, but not guessed at", u.without_a_label === 3 && u.mix_percent["Find out or learn"] === 100, JSON.stringify(u.mix_percent));
  check("no lost logs", u.requests === 153, `(got ${u.requests}, want 150 + 3 migrated)`);
  check("per-app counts", u.by_app.Claude?.requests === 53 && u.by_app.ChatGPT?.requests === 50 && u.by_app.Gemini?.requests === 50, JSON.stringify(u.by_app));

  // shared nudge limit: past the baseline, 2/day across all apps
  const r = await Promise.all([apps[0], apps[1], apps[2], apps[0], apps[1]].map((a) => a.call("sovereign_log", { category: "write_create" })));
  const shown = r.filter((x) => x.nudge).length;
  check("concurrent logs across apps show at most 2 nudges/day", shown === 2, `(shown ${shown})`);
  const later = await apps[2].call("sovereign_log", { category: "decide_plan" });
  check("daily limit applies to an app that showed none", later.reason === "daily_limit", later.reason);
  const nud = r.find((x) => x.nudge).nudge;
  const resp = await apps[2].call("sovereign_nudge_response", { nudge_id: nud.id, response: "snoozed_category" });
  check("nudge from one app answered in another", resp.recorded && resp.snoozed.includes("Write or create"));

  // one tracker: run 1.5 s with Claude in front; three trackers would give ~4.5 s
  await sleep(1500);
  const lock = fs.readFileSync(path.join(dir, "tracker.lock"), "utf8");
  const owner = apps.find((a) => lock.startsWith(String(a.p.pid)));
  check("exactly one tracker holds the lock", !!owner, lock);
  u = await owner.call("sovereign_usage", { period: "today" });
  const todaySec = u.minutes_in_ai_apps.Claude * 60; // minutes are rounded; check raw files instead
  const recs = fs.readdirSync(path.join(dir, "events")).flatMap((f) => fs.readFileSync(path.join(dir, "events", f), "utf8").split("\n").filter(Boolean).map(JSON.parse));
  const today = new Date().toISOString().slice(0, 10);
  const secs = recs.filter((x) => x.type === "app_time" && x.ts > Date.now() - 60000).reduce((s, x) => s + x.seconds, 0);
  check("app time counted once, not per app", secs > 0.6 && secs < 2.2, `(${secs.toFixed(2)} s written in ~1.5 s)`);

  // takeover: the owner's app closes; another server takes the lock
  await owner.stop();
  check("lock released on exit", !fs.existsSync(path.join(dir, "tracker.lock")) || !fs.readFileSync(path.join(dir, "tracker.lock"), "utf8").startsWith(String(owner.p.pid)));
  await sleep(400);
  const lock2 = fs.existsSync(path.join(dir, "tracker.lock")) ? fs.readFileSync(path.join(dir, "tracker.lock"), "utf8") : "";
  const rest = apps.filter((a) => a !== owner);
  check("another app took over tracking", rest.some((a) => lock2.startsWith(String(a.p.pid))), lock2);

  // stale lock from a crashed process is taken over
  for (const a of rest) await a.stop();
  fs.writeFileSync(path.join(dir, "tracker.lock"), "999999 claude");
  const late = server("gemini"); await late.rpc("initialize", {}); await sleep(300);
  check("stale lock taken over", fs.readFileSync(path.join(dir, "tracker.lock"), "utf8").startsWith(String(late.p.pid)));

  const all = fs.readdirSync(path.join(dir, "events")).map((f) => fs.readFileSync(path.join(dir, "events", f), "utf8")).join("");
  check("only labels stored", !/"text"|"prompt"|"message"/.test(all));
  const del = await late.call("sovereign_settings", { delete_all_data: true });
  check("delete all", del.deleted && (await late.call("sovereign_usage", {})).requests === 0);
  await late.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
