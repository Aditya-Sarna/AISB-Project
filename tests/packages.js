// Builds every package and starts the server from each one.
const { ROOT, check, tmp, cli } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const { version } = require("../package.json"), D = path.join(ROOT, "dist");
const b = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build.js"), "--no-zip"], { encoding: "utf8" });
check("build", b.status === 0, b.stderr);
const json = (...p) => JSON.parse(fs.readFileSync(path.join(D, ...p), "utf8"));
for (const [app, manifest] of [["claude", ".claude-plugin/plugin.json"], ["chatgpt", ".codex-plugin/plugin.json"], ["gemini", "gemini-extension.json"]]) {
  const root = path.join(D, app, "sovereign"), dir = tmp();
  check(`${app}: version`, json(app, "sovereign", manifest).version === version);
  const input = [{ id: 1, method: "initialize", params: {} }, { id: 2, method: "tools/call", params: { name: "sovereign_log", arguments: { category: "learning", task: "study" } } }].map((m) => JSON.stringify({ jsonrpc: "2.0", ...m })).join("\n") + "\n";
  const r = spawnSync(process.execPath, [path.join(root, "servers", "sovereign-mcp.js")], { input, cwd: root, env: { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_SOURCE: app }, encoding: "utf8" });
  const [i, l] = r.stdout.trim().split("\n").map((x) => JSON.parse(x).result);
  check(`${app}: starts and logs`, i.serverInfo.version === version && l.structuredContent.logged && fs.readdirSync(path.join(dir, "events"))[0].startsWith(app + "."), r.stderr);
  check(`${app}: hook file present`, fs.existsSync(path.join(root, "hooks", "prompt-reminder.js")) && fs.existsSync(path.join(root, "hooks", "hooks.json")));
  fs.rmSync(dir, { recursive: true, force: true });
}
const web = json("web", "bundle.json");
check("website bundle holds the installer and every package", ["app/bin/sovereign.js", "app/packages/claude/.claude-plugin/marketplace.json", "app/packages/gemini/sovereign/gemini-extension.json", "app/packages/skill/SKILL.md", "app/packages/browser-extension/manifest.json", "Install Sovereign.bat"].every((p) => web.files.some((f) => f.path === `Sovereign/${p}`)) && web.files.find((f) => f.path.endsWith(".command")).exec);
const m = json("extension", "manifest.json");
const files = [m.background.service_worker, m.options_page, m.action.default_popup, ...m.content_scripts[0].js, ...Object.values(m.icons)];
check("extension: files in the manifest exist", files.every((f) => fs.existsSync(path.join(D, "extension", f))) && !fs.existsSync(path.join(D, "extension", "package.json")));
if (process.platform !== "win32") {
  const home = tmp(), env = { HOME: home, SOVEREIGN_DIR: path.join(home, ".sovereign") };
  const r = spawnSync(process.execPath, [path.join(D, "cli", "bin", "sovereign.js"), "install", "chatgpt"], { env: { ...process.env, ...env }, encoding: "utf8" });
  const read = (...p) => fs.readFileSync(path.join(home, ...p), "utf8");
  check("cli package installs for ChatGPT and Codex", r.status === 0 && read(".codex", "config.toml").includes("[mcp_servers.sovereign]") && read(".agents", "skills", "sovereign-check", "SKILL.md").includes("sovereign-profile:start"), r.stderr);
  const own = '[mcp_servers.sovereign]\ncommand = "mine"\n';
  fs.writeFileSync(path.join(home, ".codex", "config.toml"), own);
  const again = spawnSync(process.execPath, [path.join(D, "cli", "bin", "sovereign.js"), "install", "codex"], { env: { ...process.env, ...env }, encoding: "utf8" });
  check("someone's own server entry is left alone", again.status === 1 && read(".codex", "config.toml") === own);
  fs.rmSync(home, { recursive: true, force: true });
}
