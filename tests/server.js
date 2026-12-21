// One server: nudge rules (first week, daily limit, cooldown, snooze, pause, off) and bad input.
const { ROOT, check, tmp } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const dir = tmp(), STATE = path.join(dir, "state.json");
const edit = (fn) => { const s = JSON.parse(fs.readFileSync(STATE)); fn(s); fs.writeFileSync(STATE, JSON.stringify(s)); };
function start(cooldown) {
  const p = spawn(process.execPath, [path.join(ROOT, "servers", "sovereign-mcp.js")], { env: { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_COOLDOWN_MS: cooldown } });
  const lines = [], wait = []; let buf = "", id = 0;
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.length ? wait.shift()(m) : lines.push(m); } });
  const raw = (s) => new Promise((ok) => { wait.push(ok); p.stdin.write(s + "\n"); });
  const call = async (name, args = {}) => { const r = (await raw(JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }))).result; return r.isError ? { error: r.content[0].text } : r.structuredContent; };
  return { raw, call, stop: () => new Promise((ok) => { p.on("exit", ok); p.stdin.end(); }) };
}
const log = (s, category, task = "study") => s.call("sovereign_log", { category, task });
(async () => {
  let s = start("0");
  check("first week: no nudges", (await log(s, "substitution")).reason === "baseline_week");
  edit((c) => { c.installedAt -= 8 * 864e5; });
  check("only for chosen categories", (await log(s, "lookup")).reason === "not_a_goal_category");
  const n = (await log(s, "substitution")).nudge;
  check("nudge shown", !!n && n.message.includes("Claude"));
  check("snooze", (await s.call("sovereign_nudge_response", { nudge_id: n.id, response: "snoozed_category" })).snoozed.length === 1 && (await log(s, "substitution")).reason === "category_snoozed");
  check("second nudge, then the daily limit", (await log(s, "delegation")).reason === "shown" && (await log(s, "delegation")).reason === "daily_limit");
  const before = fs.statSync(STATE).mtimeMs; await s.call("sovereign_settings");
  check("reading settings changes nothing", fs.statSync(STATE).mtimeMs === before);
  await s.call("sovereign_settings", { paused: true });
  check("paused: nothing recorded", (await log(s, "lookup")).logged === false);
  await s.call("sovereign_settings", { paused: false, nudges_enabled: false });
  check("nudges off", (await log(s, "delegation")).reason === "nudges_off");
  const set = await s.call("sovereign_settings", { goals: ["SECRET"], max_nudges_per_day: 99, nudge_style: "loud" });
  check("bad settings ignored", set.goals.length === 0 && set.max_nudges_per_day === 2 && set.nudge_style === "gentle");
  check("bad calls refused", !!(await s.call("sovereign_log", { category: "SECRET" })).error && !!(await s.call("sovereign_nudge_response", { nudge_id: "constructor", response: "accepted" })).error && !!(await s.call("sovereign_nudge_response", { nudge_id: n.id, response: "SECRET" })).error);
  check("bad JSON, then carries on", (await s.raw("{oops")).error.code === -32700 && (await s.raw("null")).error.code === -32600 && (await s.raw('{"jsonrpc":"2.0","id":99,"method":"ping"}')).id === 99);
  const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
  check("nothing but labels stored", !files.some((f) => fs.readFileSync(f, "utf8").includes("SECRET")));
  await s.call("sovereign_settings", { delete_all_data: true });
  check("delete, then starts fresh", (await s.call("sovereign_usage")).requests === 0);
  await s.stop();
  s = start("7200000");
  edit((c) => { c.installedAt -= 8 * 864e5; });
  check("2 hours between nudges", (await log(s, "delegation")).reason === "shown" && (await log(s, "delegation")).reason === "cooldown");
  await s.stop();
  fs.rmSync(dir, { recursive: true, force: true });
})();
