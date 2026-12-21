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
function runtime(out) { // what every plugin needs; the bridge is only started by browsers
  copy(from("servers"), path.join(out, "servers"), ["sovereign-bridge.js"]);
  docs(out);
}

fs.rmSync(DIST, { recursive: true, force: true });

const claude = path.join(DIST, "claude", "sovereign");
runtime(claude);
for (const p of [".claude-plugin", ".mcp.json", "hooks", "skills"]) copy(from(p), path.join(claude, p));

// The skill is written for Claude; in other apps the assistant reading it is "you".
const skill = fs.readFileSync(from("skills", "sovereign-check", "SKILL.md"), "utf8").replace(/\bClaude\b/g, "you");
const gpt = path.join(DIST, "chatgpt", "sovereign");
runtime(gpt);
copy(from("packaging", "chatgpt"), gpt);
versioned(from("packaging", "chatgpt", ".codex-plugin", "plugin.json"), path.join(gpt, ".codex-plugin", "plugin.json"));
copy(from("hooks", "prompt-reminder.js"), path.join(gpt, "hooks", "prompt-reminder.js"));
write(path.join(gpt, "skills", "sovereign-check", "SKILL.md"), skill);

const gem = path.join(DIST, "gemini", "sovereign"); // the folder name must match the extension name
runtime(gem);
copy(from("packaging", "gemini"), gem);
versioned(from("packaging", "gemini", "gemini-extension.json"), path.join(gem, "gemini-extension.json"));
copy(from("hooks", "prompt-reminder.js"), path.join(gem, "hooks", "prompt-reminder.js"));
write(path.join(gem, "GEMINI.md"), skill.replace(/^---[\s\S]*?---\n+/, "")); // context file: no front matter

copy(from("extension"), path.join(DIST, "extension"), ["package.json", "src"]); // only for tests and building

const cli = path.join(DIST, "cli");
for (const p of ["bin", "cli", "servers", "package.json"]) copy(from(p), path.join(cli, p));
docs(cli);
const packages = path.join(cli, "packages"), { key } = require("../packaging/extension-key.json");
copy(claude, path.join(packages, "claude", "sovereign"));
write(path.join(packages, "claude", ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "sovereign", owner: { name: "Aditya Sarna" }, plugins: [{ name: "sovereign", source: "./sovereign", description: "Notice when AI use shifts from support to dependency." }] }, null, 2));
copy(gem, path.join(packages, "gemini", "sovereign"));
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

if (!process.argv.includes("--no-zip")) {
  const out = path.join(DIST, "release"), sums = [];
  fs.mkdirSync(out);
  // The browser store wants manifest.json at the top of the zip; the plugins are zipped the same way.
  for (const [name, dir] of [["claude-plugin", claude], ["chatgpt-plugin", gpt], ["gemini-extension", gem], ["browser-extension", path.join(DIST, "extension")], ["cli", cli], ["setup", path.join(DIST, "setup")]]) {
    const file = path.join(out, `sovereign-${name}-${version}.zip`);
    execFileSync("zip", ["-qrX", file, "."], { cwd: dir });
    sums.push(`${crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")}  ${path.basename(file)}`);
  }
  write(path.join(out, "SHA256SUMS"), sums.join("\n") + "\n");
}
console.log(`built ${version} into dist/`);
