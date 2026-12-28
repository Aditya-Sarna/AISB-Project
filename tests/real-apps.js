// The plugin in the real Claude Code and the real Codex, as installed on this computer, with a stand-in for the AI itself.
// Everything happens in a made-up home folder: no account is used, nothing leaves the computer, the real settings stay as they are.
// Skipped for a program that isn't there. CLAUDE_BIN and CODEX_BIN name another copy.
process.env.PILOT = "1";
const { ROOT, check, tmp } = require("./helpers"), { study } = require("./study");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), { spawn, spawnSync } = require("child_process");
const first = (...list) => list.find((f) => f && fs.existsSync(f));
const newest = (dir, rest) => { try { return fs.readdirSync(dir).map((n) => path.join(dir, n, rest)).filter((f) => fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]; } catch { return null; } };
const support = path.join(os.homedir(), "Library", "Application Support", "Claude");
const CLAUDE = first(process.env.CLAUDE_BIN, newest(path.join(support, "claude-code"), "claude.app/Contents/MacOS/claude"), newest(path.join(support, "claude-code-fixed"), "claude.app/Contents/MacOS/claude"));
const CODEX = first(process.env.CODEX_BIN, "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex");
const seen = [];
// What the stand-in does: label a message when reminded, unless the message says FORGET; then only when asked again.
function decide(text) {
  const again = text.lastIndexOf("Sovereign: a label is missing."), refs = [...text.matchAll(/ref \\*"([0-9a-f]{8})/g)].map((m) => m[1]);
  if (again >= 0 && again > text.lastIndexOf("LOGGED-LATE")) return { ref: /([0-9a-f]{8})/.exec(text.slice(again).split("late: true")[1] ?? "")?.[1], late: true };
  return refs.length && !/FORGET/.test(text) ? { ref: refs.at(-1) } : null;
}
const sse = (res, events) => { res.writeHead(200, { "content-type": "text/event-stream" }); for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); res.end(); };
const model = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => {
    let j = {}; try { j = JSON.parse(b); } catch {}
    seen.push({ url: req.url, j, b });
    if (/\/messages(\?|$)/.test(req.url)) {
      const last = j.messages?.at(-1), text = JSON.stringify(j.messages ?? []), done = JSON.stringify(last ?? "").includes("tool_result");
      const tool = j.tools?.find((t) => /sovereign_log$/.test(t.name))?.name, d = !done && tool && decide(text);
      const block = d ? { type: "tool_use", id: "toolu_" + seen.length, name: tool, input: {} } : { type: "text", text: "" };
      const delta = d ? { type: "input_json_delta", partial_json: JSON.stringify({ category: "decide_plan", task: "work", ...d }) } : { type: "text_delta", text: "REPLY" };
      return sse(res, [{ type: "message_start", message: { id: "msg_" + seen.length, type: "message", role: "assistant", model: j.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }, { type: "content_block_start", index: 0, content_block: block }, { type: "content_block_delta", index: 0, delta }, { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: d ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }, { type: "message_stop" }]);
    }
    if (/\/responses$/.test(req.url)) {
      const id = "resp_" + seen.length, text = JSON.stringify(j.input ?? []), done = /_output$/.test(j.input?.at(-1)?.type ?? "");
      let tool = null; for (const t of j.tools ?? []) { if (/sovereign_log$/.test(t.name ?? "")) tool = { name: t.name }; for (const u of t.tools ?? []) if (/sovereign_log$/.test(u.name ?? "")) tool = { name: u.name, namespace: t.name }; }
      const d = !done && tool && decide(text);
      const item = d ? { type: "function_call", id: "fc_" + seen.length, call_id: "call_" + seen.length, ...tool, arguments: JSON.stringify({ category: "decide_plan", task: "work", ...d }) } : { type: "message", id: "m_" + seen.length, role: "assistant", content: [{ type: "output_text", text: "REPLY", annotations: [] }] };
      return sse(res, [{ type: "response.created", response: { id } }, { type: "response.output_item.done", output_index: 0, item }, { type: "response.completed", response: { id, usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } }]);
    }
    res.writeHead(/count_tokens|models/.test(req.url) ? 200 : 404, { "content-type": "application/json" }); res.end(JSON.stringify({ input_tokens: 1, data: [], models: [] }));
  });
});
const go = (bin, args, env, cwd) => new Promise((ok) => { const p = spawn(bin, args, { env, cwd, stdio: ["ignore", "pipe", "pipe"] }); let o = ""; p.stdout.on("data", (d) => { o += d; }); p.stderr.on("data", (d) => { o += d; }); const t = setTimeout(() => p.kill("SIGKILL"), 60000); p.on("close", (code) => { clearTimeout(t); ok({ code, o }); }); });
(async () => {
  if (!fs.existsSync(path.join(ROOT, "dist", "cli"))) spawnSync(process.execPath, [path.join(ROOT, "scripts", "build.js"), "--no-zip"]);
  await new Promise((r) => model.listen(0, "127.0.0.1", r));
  const ai = `http://127.0.0.1:${model.address().port}`, s = await study(); await s.login();
  const run = async (name, setup, ask) => {
    const home = tmp(), work = path.join(home, "work"), dir = path.join(home, ".sovereign"); fs.mkdirSync(work);
    const env = { HOME: home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, TMPDIR: os.tmpdir(), LANG: "en_US.UTF-8", TERM: "dumb", SOVEREIGN_DIR: dir, SOVEREIGN_PILOT_SERVER: s.url, SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_COPY_WATCH_CMD: "true", SOVEREIGN_APPS_DIR: path.join(home, "none") };
    const code = await s.signup(name, `${name}@x.org`), cli = (...a) => spawnSync(process.execPath, [path.join(ROOT, "dist", "cli", "bin", "sovereign.js"), ...a], { env, encoding: "utf8" });
    // Not spawnSync: the study server's output has to be read meanwhile.
    await go(process.execPath, [path.join(ROOT, "dist", "cli", "bin", "sovereign.js"), "pilot", "join", code], env, home);
    setup(home, cli);
    const from = seen.length, a = await ask(`${name} plan my week`, env, work), b = await ask(`${name} FORGET this one`, env, work);
    await go(process.execPath, [path.join(ROOT, "dist", "cli", "bin", "sovereign.js"), "pilot", "sync"], env, home);
    const p = `P${String(name === "claude" ? 1 : CLAUDE ? 2 : 1).padStart(3, "0")}`, csv = (await s.page(`/admin/export/messages.csv?p=${p}`)).text, lines = csv.trim().split("\n").slice(1);
    const why = `${JSON.stringify(csv)}\n${a.o.slice(-1500)}\n${b.o.slice(-800)}`;
    if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, `${name}.json`), JSON.stringify(seen.slice(from).map((x) => ({ url: x.url, tools: x.j.tools, input: x.j.input ?? x.j.messages })), null, 1));
    check(`${name}: answers as usual`, a.code === 0 && a.o.includes("REPLY") && b.code === 0, why);
    check(`${name}: the reminder reaches the AI, and Sovereign's tool is there without searching`, seen.slice(from).some((x) => /Sovereign: log this message/.test(x.b) && /sovereign_log/.test(JSON.stringify(x.j.tools ?? []))), why);
    check(`${name}: labelled message arrives in the study with its exact prompt`, lines.some((l) => l.includes(`${name} plan my week`) && /,45,/.test(l)), why);
    check(`${name}: a forgotten label is asked for and arrives`, lines.some((l) => l.includes("FORGET this one") && /,45,/.test(l)), why);
    check(`${name}: two messages, not more`, lines.length === 2, why);
    fs.rmSync(home, { recursive: true, force: true });
  };
  if (CLAUDE) await run("claude", () => {}, (text, env, cwd) => go(CLAUDE, ["-p", text, "--plugin-dir", path.join(ROOT, "dist", "claude", "sovereign"), "--allowedTools", "mcp__plugin_sovereign_sovereign__sovereign_log"], { ...env, ANTHROPIC_BASE_URL: ai, ANTHROPIC_API_KEY: "stand-in", CLAUDE_CONFIG_DIR: path.join(env.HOME, ".claude"), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" }, cwd));
  else console.log("SKIP Claude Code isn't here");
  if (CODEX) await run("codex", (home, cli) => {
    fs.mkdirSync(path.join(home, ".codex")); fs.writeFileSync(path.join(home, ".codex", "config.toml"), `model = "gpt-5"\nmodel_provider = "standin"\n\n[model_providers.standin]\nname = "standin"\nbase_url = "${ai}/v1"\nwire_api = "responses"\n`);
    const r = cli("install", "codex"); if (r.status) console.log(r.stdout + r.stderr);
  }, (text, env, cwd) => go(CODEX, ["exec", "--skip-git-repo-check", "--dangerously-bypass-hook-trust", "-s", "read-only", text], { ...env, CODEX_HOME: path.join(env.HOME, ".codex") }, cwd)); // a person allows the hooks once in the app; nobody can here
  else console.log("SKIP Codex isn't here");
  model.close(); model.closeAllConnections(); await s.stop(); fs.rmSync(s.dir, { recursive: true, force: true }); process.exit();
})().catch((e) => { check("ran to the end", false, e.stack); process.exit(1); });
