// The watcher must be running seconds after an app is opened, with the real 15-second tick. PLUGIN=<built Claude plugin>
"use strict";
process.env.PILOT = "1"; delete process.env.SOVEREIGN_EDITION;
const { ROOT, check, tmp } = require("./helpers"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const P = process.env.PLUGIN || path.join(ROOT, "dist", "claude", "sovereign"), dir = tmp(), feed = path.join(dir, "feed"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.writeFileSync(feed, "");
(async () => {
  const env = { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_SOURCE: "claude", SOVEREIGN_FRONT_APP_CMD: "echo Claude", SOVEREIGN_COPY_WATCH_CMD: `exec tail -n 0 -f "${feed}"` }; delete env.SOVEREIGN_POLL_MS;
  const server = spawn(process.execPath, [path.join(P, "servers", "sovereign-mcp.js")], { env });
  await sleep(2000);
  fs.appendFileSync(feed, JSON.stringify({ app: "Claude", active: true, keys: 5, keyAgo: 0 }) + "\n"); await sleep(600);
  fs.appendFileSync(feed, JSON.stringify({ app: "Claude", active: true, clicks: 1 }) + "\n"); await sleep(600);
  server.stdin.end(); await sleep(500); server.kill();
  const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } }, M = path.join(dir, "metrics");
  const kinds = (fs.existsSync(M) ? fs.readdirSync(M) : []).filter((f) => f.startsWith("input.")).flatMap((f) => read(path.join(M, f)).trim().split("\n").map((l) => JSON.parse(l).kind));
  check("typing and clicks two seconds after opening are recorded", ["on", "click", "keys", "front"].every((k) => kinds.includes(k)), kinds.join());
  check("starting at once doesn't add 15 seconds of app time", !fs.readdirSync(dir, { recursive: true }).some((f) => /\.jsonl$/.test(f) && read(path.join(dir, String(f))).includes('"app_time"')));
  process.exit();
})();
