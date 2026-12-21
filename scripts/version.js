#!/usr/bin/env node
// package.json holds the version. This copies it everywhere else; with --check it only reports differences.
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), { version } = require("../package.json"), check = process.argv.includes("--check");
const places = [
  [".claude-plugin/plugin.json", /("version":\s*")[^"]+(")/],
  ["extension/manifest.json", /("version":\s*")[^"]+(")/],
  ["extension/manifest.json", /("service_worker":\s*"worker-)[^"]+(\.js")/],
  ["servers/sovereign-mcp.js", /(const VERSION = ")[^"]+(")/],
];
let wrong = 0;
for (const [file, re] of places) {
  const p = path.join(ROOT, file), old = fs.readFileSync(p, "utf8"), next = old.replace(re, `$1${version}$2`);
  if (!re.test(old)) { console.error(`${file}: no version found`); wrong++; continue; }
  if (old === next) continue;
  if (check) { console.error(`${file}: not ${version}`); wrong++; } else { fs.writeFileSync(p, next); console.log(`${file} → ${version}`); }
}
if (!wrong) console.log(`version ${version} everywhere`);
process.exitCode = wrong ? 1 : 0;
