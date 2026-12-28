// Setup flow across apps: setup_needed, postpone, validation, shared answers, task exclusions, nudge styles.
const { spawn } = require("child_process");
process.env.SOVEREIGN_EDITION = '{"server":"","recordAll":false,"nudges":true}'; // the public version
const fs = require("fs"), path = require("path"), os = require("os");
const SERVER = path.join(__dirname, "..", "servers", "sovereign-mcp.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sovsetup-"));
const STATE = path.join(dir, "state.json");
let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); if (!ok) fails++; };
const editState = (fn) => { const s = JSON.parse(fs.readFileSync(STATE)); fn(s); fs.writeFileSync(STATE, JSON.stringify(s)); };

function server(source) {
  const p = spawn("node", [SERVER], { env: { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_SOURCE: source, SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_COOLDOWN_MS: "0" } });
  let buf = "", id = 0; const waiters = {};
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters[m.id]?.(m); } });
  const rpc = (method, params) => new Promise((r) => { const i = ++id; waiters[i] = r; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n"); });
  const call = async (name, args) => { const r = (await rpc("tools/call", { name, arguments: args })).result; return r.isError ? { ERROR: r.content[0].text } : r.structuredContent; };
  return { rpc, call, stop: () => p.stdin.end() };
}

(async () => {
  const claude = server("claude"), gpt = server("chatgpt"), gem = server("gemini");
  await Promise.all([claude, gpt, gem].map((a) => a.rpc("initialize", {})));
  const tools = (await gpt.rpc("tools/list", {})).result.tools.map((t) => t.name);
  check("setup tool listed", tools.includes("sovereign_setup"), tools.join(","));

  let r = await claude.call("sovereign_log", { category: "find_learn", task: "research" });
  check("fresh install asks for setup", r.setup_needed === true);
  check("postpone", (await claude.call("sovereign_setup", { postpone: true })).postponed === true);
  r = await gem.call("sovereign_log", { category: "find_learn", task: "research" });
  check("postponed: other apps don't ask either", !r.setup_needed);
  editState((s) => { s.settings.setupPostponedUntil = Date.now() - 1; });
  check("asked again after the day passes", (await gem.call("sovereign_log", { category: "find_learn", task: "research" })).setup_needed === true);

  check("rejects unknown style", !!(await gpt.call("sovereign_setup", { nudge_style: "loud", max_nudges_per_day: 2 })).ERROR);
  check("rejects free-text task", !!(await gpt.call("sovereign_setup", { excluded_tasks: ["my thesis on X"], nudge_style: "gentle", max_nudges_per_day: 2 })).ERROR);
  check("rejects 5 a day", !!(await gpt.call("sovereign_setup", { nudge_style: "gentle", max_nudges_per_day: 5 })).ERROR);

  const saved = await gpt.call("sovereign_setup", { excluded_tasks: ["coding", "admin"], nudge_style: "reflect", max_nudges_per_day: 3 });
  check("setup saved in ChatGPT", saved.saved && saved.nudges === "reflect, at most 3 a day", JSON.stringify(saved));
  r = await claude.call("sovereign_log", { category: "find_learn", task: "research" });
  check("Claude sees setup done", !r.setup_needed);

  editState((s) => { s.installedAt -= 8 * 864e5; }); // past the baseline week
  r = await claude.call("sovereign_log", { category: "write_create", task: "coding" });
  check("excluded task: not counted, no nudge", r.counted === false && r.nudge === null && r.reason === "excluded_task", JSON.stringify(r));
  r = await gem.call("sovereign_log", { category: "write_create", task: "study" });
  check("counted task gets the chosen style", r.counted && r.nudge?.style === "reflect" && r.nudge.show === "after_answer", r.nudge?.message);

  let u = await gpt.call("sovereign_usage", { period: "today" });
  check("usage leaves excluded tasks out", u.requests === 5 && u.not_counted.requests === 1, `counted ${u.requests}, not counted ${u.not_counted.requests}`);
  check("usage shows tasks", u.by_task["Coding and technical work"] === 1 && u.by_task["Studying and schoolwork"] === 1, JSON.stringify(u.by_task));

  await claude.call("sovereign_settings", { excluded_tasks: [] }); // changing your mind re-scores history
  u = await gpt.call("sovereign_usage", { period: "today" });
  check("un-excluding re-scores past requests", u.requests === 6 && u.not_counted.requests === 0);

  await gem.call("sovereign_setup", { excluded_tasks: [], nudge_style: "off" });
  r = await gem.call("sovereign_log", { category: "decide_plan", task: "personal" });
  check("style off: no nudges", r.nudge === null && r.reason === "nudges_off");
  r = await claude.call("sovereign_log", { category: "find_learn" });
  check("missing task is stored as other", r.task === "Other");

  const all = fs.readdirSync(path.join(dir, "events")).map((f) => fs.readFileSync(path.join(dir, "events", f), "utf8")).join("") + fs.readFileSync(STATE, "utf8");
  check("only labels stored", !/thesis|"text"|"prompt"/.test(all));
  [claude, gpt, gem].forEach((a) => a.stop());
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
