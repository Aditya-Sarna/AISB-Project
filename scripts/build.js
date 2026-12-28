#!/usr/bin/env node
// Builds every package into dist/ from the shared sources, then zips them with checksums.
//   dist/claude/sovereign    Claude plugin            dist/chatgpt/sovereign  ChatGPT desktop plugin
//   dist/gemini/sovereign    Gemini CLI extension     dist/extension          browser extension
//   dist/cli                 command line and installers (with the ChatGPT plugin it installs)
//   dist/release/*.zip, SHA256SUMS
// Usage: node scripts/build.js [--no-zip]
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, ".."), DIST = path.join(ROOT, "dist");
const { version } = require("../package.json");
for (const f of ["version.js", "bundle-worker.js"]) execFileSync(process.execPath, [path.join(__dirname, f), "--check"], { stdio: ["ignore", "ignore", "inherit"] });

const from = (...p) => path.join(ROOT, ...p);
const skip = new Set([".DS_Store"]);
const copy = (a, b, omit = []) => fs.cpSync(a, b, { recursive: true, filter: (p) => !skip.has(path.basename(p)) && !omit.includes(path.relative(a, p)) });
function write(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
const versioned = (a, b) => write(b, fs.readFileSync(a, "utf8").replace(/"VERSION"/g, JSON.stringify(version)));
const docs = (out) => { for (const f of ["README.md", "PRIVACY.md"]) copy(from(f), path.join(out, f)); };
const fonts = (out) => { for (const f of ["sovereign-pixel.woff", "plex-mono-400.woff2", "plex-mono-600.woff2", "IBM-Plex-Mono-LICENSE.txt"]) copy(from("extension", "fonts", f), path.join(out, "servers", "fonts", f)); }; // for the PDF
function runtime(out) { // what every plugin needs; the bridge is only started by browsers
  copy(from("servers"), path.join(out, "servers"), ["sovereign-bridge.js"]);
  write(path.join(out, "servers", "pilot.json"), JSON.stringify(pilot));
  fonts(out);
  docs(out);
}

fs.rmSync(DIST, { recursive: true, force: true });

// The pilot's server goes into every package: PILOT_SERVER=https://… npm run build
const server = process.env.PILOT_SERVER ? new URL(process.env.PILOT_SERVER).origin : "";
if (server && !server.startsWith("https://") && !process.env.PILOT_TEST) throw new Error("PILOT_SERVER must use https");
const pilot = { ...JSON.parse(fs.readFileSync(from("servers", "pilot.json"), "utf8")), server };

const claude = path.join(DIST, "claude", "sovereign");
runtime(claude);
for (const p of [".claude-plugin", ".mcp.json", "hooks", "skills"]) copy(from(p), path.join(claude, p));

// For Claude's plugin directory (submitted from the public repo). Its rules: say everything the plugin does, and no
// plugin that rewrites its own files. So the survey answers reach Claude through the server, not the skill file.
const listed = path.join(DIST, "directory", "sovereign");
copy(claude, listed);
for (const p of ["skills/give-pdf", "skills/give-labels", "servers/fonts", "servers/sovereign-pdf.js"]) fs.rmSync(path.join(listed, p), { recursive: true }); // the PDF is the pilot's
write(path.join(listed, "servers", "pilot.json"), JSON.stringify({ server: "", recordAll: false, nudges: true })); // the public version records labels only, unless its user turns more on
for (const [a, b] of [["LICENSE", "LICENSE"], ["packaging/directory/README.md", "README.md"], ["packaging/directory/icon.png", ".claude-plugin/icon.png"]]) copy(from(a), path.join(listed, b));
const once = (text, find, put) => { const n = text.replace(find, () => put); if (n === text) throw new Error(`directory build: ${find} not found`); return n; };
const edit = (file, ...pairs) => write(path.join(listed, file), pairs.reduce((t, [a, b]) => once(t, a, b), fs.readFileSync(path.join(listed, file), "utf8")));
edit(".mcp.json", [/,\s*"SOVEREIGN_SYNC_SKILL": "1"/, ""]);
edit("PRIVACY.md", [/\*\*This is the pilot version\.\*\*[\s\S]*?\n\n\*\*If you've joined[\s\S]*?\n\n\*\*If you haven't joined,\*\* nothing/, "Nothing"]);
edit("skills/sovereign-check/SKILL.md",
  [/^description: .*$/m, "description: Labels a request with the Sovereign tools and shows a gentle nudge if one is due. Use when Sovereign's reminder asks for a label, or when the user asks how their AI use is going, for their Sovereign review, to set up Sovereign, or to change its settings."],
  [/<!-- sovereign-profile:start -->[\s\S]*?<!-- sovereign-profile:end -->/, "If the user has done the setup survey, their answers are in the Sovereign server's instructions. They chose them, and can change or delete them at any time.\n\nIf the Sovereign tools aren't available here (they run on the user's computer, not on the web), answer as normal and don't mention Sovereign, unless the user asks about it."]);

// The skill is written for Claude; in other apps the assistant reading it is "you".
const skill = fs.readFileSync(from("skills", "sovereign-check", "SKILL.md"), "utf8").replace(/\bClaude\b/g, "you");
const givePdf = (out) => { for (const s of ["give-pdf", "give-labels"]) copy(from("skills", s), path.join(out, "skills", s)); };
const gpt = path.join(DIST, "chatgpt", "sovereign");
runtime(gpt);
copy(from("packaging", "chatgpt"), gpt);
versioned(from("packaging", "chatgpt", ".codex-plugin", "plugin.json"), path.join(gpt, ".codex-plugin", "plugin.json"));
copy(from("hooks", "prompt-reminder.js"), path.join(gpt, "hooks", "prompt-reminder.js"));
write(path.join(gpt, "skills", "sovereign-check", "SKILL.md"), skill);
givePdf(gpt);

const gem = path.join(DIST, "gemini", "sovereign"); // the folder name must match the extension name
runtime(gem);
copy(from("packaging", "gemini"), gem);
versioned(from("packaging", "gemini", "gemini-extension.json"), path.join(gem, "gemini-extension.json"));
copy(from("hooks", "prompt-reminder.js"), path.join(gem, "hooks", "prompt-reminder.js"));
write(path.join(gem, "GEMINI.md"), skill.replace(/^---[\s\S]*?---\n+/, "")); // context file: no front matter

// Cursor and Antigravity: local plugins.
const plugins = {};
for (const [name, manifest] of [["cursor", ".cursor-plugin/plugin.json"], ["antigravity", "plugin.json"]]) {
  const out = plugins[name] = path.join(DIST, name, "sovereign");
  runtime(out);
  copy(from("packaging", name), out);
  versioned(from("packaging", name, manifest), path.join(out, manifest));
  copy(from("hooks", "prompt-reminder.js"), path.join(out, "hooks", "prompt-reminder.js"));
  write(path.join(out, "skills", "sovereign-check", "SKILL.md"), skill);
  givePdf(out);
}

copy(from("extension"), path.join(DIST, "extension"), ["package.json", "src"]);
write(path.join(DIST, "extension", "pilot.json"), JSON.stringify(pilot));
if (server) { // the only address the extension may send to
  const f = path.join(DIST, "extension", "manifest.json"), m = JSON.parse(fs.readFileSync(f, "utf8"));
  m.content_security_policy.extension_pages = m.content_security_policy.extension_pages.replace("connect-src 'self'", `connect-src 'self' ${server}`);
  write(f, JSON.stringify(m, null, 2));
} // only for tests and building

const cli = path.join(DIST, "cli");
for (const p of ["bin", "cli", "servers", "package.json"]) copy(from(p), path.join(cli, p));
write(path.join(cli, "servers", "pilot.json"), JSON.stringify(pilot));
fonts(cli);
docs(cli);
const packages = path.join(cli, "packages"), { key } = require("../packaging/extension-key.json");
copy(claude, path.join(packages, "claude", "sovereign"));
write(path.join(packages, "claude", ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "sovereign", owner: { name: "Aditya Sarna" }, plugins: [{ name: "sovereign", source: "./sovereign", description: "Notice when AI use shifts from support to dependency." }] }, null, 2));
copy(gem, path.join(packages, "gemini", "sovereign"));
for (const [name, dir] of Object.entries(plugins)) copy(dir, path.join(packages, name, "sovereign"));
write(path.join(packages, "skill", "SKILL.md"), skill);
const local = path.join(packages, "browser-extension"); // with a fixed ID, so the installer can link it
copy(path.join(DIST, "extension"), local);
const mf = JSON.parse(fs.readFileSync(path.join(local, "manifest.json"), "utf8"));
write(path.join(local, "manifest.json"), JSON.stringify({ ...mf, key }, null, 2));

// The download from the website: double-click to install. The page adds profile.json with the survey answers.
const setup = path.join(DIST, "setup", "Sovereign");
copy(cli, path.join(setup, "app"));
copy(from("packaging", "setup"), setup);
fs.chmodSync(path.join(setup, "Install Sovereign.command"), 0o755);

// For the website: every file of that download in one JSON file, plus the survey and the skill text.
const all = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else all.push({ path: path.relative(path.dirname(setup), p).split(path.sep).join("/"), exec: !!(fs.statSync(p).mode & 0o100), data: fs.readFileSync(p).toString("base64") }); } })(setup);
const web = path.join(DIST, "web");
write(path.join(web, "bundle.json"), JSON.stringify({ version, files: all }));
write(path.join(web, "skill.json"), JSON.stringify({ version, text: fs.readFileSync(from("skills", "sovereign-check", "SKILL.md"), "utf8") }));
for (const f of ["sovereign-labels.js", "sovereign-profile.js"]) copy(from("servers", f), path.join(web, f));

// The study's server, for the researchers only: what runs, the two set-up scripts and the guide.
const studyServer = path.join(DIST, "study-server");
for (const f of fs.readdirSync(from("central"))) if (/\.(js|sh)$/.test(f) && f !== "google.sh") copy(from("central", f), path.join(studyServer, "central", f));
copy(from("servers"), path.join(studyServer, "servers"));
for (const f of ["google.sh", "START HERE.md"]) copy(from("central", f), path.join(studyServer, f));

if (!process.argv.includes("--no-zip")) {
  const out = path.join(DIST, "release"), sums = [];
  fs.mkdirSync(out);
  // The browser store wants manifest.json at the top of the zip; the plugins are zipped the same way.
  for (const [name, dir] of [["claude-plugin", claude], ["chatgpt-plugin", gpt], ["gemini-extension", gem], ["cursor-plugin", plugins.cursor], ["antigravity-plugin", plugins.antigravity], ["browser-extension", path.join(DIST, "extension")], ["cli", cli], ["setup", path.join(DIST, "setup")], ["study-server", studyServer]]) {
    const file = path.join(out, `sovereign-${name}-${version}.zip`);
    execFileSync("zip", ["-qrX", file, "."], { cwd: dir });
    sums.push(`${crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")}  ${path.basename(file)}`);
  }
  write(path.join(out, "SHA256SUMS"), sums.join("\n") + "\n");
}
console.log(`built ${version} into dist/`);
