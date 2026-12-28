// Saving exact prompts: 31 days, apart from everything else.
const { ROOT, check, tmp } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawnSync, spawn } = require("child_process");
const dir = (process.env.SOVEREIGN_DIR = tmp()), P = path.join(dir, "prompts");
const store = require("../servers/sovereign-store"), prompts = require("../servers/sovereign-prompts"), segments = require("../servers/sovereign-segments");
const env = { ...process.env, SOVEREIGN_FRONT_APP_CMD: "true" };
const hook = (prompt, x, app = "claude") => spawnSync(process.execPath, [path.join(ROOT, "hooks", "prompt-reminder.js"), app], { input: JSON.stringify({ session_id: "s", hook_event_name: "UserPromptSubmit", prompt, ...x }), env, encoding: "utf8" });
const cli = (...a) => spawnSync(process.execPath, [path.join(ROOT, "bin", "sovereign.js"), ...a], { env, encoding: "utf8" });
const set = (k, v) => store.updateSettings((s) => { s.settings[k] = v; });
const tool = (args) => JSON.parse(spawnSync(process.execPath, [path.join(ROOT, "servers", "sovereign-mcp.js")], { input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "sovereign_settings", arguments: args } }) + "\n", env, encoding: "utf8" }).stdout.trim().split("\n")[0]).result.structuredContent;
(async () => {
  const pilot = spawnSync(process.execPath, ["-e", `const s = require("./servers/sovereign-store"); s.updateSettings((c) => { c.settings.promptText = false; }); console.log(JSON.stringify([s.EDITION.recordAll, s.readSettings().settings.promptText]))`], { cwd: ROOT, env: { ...process.env, SOVEREIGN_EDITION: "", SOVEREIGN_DIR: tmp() }, encoding: "utf8" }).stdout.trim();
  check("the pilot version always saves prompts; the public one doesn't", pilot === "[true,true]" && store.readSettings().settings.promptText === false && /recordAll: false/.test(fs.readFileSync(path.join(ROOT, "scripts", "build.js"), "utf8")), pilot);
  set("researchMetrics", true); set("promptText", false); hook("SECRET before");
  check("off: nothing saved", store.readSettings().settings.promptText === false && !fs.existsSync(P) && tool({}).save_prompts === "off");
  check("the setting turns it on and says for how long", /^on.*31 days/.test(tool({ save_prompts: true }).save_prompts));
  const exact = '  SECRET "one",\n=two  ünï 日本\n<pasted_content id="a">\nx\n</pasted_content id="a">\n';
  const said = hook(exact); hook("<task-notification>\n<task-id>x</task-id>"); hook("ok", { hook_event_name: "Stop", last_assistant_message: "REPLY" }); hook("   "); hook("hi", {}, "gemini");
  const all = prompts.readAll();
  check("exactly as sent, without notices or replies", all.length === 2 && all[0].prompt === exact && all[1].source === "gemini" && !/REPLY/.test(JSON.stringify(all)), JSON.stringify(all));
  const row = segments.finished().claude.at(-1);
  check("numbered like its metrics row", all[0].segment_id === row.segment_id && all[0].session_id === row.session_id && row.segment_id === 2, JSON.stringify([all[0], row.segment_id]));
  check("the reminder doesn't repeat it", !said.stdout.includes("SECRET") && said.stdout.includes("sovereign_log"));
  if (process.platform !== "win32") check("private to this account", (fs.statSync(path.join(P, "claude.jsonl")).mode & 0o077) === 0 && (fs.statSync(P).mode & 0o077) === 0);
  const page = (cli("open"), fs.readFileSync(path.join(dir, "report.html"), "utf8"));
  check("not in any other output", ![cli("metrics").stdout, cli("export").stdout, cli("report", "--json").stdout, JSON.stringify(require("../servers/sovereign-metrics").report(7)), page].some((t) => t.includes("SECRET")) && !page.includes("never stored"));
  const csv = cli("prompts").stdout, json = JSON.parse(cli("prompts", "--format", "json").stdout);
  check("own export", csv.startsWith("time,source,session_id,segment_id,prompt\n") && csv.includes('SECRET ""one""') && json.prompts[0].prompt === exact);
  set("paused", true); hook("SECRET paused"); set("paused", false); set("promptText", false); hook("SECRET off"); check("not while paused or off, and what's saved stays", prompts.readAll().length === 2);
  set("promptText", true); set("researchMetrics", false); hook("SECRET alone"); check("works without the metrics", prompts.readAll().at(-1).prompt === "SECRET alone" && !("segment_id" in prompts.readAll().at(-1)) || prompts.readAll().some((r) => r.prompt === "SECRET alone" && !("segment_id" in r)));

  const D = 86400000, now = Date.now(), file = path.join(P, "claude.jsonl"), line = (age, p) => JSON.stringify({ ts: now - age, prompt: p }) + "\n", text = () => fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, line(31 * D + 60000, "OLD") + "damaged\n" + line(31 * D - 600000, "KEEP")); fs.writeFileSync(path.join(P, "gemini.jsonl"), line(32 * D, "OLD"));
  check("an old prompt is never exported", !cli("prompts").stdout.includes("OLD"));
  prompts.prune(); check("deleted at 31 days, not before", !text().includes("OLD") && !text().includes("damaged") && text().includes("KEEP") && !fs.existsSync(path.join(P, "gemini.jsonl")) && fs.readdirSync(P).length === 1);
  fs.appendFileSync(file, line(32 * D, "OLD")); set("promptText", false); tool({}); check("also when the server starts, with saving off", !text().includes("OLD"));
  const server = spawn(process.execPath, [path.join(ROOT, "servers", "sovereign-mcp.js")], { env: { ...env, SOVEREIGN_POLL_MS: "80", SOVEREIGN_PRUNE_MS: "100", SOVEREIGN_COPY_WATCH_CMD: "cat" } });
  await new Promise((r) => setTimeout(r, 600)); fs.appendFileSync(file, line(32 * D, "OLD"));
  for (let i = 0; i < 40 && text().includes("OLD"); i++) await new Promise((r) => setTimeout(r, 50));
  check("and while an app stays open", !text().includes("OLD")); server.stdin.end();

  set("promptText", true); await Promise.all(Array.from({ length: 12 }, (_, i) => new Promise((done) => { const p = spawn(process.execPath, [path.join(ROOT, "hooks", "prompt-reminder.js"), "claude"], { env }); p.stdin.end(JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: `chat ${i}` })); p.on("close", done); })));
  check("12 chats at once lose nothing", prompts.readAll().filter((r) => /^chat \d+$/.test(r.prompt)).length === 12);
  check("erasing needs --yes", cli("prompts", "delete").status !== 0 && fs.existsSync(P) && cli("prompts", "delete", "--yes").status === 0 && !fs.existsSync(P));
  hook("SECRET again"); store.deleteAll(); check("deleting all data deletes prompts", !fs.existsSync(P));
  fs.rmSync(dir, { recursive: true, force: true });
})();
