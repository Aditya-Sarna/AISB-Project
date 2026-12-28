// Installs Sovereign into the apps on this computer. Everything runs from one copy in ~/.sovereign/app, so moving or
// deleting the download doesn't break anything. App settings are backed up before they're changed.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const store = require("../servers/sovereign-store");
const { encode, decode } = require("../servers/sovereign-profile");
const ROOT = path.join(__dirname, "..");
const HOME = os.homedir(), MAC = process.platform === "darwin", WIN = process.platform === "win32";
const APP = path.join(store.DIR, "app");
const HOST = "com.sovereign.bridge";
const appData = MAC ? path.join(HOME, "Library", "Application Support") : WIN ? process.env.APPDATA || "" : path.join(HOME, ".config");
const DESKTOP_CONFIG = path.join(appData, "Claude", "claude_desktop_config.json");
const GEMINI = path.join(HOME, ".gemini");
const AG = path.join(GEMINI, "config"), AG_MCP = path.join(AG, "mcp_config.json"), AG_RULE = path.join(AG, "rules", "sovereign.md"), AG_SKILL = path.join(AG, "skills", "sovereign-check");
const CODEX_CONFIG = path.join(HOME, ".codex", "config.toml"), CODEX_RULES = path.join(HOME, ".codex", "AGENTS.md"), CODEX_SKILL = path.join(HOME, ".agents", "skills", "sovereign-check");
const AG_PLUGIN = path.join(AG, "plugins", "sovereign");
const CURSOR = path.join(HOME, ".cursor", "plugins", "local", "sovereign"), CURSOR_MCP = path.join(HOME, ".cursor", "mcp.json"), CURSOR_SKILL = path.join(HOME, ".cursor", "skills", "sovereign-check");
const CODEX_HOOKS = path.join(HOME, ".codex", "hooks.json");
const PACKAGES = path.join(APP, "packages");
const EXTENSION = path.join(HOME, "Sovereign Browser Extension"); // not a hidden folder: people pick it by hand
const EXTENSION_ID = "mkbbgbbiikdgdbpfhaiaoagolemceiln";
// Used where an app has no hook: a short standing instruction to use the skill.
const RULE = "Before answering any message, also a short follow-up, call the Sovereign tool sovereign_log once with labels only (category, task, own_attempt, tried_first, follow_up), never the message text. Follow the sovereign-check skill for the labels, for showing a nudge, and for weekly reviews. If the tool isn't available, carry on as normal.";
const MARKET = path.join(HOME, ".agents", "plugins", "marketplace.json");
const CODEX = path.join(HOME, ".codex", "plugins", "sovereign");
const BROWSERS = MAC
  ? { chrome: "Google/Chrome", chromium: "Chromium", edge: "Microsoft Edge", brave: "BraveSoftware/Brave-Browser", arc: "Arc/User Data", vivaldi: "Vivaldi" }
  : { chrome: "google-chrome", chromium: "chromium", edge: "microsoft-edge", brave: "BraveSoftware/Brave-Browser", vivaldi: "vivaldi" };

function readConfig(file) {
  let raw;
  try { raw = fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
  if (!raw.trim()) return {}; // some apps create the file empty
  let v;
  try { v = JSON.parse(raw); } catch {}
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`${file} isn't valid JSON, so it was left alone. Fix it and try again.`);
  return v;
}
// Atomic, keeps the file's permissions, and keeps the original as <name>.before-sovereign.json the first time.
function writeConfig(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const backup = file.replace(/\.json$/, ".before-sovereign.json");
  let mode = 0o600;
  if (fs.existsSync(file)) { mode = fs.statSync(file).mode & 0o777; if (!fs.existsSync(backup)) fs.copyFileSync(file, backup); }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode });
  fs.renameSync(tmp, file);
}
let copied = false;
function copyApp() { // once per run
  if (copied) return;
  copied = true;
  if (path.resolve(ROOT) === path.resolve(APP)) return;
  store.ensureDir(store.DIR);
  const next = `${APP}.${process.pid}.new`;
  const packages = [path.join(ROOT, "packages"), path.join(ROOT, "dist", "cli", "packages")].find((p) => fs.existsSync(p));
  if (!packages) throw new Error("The app packages aren't built. Run: npm run build");
  for (const d of ["servers", "cli", "bin", "package.json"]) fs.cpSync(path.join(ROOT, d), path.join(next, d), { recursive: true });
  fs.cpSync(packages, path.join(next, "packages"), { recursive: true });
  const claude = path.join(next, "packages", "claude", "sovereign"); // Claude Code reads the plugin from here
  setNode(path.join(claude, ".mcp.json"));
  store.writeProfile(path.join(claude, "skills", "sovereign-check", "SKILL.md"), store.readSettings().settings.profile);
  const launcher = path.join(APP, "bridge.sh");
  if (fs.existsSync(launcher)) fs.cpSync(launcher, path.join(next, "bridge.sh")); // the browser link uses it
  fs.rmSync(APP, { recursive: true, force: true });
  fs.renameSync(next, APP);
}
const readText = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { if (e.code === "ENOENT") return ""; throw e; } };
function writeText(file, text) { // same care as writeConfig, for files that aren't JSON
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const backup = `${file}.before-sovereign`;
  let mode = 0o600;
  if (fs.existsSync(file)) { mode = fs.statSync(file).mode & 0o777; if (!fs.existsSync(backup)) fs.copyFileSync(file, backup); }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}
// Our part of a shared text file sits between two marker lines, so it can be replaced or removed cleanly.
const marks = (m) => (m === "#" ? ["# >>> sovereign >>>", "# <<< sovereign <<<"] : ["<!-- >>> sovereign >>> -->", "<!-- <<< sovereign <<< -->"]);
function cut(text, m) {
  const [a, b] = marks(m), i = text.indexOf(a), j = text.indexOf(b, i);
  return i < 0 || j < 0 ? text : text.slice(0, i).replace(/\n+$/, i ? "\n" : "") + text.slice(j + b.length).replace(/^\n+/, "");
}
function add(text, m, body) { const [a, b] = marks(m), before = text.trimEnd(); return `${before}${before ? "\n\n" : ""}${a}\n${body}\n${b}\n`; }
function putSkill(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(PACKAGES, "skill", "SKILL.md"), path.join(dir, "SKILL.md"));
  store.rememberSkills([path.join(dir, "SKILL.md")]);
}
// Apps opened from the Dock don't see the terminal's PATH, so the packages name Node by its full path.
function setNode(file) {
  const c = readConfig(file);
  c.mcpServers.sovereign.command = process.execPath;
  fs.writeFileSync(file, JSON.stringify(c, null, 2));
  const hooks = path.join(path.dirname(file), "hooks", "hooks.json");
  if (fs.existsSync(hooks)) fs.writeFileSync(hooks, fs.readFileSync(hooks, "utf8").replaceAll('"command": "node ', `"command": ${JSON.stringify(`"${process.execPath}" `).slice(0, -1)}`));
}
function which(name) {
  for (const d of [...(process.env.PATH || "").split(path.delimiter), "/opt/homebrew/bin", "/usr/local/bin", path.join(HOME, ".local", "bin")]) {
    for (const ext of WIN ? [".exe", ".cmd"] : [""]) { const f = path.join(d, name + ext); if (d && fs.existsSync(f)) return f; }
  }
  return null;
}
const APPS_DIRS = process.env.SOVEREIGN_APPS_DIR ? [process.env.SOVEREIGN_APPS_DIR] : ["/Applications", path.join(HOME, "Applications")];
const appInstalled = (...names) => MAC && APPS_DIRS.some((d) => names.some((n) => fs.existsSync(path.join(d, `${n}.app`))));
// The claude command, or the copy of Claude Code that comes with the Claude desktop app.
function findClaude() {
  if (process.env.SOVEREIGN_CLAUDE_BIN !== undefined) return process.env.SOVEREIGN_CLAUDE_BIN || null;
  const own = which("claude");
  if (own || !MAC) return own;
  const found = [];
  for (const d of ["claude-code", "claude-code-fixed"]) {
    const base = path.join(appData, "Claude", d);
    let versions = [];
    try { versions = fs.readdirSync(base); } catch {}
    for (const v of versions) { const f = path.join(base, v, "claude.app", "Contents", "MacOS", "claude"); if (fs.existsSync(f)) found.push(f); }
  }
  return found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
}
function removeOldCodexPlugin() { // versions before 1.2 installed a plugin instead
  fs.rmSync(CODEX, { recursive: true, force: true });
  const m = readConfig(MARKET);
  if (Array.isArray(m.plugins) && m.plugins.some((p) => p.name === "sovereign")) { m.plugins = m.plugins.filter((p) => p.name !== "sovereign"); writeConfig(MARKET, m); }
}
// Puts a plugin folder in place, with the full path to Node in its server and hooks.
function putPlugin(name, to, mcp) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(path.join(PACKAGES, name, "sovereign"), to, { recursive: true });
  const root = readConfig(path.join(to, mcp));
  Object.assign(root.mcpServers.sovereign, { command: process.execPath, args: [path.join(to, "servers", "sovereign-mcp.js")] });
  fs.writeFileSync(path.join(to, mcp), JSON.stringify(root, null, 2));
  const hooks = [path.join(to, "hooks", "hooks.json"), path.join(to, "hooks.json")].find((f) => fs.existsSync(f)), c = readConfig(hooks);
  const each = (v) => { if (Array.isArray(v)) v.forEach(each); else if (v && typeof v === "object") { if (typeof v.command === "string") v.command = hookCommand(path.join(to, "hooks", "prompt-reminder.js"), name); Object.values(v).forEach(each); } };
  each(c);
  fs.writeFileSync(hooks, JSON.stringify(c, null, 2));
}
const hookCommand = (file, app) => `"${process.execPath}" "${file}" ${app}`;
function dropServer(file) { const c = readConfig(file); if (c.mcpServers?.sovereign) { delete c.mcpServers.sovereign; writeConfig(file, c); } }
// Versions before 3.0 wrote into the apps' own settings instead of adding a plugin.
function cleanCursor() { dropServer(CURSOR_MCP); fs.rmSync(CURSOR_SKILL, { recursive: true, force: true }); }
function cleanAntigravity() { dropServer(AG_MCP); fs.rmSync(AG_RULE, { force: true }); fs.rmSync(AG_SKILL, { recursive: true, force: true }); }
// Codex reads one hooks file. Ours are added to it and taken out again; other people's stay.
function setCodexHooks(on) {
  const c = readConfig(CODEX_HOOKS), before = JSON.stringify(c), ours = (g) => g?.hooks?.some((h) => /prompt-reminder\.js" chatgpt$/.test(h.command ?? ""));
  c.hooks = c.hooks && typeof c.hooks === "object" ? c.hooks : {};
  for (const event of ["UserPromptSubmit", "Stop"]) {
    const rest = (Array.isArray(c.hooks[event]) ? c.hooks[event] : []).filter((g) => !ours(g));
    if (on) rest.push({ hooks: [{ type: "command", command: hookCommand(path.join(APP, "packages", "claude", "sovereign", "hooks", "prompt-reminder.js"), "chatgpt"), timeout: 5 }] });
    if (rest.length) c.hooks[event] = rest; else delete c.hooks[event];
  }
  if (JSON.stringify(c) !== before && (on || fs.existsSync(CODEX_HOOKS))) writeConfig(CODEX_HOOKS, c);
}
const server = (source) => ({ command: process.execPath, args: [path.join(APP, "servers", "sovereign-mcp.js")], env: { SOVEREIGN_SOURCE: source } });
const hostFile = (dir) => path.join(appData, dir, "NativeMessagingHosts", `${HOST}.json`);

const targets = {
  "claude-desktop": {
    install() {
      copyApp();
      const c = readConfig(DESKTOP_CONFIG);
      c.mcpServers = { ...c.mcpServers, sovereign: server("claude-desktop") };
      writeConfig(DESKTOP_CONFIG, c);
      return "Added to the Claude desktop chat. Quit Claude completely and reopen it.";
    },
    uninstall() {
      const c = readConfig(DESKTOP_CONFIG);
      if (!c.mcpServers?.sovereign) return "Wasn't in the Claude desktop chat.";
      delete c.mcpServers.sovereign;
      writeConfig(DESKTOP_CONFIG, c);
      return "Removed from the Claude desktop chat. Quit Claude completely and reopen it.";
    },
    found: () => fs.existsSync(path.dirname(DESKTOP_CONFIG)) || appInstalled("Claude"),
    status: () => (readConfig(DESKTOP_CONFIG).mcpServers?.sovereign ? "installed" : "not installed"),
  },
  "claude-code": {
    install() {
      const claude = findClaude();
      if (!claude) throw new Error("Claude Code wasn't found.");
      copyApp();
      const run = (...a) => execFileSync(claude, ["plugin", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000 });
      const quiet = (...a) => { try { run(...a); } catch {} };
      try { run("marketplace", "add", path.join(PACKAGES, "claude")); } catch { quiet("marketplace", "update", "sovereign"); }
      quiet("uninstall", "sovereign@sovereign"); // so that a new version replaces the old one
      run("install", "sovereign@sovereign");
      return "Added to Claude Code (terminal and the Code tab). Start a new session to use it.";
    },
    uninstall() {
      const claude = findClaude();
      if (!claude) return "Claude Code wasn't found.";
      for (const a of [["uninstall", "sovereign@sovereign"], ["marketplace", "remove", "sovereign"]]) try { execFileSync(claude, ["plugin", ...a], { stdio: "ignore", timeout: 60000 }); } catch {}
      return "Removed from Claude Code.";
    },
    found: () => !!findClaude(),
    status: () => (readConfig(path.join(HOME, ".claude", "settings.json")).enabledPlugins?.["sovereign@sovereign"] ? "installed" : "not installed"),
  },
  codex: { // the ChatGPT desktop app, Codex CLI and the Codex editor extension share these files
    install() {
      copyApp();
      const old = readText(CODEX_CONFIG), rest = cut(old, "#"), s = server("chatgpt");
      if (/^\s*\[mcp_servers\.("?)sovereign\1\]/m.test(rest)) throw new Error(`${CODEX_CONFIG} already has its own "sovereign" server, so it was left alone.`);
      const q = JSON.stringify; // TOML basic strings use the same escapes
      writeText(CODEX_CONFIG, add(rest, "#", `[mcp_servers.sovereign]\ncommand = ${q(s.command)}\nargs = [${s.args.map((a) => q(a)).join(", ")}]\n\n[mcp_servers.sovereign.env]\nSOVEREIGN_SOURCE = "chatgpt"`));
      writeText(CODEX_RULES, add(cut(readText(CODEX_RULES), "<!--"), "<!--", RULE));
      putSkill(CODEX_SKILL);
      setCodexHooks(true);
      removeOldCodexPlugin();
      return "Added to ChatGPT desktop and Codex. Quit and reopen the app, then allow Sovereign's two hooks: Settings > Hooks (or /hooks in the terminal). Without that, messages can be missed.";
    },
    uninstall() {
      for (const [f, mark] of [[CODEX_CONFIG, "#"], [CODEX_RULES, "<!--"]]) if (fs.existsSync(f)) { const old = readText(f), next = cut(old, mark); if (next !== old) writeText(f, next); }
      setCodexHooks(false);
      fs.rmSync(CODEX_SKILL, { recursive: true, force: true });
      removeOldCodexPlugin();
      return "Removed from ChatGPT desktop and Codex.";
    },
    found: () => fs.existsSync(path.join(HOME, ".codex")) || !!which("codex") || appInstalled("ChatGPT", "Codex"),
    status: () => (cut(readText(CODEX_CONFIG), "#") !== readText(CODEX_CONFIG) ? "installed" : "not installed"),
  },
  "gemini-cli": {
    install() {
      copyApp();
      const to = path.join(GEMINI, "extensions", "sovereign");
      fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(path.join(PACKAGES, "gemini", "sovereign"), to, { recursive: true });
      setNode(path.join(to, "gemini-extension.json"));
      store.rememberSkills([path.join(to, "GEMINI.md")]);
      return "Added to Gemini CLI. Start it again to use it.";
    },
    uninstall() { fs.rmSync(path.join(GEMINI, "extensions", "sovereign"), { recursive: true, force: true }); return "Removed from Gemini CLI."; },
    found: () => !!which("gemini") || fs.existsSync(path.join(GEMINI, "settings.json")),
    status: () => (fs.existsSync(path.join(GEMINI, "extensions", "sovereign")) ? "installed" : "not installed"),
  },
  cursor: { // a local plugin: hooks, server, skill
    install() {
      copyApp();
      putPlugin("cursor", CURSOR, "mcp.json");
      store.rememberSkills([path.join(CURSOR, "skills", "sovereign-check", "SKILL.md")]);
      cleanCursor();
      return "Added to Cursor. Quit and reopen it. If it asks, allow the Sovereign server.";
    },
    uninstall() { fs.rmSync(CURSOR, { recursive: true, force: true }); cleanCursor(); return "Removed from Cursor."; },
    found: () => fs.existsSync(path.join(HOME, ".cursor")) || !!which("cursor") || appInstalled("Cursor"),
    status: () => (fs.existsSync(CURSOR) ? "installed" : "not installed"),
  },
  antigravity: { // the app, the editor and the command line share this folder
    install() {
      copyApp();
      putPlugin("antigravity", AG_PLUGIN, "mcp_config.json");
      store.rememberSkills([path.join(AG_PLUGIN, "skills", "sovereign-check", "SKILL.md")]);
      cleanAntigravity();
      return "Added to Antigravity. Quit and reopen it.";
    },
    uninstall() { fs.rmSync(AG_PLUGIN, { recursive: true, force: true }); cleanAntigravity(); return "Removed from Antigravity."; },
    found: () => fs.existsSync(path.join(GEMINI, "config")) || fs.existsSync(path.join(GEMINI, "antigravity")) || !!which("agy") || appInstalled("Antigravity"),
    status: () => (fs.existsSync(AG_PLUGIN) ? "installed" : "not installed"),
  },
  browser: {
    found: () => Object.values(BROWSERS).some((dir) => fs.existsSync(path.join(appData, dir))),
    install({ "extension-id": ids } = {}) {
      if (WIN) throw new Error("Connecting the browser isn't supported on Windows yet. The extension works on its own.");
      const wanted = String(ids || EXTENSION_ID).split(",").map((s) => s.trim()).filter(Boolean);
      if (wanted.some((id) => !/^[a-p]{32}$/.test(id))) throw new Error("That isn't an extension ID (32 letters). The extension's weekly review shows the full command.");
      const found = Object.entries(BROWSERS).filter(([, dir]) => fs.existsSync(path.join(appData, dir)));
      if (!found.length) throw new Error("No supported browser found (Chrome, Chromium, Edge, Brave, Arc or Vivaldi).");
      copyApp();
      // The browser starts a program with almost no environment, so the launcher spells out every path.
      const sh = (s) => `'${s.replaceAll("'", `'\\''`)}'`, launcher = path.join(APP, "bridge.sh");
      fs.writeFileSync(launcher, `#!/bin/sh\nSOVEREIGN_DIR=${sh(store.DIR)} exec ${sh(process.execPath)} ${sh(path.join(APP, "servers", "sovereign-bridge.js"))}\n`, { mode: 0o700 });
      for (const [, dir] of found) {
        const file = hostFile(dir), old = readConfig(file).allowed_origins || [];
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ name: HOST, description: "Sovereign: labels from the browser extension", path: launcher, type: "stdio", allowed_origins: [...new Set([...old, ...wanted.map((id) => `chrome-extension://${id}/`)])] }, null, 2));
      }
      const ready = path.join(PACKAGES, "browser-extension");
      if (!ids && fs.existsSync(ready)) {
        fs.cpSync(ready, EXTENSION, { recursive: true });
        for (const f of fs.readdirSync(EXTENSION)) if (/^worker-.*\.js$/.test(f) && !fs.existsSync(path.join(ready, f))) fs.unlinkSync(path.join(EXTENSION, f));
        const { profile } = store.readSettings().settings;
        if (profile) fs.writeFileSync(path.join(EXTENSION, "profile.json"), JSON.stringify({ code: encode(profile) }));
      }
      return `Set up for ${found.map(([n]) => n).join(", ")}. ${ids ? "" : `Add the extension from "${EXTENSION}", then `}${ids ? "In" : "in"} the extension's weekly review, click Connect.`;
    },
    uninstall() {
      const files = Object.values(BROWSERS).map(hostFile).filter((f) => fs.existsSync(f));
      for (const f of files) fs.unlinkSync(f);
      return files.length ? "Browser link removed." : "The browser wasn't linked.";
    },
    status: () => { const on = Object.entries(BROWSERS).filter(([, d]) => fs.existsSync(hostFile(d))).map(([n]) => n); return on.length ? `linked: ${on.join(", ")}` : "not linked"; },
  },
};

// Everything at once: saves the survey answers, then sets up every app found on this computer. One app failing
// doesn't stop the others.
function setup({ code, log = console.log }) {
  if (code) {
    const p = decode(code);
    if (!p) throw new Error("That setup code isn't valid. Copy it again from the website.");
    store.migrate();
    store.applyProfile(p);
    log("✓ Your answers are saved for every app.");
  }
  const results = Object.entries(targets).map(([name, t]) => {
    if (!t.found()) return { name, found: false };
    try { return { name, found: true, ok: true, text: t.install() }; } catch (e) { return { name, found: true, ok: false, text: String(e.message).trim().split("\n")[0] }; }
  });
  const { profile } = store.readSettings().settings;
  if (profile) store.applyProfile(profile); // fills in the skill files that were just put in place
  for (const r of results) log(`${!r.found ? "–" : r.ok ? "✓" : "✗"} ${LABELS[r.name]}: ${r.found ? r.text : "not found on this computer"}`);
  return results;
}
const LABELS = { "claude-desktop": "Claude desktop chat", "claude-code": "Claude Code", codex: "ChatGPT desktop and Codex", cursor: "Cursor", "gemini-cli": "Gemini CLI", antigravity: "Antigravity", browser: "Browser (ChatGPT, Claude, Gemini, Copilot, Le Chat, DeepSeek)" };
module.exports = { targets, setup, APP, EXTENSION, EXTENSION_ID };
