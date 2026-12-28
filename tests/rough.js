// Rough treatment: many chats at once while the server is killed again and again. Nothing may be lost or counted twice.
process.env.PILOT = "1";
const { ROOT, check, tmp } = require("./helpers"), { KEYS } = require("./study");
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const dir = tmp(), data = tmp(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, port = 0;
const up = () => new Promise((ok) => { server = spawn(process.execPath, [path.join(ROOT, "central", "server.js")], { env: { ...process.env, ...KEYS, DATA_DIR: data, PORT: String(port), HOST: "127.0.0.1", INSECURE_COOKIES: "1" }, stdio: ["ignore", "pipe", "ignore"] }); server.stdout.on("data", (d) => { const m = /port (\d+)/.exec(d); if (m) { port = Number(m[1]); ok(); } }); });
const down = () => new Promise((r) => { server.once("exit", r); server.kill("SIGKILL"); });
(async () => {
  await up();
  const url = `http://127.0.0.1:${port}`, post = (r, f, cookie = "") => fetch(url + r, { method: "POST", redirect: "manual", headers: { origin: url, cookie }, body: new URLSearchParams(f) });
  const code = /SOV-[A-Z0-9-]{14}/.exec(await (await post("/signup", { name: "R", email: "r@x.org", key: KEYS.SIGNUP_KEY, agreed: "yes" })).text())[0];
  const env = { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_PILOT_SERVER: url, SOVEREIGN_PILOT_KICK_MS: "0", SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_COPY_WATCH_CMD: "true" };
  const run = (args, input) => new Promise((ok) => { const t = Date.now(), p = spawn(process.execPath, args, { env, stdio: ["pipe", "ignore", "ignore"] }); p.on("close", (c) => ok({ c, ms: Date.now() - t })); p.stdin.end(input ?? ""); });
  const cli = (...a) => run([path.join(ROOT, "bin", "sovereign.js"), "pilot", ...a]);
  await cli("join", code);
  let busy = true, kills = 0; const times = [];
  const chaos = (async () => { while (busy) { await sleep(250 + Math.random() * 350); await down(); kills++; await sleep(80); await up(); } })();
  await Promise.all(Array.from({ length: 6 }, async (_, c) => { const app = ["claude", "chatgpt"][c % 2]; for (let i = 0; i < 20; i++) for (const e of ["UserPromptSubmit", "Stop"]) times.push((await run([path.join(ROOT, "hooks", "prompt-reminder.js"), app], JSON.stringify({ session_id: `c${c}`, hook_event_name: e, prompt: `<${c}-${i}>`, stop_hook_active: true, last_assistant_message: "x" }))).ms); }));
  busy = false; await chaos;
  let last; for (let i = 0; i < 20; i++) { last = await cli("sync"); if (last.c === 0) break; await sleep(200); }
  await sleep(500); await cli("sync");
  const cookie = (await post("/admin/login", { key: KEYS.ADMIN_KEY })).headers.get("set-cookie").split(";")[0], csv = await (await fetch(`${url}/admin/export/messages.csv`, { headers: { cookie } })).text(), rows = csv.trim().split("\n").slice(1), got = rows.map((l) => /<\d-\d+>/.exec(l)?.[0]);
  check(`120 messages from 6 chats at once, server killed ${kills} times: each arrives exactly once`, kills > 3 && rows.length === 120 && new Set(got).size === 120 && !got.includes(undefined), `${rows.length} rows, ${new Set(got).size} different`);
  times.sort((a, b) => a - b); console.log(`     hook time with 6 chats at once: usually ${times[times.length >> 1]} ms, slowest ${times.at(-1)} ms`);
  const alone = []; for (let i = 0; i < 10; i++) alone.push((await run([path.join(ROOT, "hooks", "prompt-reminder.js"), "claude"], JSON.stringify({ session_id: "z", hook_event_name: "UserPromptSubmit", prompt: "hi" }))).ms);
  alone.sort((a, b) => a - b); check("a message is held up for less than half a second", alone[5] < 500, `${alone[5]} ms`); console.log(`     alone: ${alone[5]} ms`);
  await down(); await sleep(1500); for (const d of [dir, data]) fs.rmSync(d, { recursive: true, force: true });
})().catch((e) => { check("ran to the end", false, e.stack); server?.kill("SIGKILL"); process.exit(1); });
