#!/usr/bin/env node
// Builds the ChatGPT desktop plugin and the Gemini CLI extension into dist/ from the shared sources.
// The repo root is itself the Claude plugin. Usage: node scripts/build.js
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const version = require(path.join(ROOT, ".claude-plugin", "plugin.json")).version;
const r = (...p) => path.join(ROOT, ...p);

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}
function copyDir(from, to) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b); else copy(a, b);
  }
}
function writeVersioned(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, fs.readFileSync(from, "utf8").replace(/"VERSION"/g, JSON.stringify(version)));
}
// The skill is written for Claude; in other apps the assistant reading it is "you".
const skill = fs.readFileSync(r("skills", "sovereign-check", "SKILL.md"), "utf8").replace(/\bClaude\b/g, "you");
const shared = (out) => {
  copy(r("servers", "sovereign-mcp.js"), path.join(out, "servers", "sovereign-mcp.js"));
  copy(r("servers", "sovereign-store.js"), path.join(out, "servers", "sovereign-store.js"));
  copy(r("hooks", "prompt-reminder.js"), path.join(out, "hooks", "prompt-reminder.js"));
  copy(r("README.md"), path.join(out, "README.md"));
};

fs.rmSync(DIST, { recursive: true, force: true });

// ChatGPT desktop app (Codex plugin layout)
const gpt = path.join(DIST, "chatgpt", "sovereign");
shared(gpt);
copyDir(r("packaging", "chatgpt"), gpt);
writeVersioned(r("packaging", "chatgpt", ".codex-plugin", "plugin.json"), path.join(gpt, ".codex-plugin", "plugin.json"));
fs.mkdirSync(path.join(gpt, "skills", "sovereign-check"), { recursive: true });
fs.writeFileSync(path.join(gpt, "skills", "sovereign-check", "SKILL.md"), skill);

// Gemini CLI extension (the folder name must match the extension name)
const gem = path.join(DIST, "gemini", "sovereign");
shared(gem);
copyDir(r("packaging", "gemini"), gem);
writeVersioned(r("packaging", "gemini", "gemini-extension.json"), path.join(gem, "gemini-extension.json"));
fs.writeFileSync(path.join(gem, "GEMINI.md"), skill.replace(/^---[\s\S]*?---\n+/, "")); // context file: no front matter

console.log(`built ${version}:\n  ${path.relative(ROOT, gpt)}\n  ${path.relative(ROOT, gem)}`);
