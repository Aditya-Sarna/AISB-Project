// The pilot from end to end: one person on every platform, a real server, everything there exactly once.
process.env.PILOT = "1";
const { ROOT, check, tmp, bridge } = require("./helpers"), { study, KEYS } = require("./study");
const fs = require("fs"), path = require("path"), { spawnSync, spawn } = require("child_process");
const csv = (t) => { const rows = [[""]]; let q = false; for (let i = 0; i < t.length; i++) { const c = t[i], r = rows.at(-1); if (q) { if (c === '"' && t[i + 1] === '"') { r[r.length - 1] += '"'; i++; } else if (c === '"') q = false; else r[r.length - 1] += c; } else if (c === '"') q = true; else if (c === ",") r.push(""); else if (c === "\n") rows.push([""]); else r[r.length - 1] += c; } const [h, ...b] = rows.filter((r) => r.length > 1); return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
(async () => {
  for (const [name, more] of [["no password", { ADMIN_KEY: "" }], ["the same two passwords", { SIGNUP_KEY: KEYS.ADMIN_KEY }], ["a bad data key", { DATA_KEY: "zz".repeat(32) }]]) { const s = await study(more); check(`server won't start with ${name}`, s.port === null, s.err()); await s.stop(); }
  let s = await study();
  check("sign-up needs the study key", (await s.page("/signup", { name: "A", email: "a@x.org", key: "wrong", agreed: "yes" })).status === 403);
  const code = await s.signup("Ana <b>B</b>", "Ana@x.org"), other = await s.signup("Ben", "ben@x.org");
  check("sign-up gives a code; the same address gets no second one", !!code && !!other && code !== other && !(await s.signup("Ana", "ana@X.org ")));

  { // the container starts as root: it must take over the disk and give root up, in this order
    const { dropRoot } = require("../central/server"), d = tmp(), did = [], me = fs.statSync(d), lch = fs.lchownSync; fs.writeFileSync(path.join(d, "study.db"), ""); fs.lchownSync = (f, u, g) => did.push(`own ${path.basename(f)} ${u === me.uid && g === me.gid}`);
    dropRoot({ RUN_AS: d, DATA_DIR: d }, { getuid: () => 0, setgroups: () => did.push("groups"), setgid: () => did.push("gid"), setuid: () => did.push("uid") }); dropRoot({ DATA_DIR: d }, { getuid: () => 0 }); dropRoot({ RUN_AS: d, DATA_DIR: d }, { getuid: () => 501 }); fs.lchownSync = lch;
    check("root is given up after taking over the disk", did.length === 5 && did.slice(0, 2).every((x) => x.endsWith("true")) && did.slice(2).join() === "groups,gid,uid", did.join()); fs.rmSync(d, { recursive: true });
  }
  // ---------- one person, five desktop apps ----------
  const dir = tmp(), env = { ...process.env, SOVEREIGN_DIR: dir, SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_COPY_WATCH_CMD: "true", SOVEREIGN_PILOT_SERVER: s.url, SOVEREIGN_PILOT_KICK_MS: "99999999" };
  const cli = (...a) => { const r = spawn(process.execPath, [path.join(ROOT, "bin", "sovereign.js"), ...a], { env }); let o = ""; r.stdout.on("data", (d) => { o += d; }); r.stderr.on("data", (d) => { o += d; }); return new Promise((ok) => r.on("close", (c) => ok({ code: c, out: o }))); };
  const hook = (app, input) => { const r = spawnSync(process.execPath, [path.join(ROOT, "hooks", "prompt-reminder.js"), app], { input: JSON.stringify(input), env, encoding: "utf8" }); return r.stdout ? JSON.parse(r.stdout) : null; };
  const label = (source, args, client = "x") => JSON.parse(spawnSync(process.execPath, [path.join(ROOT, "servers", "sovereign-mcp.js")], { env: { ...env, SOVEREIGN_SOURCE: source }, encoding: "utf8", input: [{ id: 1, method: "initialize", params: { clientInfo: { name: client } } }, { id: 2, method: "tools/call", params: { name: "sovereign_log", arguments: { category: "decide_plan", task: "work", ...args } } }].map((m) => JSON.stringify({ jsonrpc: "2.0", ...m })).join("\n") + "\n" }).stdout.trim().split("\n")[1]).result.structuredContent;
  const refIn = (o) => /ref "([0-9a-f]{8})"/.exec(JSON.stringify(o).replaceAll('\\"', '"'))?.[1];
  hook("claude", { session_id: "early", hook_event_name: "UserPromptSubmit", prompt: "BEFORE joining" }); hook("claude", { session_id: "early", hook_event_name: "Stop", stop_hook_active: true });
  check("a wrong code is refused", (await cli("pilot", "join", "SOV-2222-2222-2222")).code === 1);
  const j = await cli("pilot", "join", code.toLowerCase().replaceAll("-", " "));
  check("joining with the code, typed loosely", j.code === 0 && /In the study as P001/.test(j.out), j.out);
  if (process.platform !== "win32") check("the key is private to this account", (fs.statSync(path.join(dir, "pilot.json")).mode & 0o077) === 0);
  const APPS = {
    claude: { send: (p) => ({ session_id: "s", hook_event_name: "UserPromptSubmit", prompt: p }), end: (again) => ({ session_id: "s", hook_event_name: "Stop", stop_hook_active: again, last_assistant_message: "REPLY" }), asks: (o) => o.decision === "block" && o.reason },
    chatgpt: { send: (p) => ({ session_id: "s", turn_id: "t", hook_event_name: "UserPromptSubmit", prompt: p }), end: (again) => ({ session_id: "s", hook_event_name: "Stop", stop_hook_active: again, last_assistant_message: "REPLY" }), asks: (o) => o.decision === "block" && o.reason },
    cursor: { send: (p) => ({ conversation_id: "s", hook_event_name: "beforeSubmitPrompt", cursor_version: "3.35", prompt: p, attachments: [] }), end: (again) => ({ conversation_id: "s", hook_event_name: "stop", cursor_version: "3.35", status: "completed", loop_count: again ? 1 : 0 }), asks: (o) => o.followup_message },
    antigravity: { send: (p, n = 0) => ({ conversationId: "s", rootConversationId: "s", hookEventName: "PreInvocation", lastUserInput: p, invocationNum: n }), end: (again) => ({ conversationId: "s", rootConversationId: "s", hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", fullyIdle: true, continuationActive: again }), asks: (o) => o.decision === "continue" && o.reason },
  };
  for (const [app, a] of Object.entries(APPS)) {
    const r1 = refIn(hook(app, a.send(`${app} one`)));
    if (app === "cursor") hook(app, { conversation_id: "s", hook_event_name: "afterAgentResponse", cursor_version: "3.35", text: "REPLY" });
    if (app === "antigravity") check("antigravity: later model calls aren't new messages", hook(app, a.send(`${app} one`, 1)) === null && hook(app, { ...a.send("helper"), conversationId: "sub" }) === null);
    label(app, { ref: r1 });
    const quiet = hook(app, a.end(false));
    const r2 = refIn(hook(app, a.send(`${app} two`))), asked = a.asks(hook(app, a.end(false)));
    check(`${app}: a logged message is left alone, a forgotten one is asked for once`, r1 && !a.asks(quiet ?? {}) && !!asked && asked.includes(r2), JSON.stringify([quiet, asked]));
    check(`${app}: our own question isn't a new message`, hook(app, a.send(app === "antigravity" ? `${app} two` : asked)) === null);
    label(app, { ref: r2, late: true, category: "analyzing" }); hook(app, a.end(true));
    hook(app, a.send(`${app} three`)); hook(app, a.end(false)); hook(app, a.end(true)); // never labelled
  }
  check("Claude's plugin stays quiet inside Cursor, and its server files under Cursor", hook("claude", { ...APPS.cursor.send("twice"), session_id: "s" }) === null && label("claude", { follow_up: true }, "cursor-vscode").logged && fs.readFileSync(path.join(dir, "events", fs.readdirSync(path.join(dir, "events")).find((f) => f.startsWith("cursor."))), "utf8").trim().split("\n").length === 4);
  { // an older installation with everything off, a goal set and its first week over
    const d2 = tmp(); fs.writeFileSync(path.join(d2, "state.json"), JSON.stringify({ version: 2, installedAt: Date.now() - 30 * 864e5, settings: { goals: ["write_create"], nudgesEnabled: true, promptText: false, researchMetrics: false, copiedText: false } }));
    const ask = (name, args) => JSON.parse(spawnSync(process.execPath, [path.join(ROOT, "servers", "sovereign-mcp.js")], { env: { ...env, SOVEREIGN_DIR: d2, SOVEREIGN_SOURCE: "claude", SOVEREIGN_PILOT_SERVER: "" }, encoding: "utf8", input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) + "\n" }).stdout.trim().split("\n")[0]).result.structuredContent;
    const r = ask("sovereign_log", { category: "write_create", task: "work" }), st = ask("sovereign_settings", { nudges_enabled: true, save_prompts: false, research_metrics: false }), u = ask("sovereign_usage", {}), kept = JSON.parse(fs.readFileSync(path.join(d2, "state.json"))).settings;
    check("the pilot on desktop: no nudge, setup question or score", r.logged && r.nudge === null && !r.setup_needed && !JSON.stringify(u).includes("reliance"), JSON.stringify([r, u]));
    check("and recording can't be switched off, even by an older installation's settings", /^pilot/.test(st.edition) && kept.promptText && kept.researchMetrics && kept.copiedText && !kept.nudgesEnabled, JSON.stringify(kept));
    check("pausing still works", ask("sovereign_settings", { paused: true }).paused === true && ask("sovereign_log", { category: "explain_teach", task: "work" }).logged === false);
    fs.rmSync(d2, { recursive: true, force: true });
  }
  check("no app but the desktop chat's own is missing from the records", ["claude", "chatgpt", "cursor", "antigravity"].every((x) => fs.readdirSync(path.join(dir, "events")).some((f) => f.startsWith(x + "."))));

  // ---------- three sites in the browser, arriving by both ways ----------
  const now = Date.now(), web = ["chatgpt", "claude", "gemini"].map((site, i) => ({ uid: `install0-q${i + 1}`, ts: now + i, type: "request", site, category: null, ownAttempt: false, firstResort: true })), tag = { uid: "install0-l1", ts: now, type: "label", request: "install0-q1", category: "write_create" };
  bridge(dir, { type: "records", records: [...web, tag] });
  const first = await cli("pilot", "sync");
  check("everything is sent", first.code === 0 && /[1-9]\d* sent\./.test(first.out), first.out);
  const b = await s.api("POST", "/v1/join", null, { code, kind: "browser", zone: "Asia/Kolkata" });
  const direct = { items: [...[...web, tag].map((data) => ({ kind: "event", id: data.uid, ts: data.ts, source: "chrome", data })), ...web.map((w) => ({ kind: "prompt", id: w.uid, ts: w.ts, source: "chrome", data: { uid: w.uid, site: w.site, prompt: w.site === "gemini" ? '=HYPERLINK("x")\n<script>alert(1)</script>' : `${w.site} web` } }))] };
  const got = await s.api("POST", "/v1/items", b.token, direct);
  check("the browser's own upload adds only what's new", got.saved === 3 && got.rejected === 0, JSON.stringify(got));
  await s.api("POST", "/v1/items", b.token, direct);
  const forget = () => { const f = path.join(dir, "pilot.json"), p = JSON.parse(fs.readFileSync(f)); p.promptsTo = 0; p.segments = {}; for (const k of Object.keys(p.files)) p.files[k].offset = 0; fs.writeFileSync(f, JSON.stringify(p)); };
  forget(); await cli("pilot", "sync");

  await s.login();
  const rows = csv((await s.page("/admin/export/messages.csv?p=P001")).text), by = {};
  for (const r of rows) (by[r.platform] ??= []).push(r);
  const counts = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.length]));
  check("one person, seven platforms, each message once", JSON.stringify(counts) === JSON.stringify({ Claude: 3, ChatGPT: 3, Cursor: 4, Antigravity: 3, "ChatGPT (browser)": 1, "Claude (browser)": 1, "Gemini (browser)": 1 }), JSON.stringify(counts));
  check("exact prompts, next to their labels", ["claude", "chatgpt", "cursor", "antigravity"].every((a) => rows.some((r) => r.prompt === `${a} one` && r.category_number === "45") && rows.some((r) => r.prompt === `${a} two` && r.category) && rows.some((r) => r.prompt === `${a} three` && !r.category)) && rows.find((r) => r.site === "chatgpt").category_number, JSON.stringify(rows.map((r) => [r.platform, r.category_number, r.prompt])));
  check("nothing from before joining, no replies", !/BEFORE|REPLY/.test(JSON.stringify(rows)));
  check("local time of the participant", rows[0].local_time.length === 16 && rows[0].local_time !== rows[0].time_utc.slice(0, 16).replace("T", " "), rows[0].local_time);
  const metrics = csv((await s.page("/admin/export/metrics.csv?p=P001")).text);
  check("detailed metrics once per message", metrics.length === 12 && metrics.every((m) => m.participant === "P001") && metrics.some((m) => m.user_text_length === "10"), `${metrics.length} ${JSON.stringify(metrics[0])}`);
  const view = (await s.page("/admin/p/P001")).text;
  check("the person's page shows all platforms, and no code from a prompt runs", ["Claude", "ChatGPT", "Cursor", "Antigravity", "Gemini (browser)"].every((n) => view.includes(n)) && !view.includes("<script>alert") && view.includes("&#60;script&#62;") && !view.includes("<b>B</b>"));
  check("a formula in a prompt can't run in a spreadsheet", rows.find((r) => r.site === "gemini").prompt.startsWith("'="));
  check("the overview counts people apart", /P001[\s\S]*P002/.test((await s.page("/admin")).text) && csv((await s.page("/admin/export/messages.csv?p=P002")).text).length === 0);
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, "person.html"), view.replace('<link rel="stylesheet" href="/style.css">', `<style>${(await s.page("/style.css")).text}</style>`));

  // ---------- who can do what ----------
  const anon = async (r, o) => (await fetch(s.url + r, { redirect: "manual", ...o })).status;
  check("no researcher page without signing in", (await Promise.all(["/admin/p/P001", "/admin/export/messages.csv", "/admin/log", "/admin/export/metrics.csv?p=P001"].map((r) => anon(r)))).every((x) => x === 401) && await anon("/admin/p/P001", { headers: { cookie: "study=9999999999999.forged" } }) === 401 && await anon("/admin", { headers: { authorization: `Bearer ${b.token}` } }) === 200 && !(await (await fetch(s.url + "/admin")).text()).includes("P001"));
  check("other websites can't use a researcher's sign-in", (await s.page("/admin/p/P001/erase", {}, { origin: "https://evil.example" })).status === 403);
  check("an app's key can't read anything", (await s.api("GET", "/v1/items", b.token)).status === 404 && (await s.api("POST", "/v1/items", "nope", { items: [] })).status === 401);
  const bad = await s.api("POST", "/v1/items", b.token, { items: [null, { kind: "event", id: "../x", ts: now, source: "a", data: { type: "copy" } }, { kind: "event", id: "ok1", ts: 5, source: "a", data: { type: "copy" } }, { kind: "event", id: "ok2", ts: now, source: "a", data: { type: "SECRET" } }, { kind: "prompt", id: "ok3", ts: now, source: "a", data: { prompt: 5 } }, { kind: "segment", id: "ok4", ts: now, source: "a", data: { text: "x" } }, { kind: "segment", id: "ok5", ts: now, source: "a" }] });
  check("damaged items are refused, not stored", bad.status === 200 && bad.saved === 0 && bad.rejected === 7, JSON.stringify(bad));
  check("too much at once is refused", (await fetch(s.url + "/v1/items", { method: "POST", headers: { authorization: `Bearer ${b.token}` }, body: "x".repeat(5e6) }).then((r) => r.status, () => 413)) === 413);
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) => s.api("POST", "/v1/items", b.token, { items: Array.from({ length: 100 }, (_, k) => ({ kind: "event", id: `load-${i}-${k}`, ts: now, source: "load", data: { type: "copy", ts: now, app: "Load", count: 1 } })) })));
  check("30 uploads at once all arrive", many.every((m) => m.saved === 100));
  await s.stop();
  const raw = fs.readdirSync(s.dir, { recursive: true }).map((f) => path.join(s.dir, f)).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f, "latin1")).join("");
  check("prompts, names, addresses and codes aren't readable in the files", raw.length > 1000 && !/claude one|cursor two|chatgpt web|Ana <b>|ana@x|ben@x/i.test(raw) && !raw.includes(code) && !raw.includes(b.token) && !raw.includes(code.replaceAll("-", "").slice(3)));
  const wrong = await study({ DATA_DIR: s.dir, DATA_KEY: "cd".repeat(32) }); check("the wrong data key is noticed at once", wrong.port === null && /isn't the key/.test(wrong.err())); await wrong.stop();

  // ---------- no connection, then again ----------
  hook("claude", APPS.claude.send("while offline")); hook("claude", APPS.claude.end(true));
  const off = await cli("pilot", "sync");
  check("offline: says so and keeps the data", off.code === 1 && /can't be reached/.test(off.out), off.out);
  s = await study({ DATA_DIR: s.dir, PORT: String(s.port) }); await s.login();
  await cli("pilot", "sync");
  const count = async () => csv((await s.page("/admin/export/messages.csv?p=P001")).text);
  check("after a restart it arrives, once, and nothing was lost", (await count()).length === 17 && (await count()).filter((r) => r.prompt === "while offline").length === 1, (await count()).length);
  hook("claude", APPS.claude.send("by itself")); env.SOVEREIGN_PILOT_KICK_MS = "0"; hook("claude", APPS.claude.end(true));
  let arrived = false; for (let i = 0; i < 80 && !arrived; i++) { await new Promise((r) => setTimeout(r, 100)); arrived = (await count()).some((r) => r.prompt === "by itself"); }
  check("sent by itself when a reply is done", arrived); env.SOVEREIGN_PILOT_KICK_MS = "99999999";
  await new Promise((r) => setTimeout(r, 400));
  spawnSync(process.execPath, ["-e", `require(${JSON.stringify(path.join(ROOT, "servers", "sovereign-store.js"))}).deleteAll()`], { env });
  hook("claude", APPS.claude.send("after deleting")); hook("claude", APPS.claude.end(true)); await cli("pilot", "sync");
  check("deleting the local data keeps the person in the study, and new data still arrives", (await count()).some((r) => r.prompt === "after deleting") && (await count()).length === 19, (await count()).length);

  fs.writeFileSync(path.join(dir, "long.js"), `const p=require(${JSON.stringify(path.join(ROOT, "servers", "sovereign-prompts.js"))});p.save("claude","\\u0001\u00e9".repeat(2500000),null,Date.now(),"abcdef12")`);
  spawnSync(process.execPath, [path.join(dir, "long.js")], { env }); const long = await cli("pilot", "sync"), size = Math.max(...(await count()).map((r) => r.prompt.length));
  check("a prompt of millions of characters doesn't block the rest", long.code === 0 && size >= 400000 && size < 400010, `${long.out} ${size}`);
  await s.page("/admin/p/P001/stop", {}); hook("claude", APPS.claude.send("after stopping")); hook("claude", APPS.claude.end(true));
  const stopped = await cli("pilot", "sync"), later = await cli("pilot", "status");
  check("stopped by the researchers: nothing more arrives, the app stops trying", stopped.code === 1 && /Not in the study/.test(later.out) && (await count()).length === 20, later.out);
  await s.page("/admin/p/P001/start", {}); const re = await cli("pilot", "join", code);
  check("joining again carries on where it stopped", re.code === 0 && (await count()).length === 21, `${re.out} ${(await count()).length}`);
  check("leaving with erase needs --yes, then the person is gone", (await cli("pilot", "leave", "--erase")).code === 1 && (await cli("pilot", "leave", "--erase", "--yes")).code === 0 && (await s.page("/admin/p/P001")).status === 404);
  check("the access log knows who was looked at", /viewed[\s\S]*P001/.test((await s.page("/admin/log")).text));
  const class_ = await s.signup("Cy", "cy@x.org"); let inRoom = 0; for (let i = 0; i < 40; i++) inRoom += (await s.api("POST", "/v1/join", null, { code: class_, kind: "desktop" })).status === 200;
  let signed = 0; for (let i = 0; i < 40; i++) signed += !!(await s.signup("N", `n${i}@x.org`)); check("forty people can sign up and join from one address", inRoom === 40 && signed === 40, `${inRoom} ${signed}`);
  let last; for (let i = 0; i < 25; i++) last = await s.api("POST", "/v1/join", null, { code: "SOV-3333-3333-3333" }); check("guessing codes is stopped", last.status === 429);
  for (let i = 0; i < 12; i++) last = await s.page("/admin/login", { key: "guess" }); check("guessing the password is stopped", last.status === 429);
  check("no errors in the server's log", s.err().replace(/.*ExperimentalWarning.*\n.*trace-warnings.*\n/, "") === "", s.err());
  await s.stop(); for (const d of [dir, s.dir]) fs.rmSync(d, { recursive: true, force: true });
})().catch((e) => { check("ran to the end", false, e.stack); process.exit(1); });
