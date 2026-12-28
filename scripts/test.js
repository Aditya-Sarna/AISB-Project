#!/usr/bin/env node
// Runs every test that needs only Node. The real-browser test is separate: npm run test:browser
"use strict";
const { spawnSync } = require("child_process"), path = require("path");
const T = path.join(__dirname, "..", "tests");
const suites = [["store.js"], ["server.js"], ["multi.js"], ["setup.js"], ["profile.mjs"], ["copies.js"], ["legacy.js", path.join(T, "fixtures", "v0.1-server.js")], ["hook.js"], ["extension.mjs"], ["bridge.js"], ["cli.js"], ["packages.js"], ["metrics.js"], ["input.js"], ["prompts.js"], ["pdf.js"], ["chat.js"], ["parity.js"], ["balanced.js"], ["cursor.js"], ["pilot.js"], ["installs.js"], ["real-apps.js"], ["rough.js"], ["hosting.js"]];
let failed = 0;
for (const [file, ...args] of suites) {
  const r = spawnSync(process.execPath, [path.join(T, file), ...args], { encoding: "utf8", timeout: 120000 });
  const out = r.stdout + r.stderr, passes = (out.match(/^PASS/gm) || []).length, ok = r.status === 0 && !/^FAIL/m.test(out);
  console.log(`${ok ? "ok  " : "FAIL"} ${file.padEnd(14)} ${passes} checks`);
  if (!ok) { failed++; console.log(out); }
}
process.exitCode = failed ? 1 : 0;
