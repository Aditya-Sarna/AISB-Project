"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
// Most tests are about the public version, with its settings, nudges and scores. Those about the pilot say PILOT=1.
if (process.env.PILOT) delete process.env.SOVEREIGN_EDITION; else process.env.SOVEREIGN_EDITION ??= '{"server":"","recordAll":false,"nudges":true}';
let fails = 0;
// PROMPT_LOG=<file>: every test prompt with what was expected and everything that was recorded, one JSON line each.
const logPrompt = (row) => { if (process.env.PROMPT_LOG) require("fs").appendFileSync(process.env.PROMPT_LOG, JSON.stringify(row) + "\n"); };
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${ok ? "" : extra}`); if (!ok) { fails++; process.exitCode = 1; } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "sov-"));
const frame = (m) => { const b = Buffer.from(typeof m === "string" ? m : JSON.stringify(m)), n = Buffer.alloc(4); n.writeUInt32LE(b.length); return Buffer.concat([n, b]); };
function bridge(dir, ...messages) {
  const r = spawnSync(process.execPath, [path.join(ROOT, "servers", "sovereign-bridge.js")], { env: { ...process.env, SOVEREIGN_DIR: dir }, input: Buffer.concat(messages.map(frame)) });
  const out = []; let b = r.stdout;
  while (b.length >= 4) { const n = b.readUInt32LE(0); out.push(JSON.parse(b.subarray(4, 4 + n))); b = b.subarray(4 + n); }
  return out;
}
const cli = (env, ...args) => spawnSync(process.execPath, [path.join(ROOT, "bin", "sovereign.js"), ...args], { env: { ...process.env, SOVEREIGN_NO_OPEN: "1", ...env }, encoding: "utf8" });
module.exports = { logPrompt, ROOT, check, tmp, bridge, cli, frame };
