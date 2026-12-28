// The detailed metrics from macOS counts and Claude Code's chat record: recorder, matching, hook, tracker takeover.
const { ROOT, check, tmp } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawn, spawnSync } = require("child_process");
const dir = (process.env.SOVEREIGN_DIR = tmp());
const { recorder, addInput } = require("../servers/sovereign-input"), M = require("../servers/sovereign-measures"), store = require("../servers/sovereign-store"), segments = require("../servers/sovereign-segments");
const { look } = require("../servers/sovereign-transcript");
const near = (a, b, d = 0.01) => Math.abs(a - b) <= d, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = new Date(2026, 5, 10, 12).getTime(), at = (s) => T + s * 1000;

// ---------- recorder ----------
let got = [];
const rec = recorder((r) => got.push(r)), see = (s, m, ai = true) => rec.line({ app: "Claude", active: true, ...m }, ai, at(s));
see(0, {}); see(1, { keys: 3, keyAgo: 0.2 }); see(2, { keys: 5, keyAgo: 0 }); see(6, { keys: 1, keyAgo: 0 }); see(9, { scrolls: 40 }); see(9.5, { scrolls: 12 }); see(12, { clicks: 1 });
see(13, { app: "Safari" }, false); see(33, {}); see(40, { active: false }); see(41, { app: "Notes", keys: 50, keyAgo: 0, clicks: 2 }, false); rec.stop(at(42));
const kinds = (k) => got.filter((r) => r.kind === k);
check("typing is split at pauses", kinds("keys").length === 2 && kinds("keys")[0].count === 8 && near(kinds("keys")[0].ts, at(0.8), 1) && kinds("keys")[0].end === at(2), JSON.stringify(kinds("keys")));
check("one scroll movement is one record", kinds("scroll").length === 1);
check("time in front ends when you leave or stop using the computer", JSON.stringify(kinds("front").map((r) => [(r.ts - T) / 1000, (r.end - T) / 1000])) === "[[0,13],[33,40]]", JSON.stringify(kinds("front")));
check("a click, then a browser: maybe a link", kinds("link").length === 1 && kinds("link")[0].ts === at(13));
check("other apps are never named or counted", !/Safari|Notes/.test(JSON.stringify(got)) && kinds("click").length === 1);
got = []; const long = recorder((r) => got.push(r));
for (let s = 0; s <= 130; s += 10) long.line({ app: "Claude", active: true }, true, at(s));
long.stop(at(130));
const moves = [], wheel = recorder((r) => moves.push(r)), spin = (s, px, top) => wheel.line({ app: "Claude", active: true, scrolls: 3, px, top }, true, at(s));
spin(0, 200, 250); spin(0.5, 300, 300); spin(1, -100, -100); spin(5, -40, -40); wheel.stop(at(9));
check("scroll distance per movement", JSON.stringify(moves.filter((x) => x.kind === "scroll").map((x) => [x.px, x.jump])) === "[[400,500],[-40,40]]", JSON.stringify(moves));
check("when it watched is saved", got[0].kind === "on" && got.at(-1).kind === "off");
got = got.filter((r) => r.kind === "front");
check("long use is saved each minute, with no gap", got.length === 3 && got[1].ts === got[0].end && got[2].end === at(130), JSON.stringify(got));

// ---------- matching ----------
const row = (n, s, x) => ({ ...M.startFields(at(s)), segment_id: n, session_id: 1, ...x }), r = (kind, a, b, count) => ({ kind, app: "Claude", ts: at(a), ...(b === undefined ? {} : { end: at(b) }), ...(count ? { count } : {}) });
const input = [{ kind: "on", ts: at(-1), app: "", count: 0 }, r("front", 0, 60), r("front", 60, 100), r("front", 130, 200), r("keys", 5, 10, 25), r("scroll", 35, 36), r("scroll", 40, 41), r("click", 99), r("link", 100), r("keys", 140, 150, 40), r("keys", 160, 165, 20)];
const rows = [row(1, 12, { response_end: at(30), ai_text_length: 2000, link_present: true }), row(2, 170, { response_end: at(180), ai_text_length: 10, link_present: false }), row(3, 9000, { response_end: at(9010), link_present: true })];
const joined = addInput(rows, input), [a, b, c] = M.deriveRows(joined);
check("typing speed", a.type_speed_actual === 5 && b.type_speed_actual === 4 && b.type_speed_general === 4.25, JSON.stringify([a.type_speed_actual, b.type_speed_actual, b.type_speed_general]));
check("time spent writing", a.edit_time === 7 && b.edit_time === 30);
check("wait before writing counts from coming back to the app", b.idle_before_prompt === 10000 && a.idle_before_prompt === 5000, JSON.stringify([a.idle_before_prompt, b.idle_before_prompt]));
check("first action after the reply", a.latency_to_first_action === 5000);
check("reading rate uses only time in front, up to typing", near(a.implied_reading_rate, 2000 / 80), a.implied_reading_rate);
check("time in the app adds up", joined[0].visible_s === 128 && b.total_time === 158, JSON.stringify([joined[0].visible_s, b.total_time]));
check("scrolling per minute", near(a.scroll_per_minute, 2 / (158 / 60)), a.scroll_per_minute);
check("link and time away", a.link_opened === true && a.tab_time_spent === 30 && b.link_opened === false && b.tab_time_spent === null);
check("not watched: empty, not zero", ["type_speed_actual", "edit_time", "link_opened", "scroll_per_minute", "implied_reading_rate", "latency_to_first_action"].every((k) => c[k] === null), JSON.stringify(c));
check("what the plugin can't see stays empty", ["pasted_retention", "copy_length", "copy_rate", "is_code_block_copy", "typing_cursor"].every((k) => a[k] === null));
check("scrolls without a distance: no jump, no guess about the end", a.jump_size === null && a.scrolled_to_end === null);
check("a click between typing is a cursor move", M.deriveRows(addInput(rows, [...input, r("click", 155)]))[1].typing_cursor === true && M.deriveRows(addInput(rows, [...input, r("click", 168)]))[1].typing_cursor === null);
const quiet = input.filter((x) => x.kind !== "scroll"), roll = (s, px, jump) => ({ ...r("scroll", s, s + 1), px, jump }), rolls = (...x) => { const q = M.deriveRows(addInput(rows, [...quiet, ...x]))[0]; return [q.jump_size, q.scrolled_to_end]; };
check("furthest scroll", rolls(roll(35, 300, 350), roll(40, -300, 300))[0] === 350 && rolls()[0] === 0);
check("the end counts as seen unless scrolling up was never undone", rolls()[1] === true && rolls(roll(20, 500, 500))[1] === false && rolls(roll(20, 500, 500), roll(50, -600, 600))[1] === true && rolls(roll(50, 500, 500))[1] === true);
const box = (x) => M.deriveRows(addInput(rows, [...input, { kind: "draft", app: "Claude", ts: at(169.5), first: at(140), typed: 30, typing_ms: 6000, moved: false, ...x }]))[1];
check("the message box beats the counts", box().typing_cursor === false && box({ moved: true }).typing_cursor === true && box().type_speed_actual === 5 && box().pasted_retention === null, JSON.stringify(box()));
check("pastes: last, total, and how much was kept", box({ paste_last: 10, paste_total: 40, kept: 0.8 }).paste_length === 10 && box({ paste_last: 10, paste_total: 40, kept: 0.8 }).pasted_length === 40 && box({ paste_last: 10, paste_total: 40, kept: 0.8 }).pasted_retention === 0.8);
const late = M.deriveRows(addInput(rows, [...input.slice(1), { kind: "on", ts: at(33), app: "", count: 0 }]))[0];
check("watching began after the reply: no first action or reading rate", late.latency_to_first_action === null && late.implied_reading_rate === null && late.edit_time === 7);
check("rounded", String(a.scroll_per_minute).length <= 5, a.scroll_per_minute);
const texty = (...more) => M.deriveRows(addInput(rows, [{ ...input[0], count: 1 }, ...input.slice(1), ...more])), took = (s, count, x) => ({ kind: "copied", app: "Claude", ts: at(s), count, ...x });
const two = texty(took(50, 100, { share: 0.05, code: true }), took(55, 900, { share: 0.4, code: false }))[0];
check("copies from the reply add up", two.copy_length === 1000 && near(two.copy_rate, 0.45) && two.is_code_block_copy === true, JSON.stringify(two));
check("nothing copied is zero only if copies were being read", texty()[0].copy_length === 0 && texty()[0].copy_rate === 0 && texty()[0].is_code_block_copy === false);
check("a copy that can't be compared has a length but no share", texty(took(50, 100))[0].copy_length === 100 && texty(took(50, 100))[0].copy_rate === null);

// ---------- two servers during an update ----------
{
  const T = 1e12, r = (kind, at, x) => ({ kind, ts: T + at * 1000, app: kind === "on" || kind === "off" ? "" : "Claude", ...x }), row = [{ ts: T + 20000, response_end: T + 25000, session_id: 1, segment_id: 1, user_text_length: 5, ai_text_length: 100, link_present: false }];
  const base = [r("on", 0, { count: 1 }), r("on", 5, { count: 1 }), r("front", 0, { end: T + 60000 }), r("keys", 15, { end: T + 19000, count: 8 }), r("click", 40)], get = (...x) => addInput(row, [...base, ...x])[0];
  const late = get(r("off", 10)), real = addInput(row, [r("on", 0, { count: 1 }), r("front", 0, { end: T + 22000 }), r("off", 22), r("on", 50, { count: 1 }), r("front", 50, { end: T + 60000 }), r("click", 55)])[0];
  check("an old server that stops late doesn't end the watching", late.latency_to_first_action === 15000 && late.scrolled_to_end === true && late.copy_length === 0 && late.idle_before_prompt === 15000, JSON.stringify(late));
  check("when nobody was watching, it stays empty", real.latency_to_first_action == null && real.scrolled_to_end == null && real.copy_length == null, JSON.stringify(real));
}

// ---------- a scroll without a distance, and a message typed outside the box ----------
{
  const T = 2e12, r = (kind, at, x) => ({ kind, ts: T + at * 1000, app: kind === "on" ? "" : "Claude", ...x }), row = [{ ts: T + 20000, response_end: T + 25000, session_id: 1, segment_id: 1, user_text_length: 5, ai_text_length: 100, link_present: false }];
  const base = [r("on", 0, { count: 1 }), r("front", 0, { end: T + 60000 }), r("keys", 15, { end: T + 19000, count: 8 })], get = (...x) => addInput(row, [...base, ...x])[0], up = r("scroll", 22, { end: T + 22500, px: 300, jump: 300 }), down = r("scroll", 30, { end: T + 30500, px: -400, jump: 400 }), blind = (at) => r("scroll", at, { end: T + at * 1000 });
  check("the end was reached before a scroll without a distance", get(up, down, blind(40)).scrolled_to_end === true);
  check("after such a scroll nobody knows", get(up, blind(28), down).scrolled_to_end == null && get(blind(22), down).scrolled_to_end == null && get(up).scrolled_to_end === false);
  const out = M.deriveRows([get(r("draft", -100, { first: T - 105000, typed: 3, typing_ms: 900, moved: false }))])[0];
  check("typed outside the message box: the reason is given", out.paste_length === null && ["typing_cursor", "paste_length", "pasted_length", "pasted_retention"].every((n) => M.whyEmpty(n, out, false) === "box"));
}

// ---------- comparing text ----------
const { ofReply, copied } = require("../servers/sovereign-copied");
const md = "Here is **bold** and [a link](https://x.y/z).\n\n```js\nconst total = 1;\n```\n\nDone, naïve 日本語.";
check("copied from the page, without the Markdown", near(ofReply("Here is bold and a link.", md).share, 18 / 41) && ofReply("naïve 日本語", md).share > 0 && ofReply(md, md).share === 1, JSON.stringify(ofReply("Here is bold and a link.", md)));
check("code blocks", ofReply("const total = 1;", md).code === true && ofReply("Done", md).code === false && ofReply(md, md).code === false && ofReply("somewhere else", md).share === 0);
const csv = M.toCsv({ claude: [a], chrome: [a] }).split("\n");
check("estimates are named in the CSV, the browser's values aren't", csv[1].split(",")[2].includes("type_speed_actual") && !csv[1].split(",")[2].includes("total_time") && csv[2].split(",")[2] === "");

// ---------- the chat record and the hook ----------
store.updateSettings((s) => { s.settings.researchMetrics = true; });
const file = path.join(dir, "chat.jsonl"), add = (o) => fs.appendFileSync(file, JSON.stringify({ timestamp: new Date().toISOString(), ...o }) + "\n");
const said = (content, parentUuid, x) => add({ type: "user", parentUuid, message: { content }, ...x });
const hook = (event, x) => spawnSync(process.execPath, [path.join(ROOT, "hooks", "prompt-reminder.js"), "claude"], { input: JSON.stringify({ session_id: "s", hook_event_name: event, transcript_path: file, ...x }), env: process.env, encoding: "utf8" });
const reply = () => hook("Stop", { last_assistant_message: "SECRET reply" }), pause = () => sleep(120);
(async () => {
  const paste = '\n\n<pasted_content id="ab">\nSECRET paste\n</pasted_content id="ab">\n\n';
  hook("UserPromptSubmit", { prompt: "one SECRET" }); said([{ type: "image", source: {} }, { type: "text", text: "one SECRET" }], "p0"); add({ type: "user", message: { content: [{ type: "tool_result" }] } }); reply(); await pause();
  hook("UserPromptSubmit", { prompt: `two${paste}` }); said("two", "p1"); await pause(); said([{ type: "text", text: "[Request interrupted by user]" }], "p2"); await pause();
  hook("UserPromptSubmit", { prompt: "two again" }); said("two again", "p1"); add({ type: "attachment", attachment: { type: "file" } }); reply(); await pause();
  hook("UserPromptSubmit", { prompt: "four", transcript_path: "/nowhere/x.jsonl" }); hook("Stop", { last_assistant_message: "ok", transcript_path: "/nowhere/x.jsonl" });
  const [one, two, three, four] = segments.finished().claude;
  check("attachments", one.has_attachment === true && two.has_attachment === false && three.has_attachment === true, JSON.stringify([one, two, three].map((x) => x.has_attachment)));
  check("stopped replies", one.generation_stopped === false && two.generation_stopped === true && three.generation_stopped === false, JSON.stringify([one, two, three].map((x) => x.generation_stopped)));
  check("sent again from the same place", one.regenerate_count === 0 && three.regenerate_count === 1);
  check("long pastes measured, tags left out of the length", two.paste_length === 12 && two.pasted_length === 12 && two.user_text_length === 19 && one.pasted_length === null, JSON.stringify([two.pasted_length, two.user_text_length]));
  check("no readable record: empty", four.has_attachment === null && four.generation_stopped === null && four.regenerate_count === null && look("/etc/hosts", Date.now()) === null);
  segments.onLogged("claude", { id: "aa11", category: "write_create" });
  check("the kind of nudge", segments.finished().claude.at(-1).nudge_type === "try_first");

  const { lastReply } = require("../servers/sovereign-transcript");
  store.updateSettings((s) => { s.settings.copiedText = true; });
  hook("UserPromptSubmit", { prompt: "show SECRET" }); said("show SECRET", "p8");
  add({ type: "assistant", message: { content: [{ type: "text", text: "Use `SECRET_code` here.\n```\nrun SECRET\n```" }] } }); add({ type: "assistant", message: { content: [{ type: "tool_use" }] } });
  await pause(); const out = [];
  const clip = copied({ write: (x) => out.push(x), chats: segments.openChats, reply: lastReply });
  clip.copy("run SECRET", "Claude"); clip.copy("SECRET elsewhere", "Claude");
  check("copies are compared with the reply", out.length === 2 && out[0].code === true && out[0].share > 0 && out[1].share === 0, JSON.stringify(out));
  check("only numbers come out", !JSON.stringify(out).includes("SECRET"));

  // ---------- stopped, and the chat goes on in a copy ----------
  {
    hook("UserPromptSubmit", { session_id: "copied-from", prompt: "stop me" }); said("stop me", "p20"); await pause(); said([{ type: "text", text: "[Request interrupted by user]" }], "p21"); await pause();
    hook("UserPromptSubmit", { session_id: "the-copy", prompt: "stop me now", transcript_path: path.join(dir, "copy.jsonl") });
    const [first] = segments.finished().claude.slice(-2);
    check("a stopped reply is known without another message in that chat", first.user_text_length === 7 && first.generation_stopped === true && first.has_attachment === false && first.regenerate_count === 0 && M.whyEmpty("ai_text_length", first, false) === "stopped", JSON.stringify(first));
  }

  // ---------- Claude Code's own notices aren't messages ----------
  const n = segments.finished().claude.length;
  const quietly = hook("UserPromptSubmit", { prompt: "<task-notification>\n<task-id>x</task-id>" }); hook("Stop", { last_assistant_message: "ok" });
  check("notices aren't counted or answered with instructions", segments.finished().claude.length === n && !quietly.stdout.trim(), quietly.stdout);

  // ---------- message box (hooks/*.mjs), with a stand-in for Claude Code ----------
  const { newDraft, edit, finish, retention } = await import("../hooks/draft.mjs");
  check("paste retention", retention("a b c d", "please fix a b c d now") === 1 && retention("a b c d", "a b x d") === 0.75 && retention("a b", "nothing") === 0);
  const write = (d, text, cursor, inputText, t, end = cursor) => edit(d, { text, cursor, start: cursor, end, inputText }, t);
  const d1 = newDraft(); "hello".split("").forEach((c, i) => write(d1, "hello".slice(0, i), i, c, 1000 + i * 200));
  check("plain typing", JSON.stringify(finish(d1, "hello", 3000)) === '{"ts":3000,"first":1000,"typed":4,"typing_ms":800,"moved":false}', JSON.stringify(finish(d1, "hello", 3000)));
  write(d1, "hello", 2, "X", 2500); check("typing in the middle is a cursor move", finish(d1, "heXllo", 3000).moved === true);
  const fox = "The quick brown fox jumps over the lazy dog", d2 = newDraft(); write(d2, "", 0, fox, 1000);
  const f = finish(d2, fox.replace("lazy", "sleepy"), 3000); check("a changed paste", f.paste_total === 43 && near(f.kept, 8 / 9) && f.typed === 0 && !JSON.stringify(f).includes("fox"), JSON.stringify(f));
  const { register } = await import("../hooks/register.mjs"), on = {}; register((name, fn) => { on[name] = fn; });
  const $ = { plugin: { root: path.join(dir, "no-plugin") }, env: { get: async (k) => (k === "SOVEREIGN_DIR" ? dir : undefined) }, clock: { now: async () => Date.now() }, fs: { read: async (p) => fs.readFileSync(p, "utf8"), write: async (p, t) => fs.writeFileSync(p, t) } };
  const next = async (e) => e, waiting = () => fs.readdirSync(path.join(dir, "metrics")).filter((x) => /^box\./.test(x)).length;
  const send = async (origin) => { await on["prompt.edit"]($, { text: "", cursor: 0, start: 0, end: 0, inputText: "SECRET words that were pasted" }, next); return on["prompt.submit"]($, { text: "SECRET words that were pasted", origin }, next); };
  await on["session.start"]($, {}, next); await send({ kind: "task-notification" }); check("notices leave the draft alone", waiting() === 0);
  const passed = await send({ kind: "human" }); check("a sent message leaves one file of numbers", waiting() === 1 && passed.text.startsWith("SECRET"));
  segments.takeDrafts(); check("which the server collects", waiting() === 0 && segments.readStored !== undefined && /"kind":"draft".*"paste_total"/.test(fs.readdirSync(path.join(dir, "metrics")).filter((x) => x.startsWith("input.")).map((x) => fs.readFileSync(path.join(dir, "metrics", x), "utf8")).join("")));
  store.updateSettings((x) => { x.settings.researchMetrics = false; }); await on["session.start"]($, {}, next); await send({ kind: "human" }); check("nothing when the metrics are off", waiting() === 0);
  store.updateSettings((x) => { x.settings.researchMetrics = true; });
  { // an older Sovereign on this computer can drop settings from state.json. The pilot version records all the same.
    const root = path.join(dir, "plugin"), state = path.join(dir, "state.json"), was = fs.readFileSync(state, "utf8"), old = JSON.parse(was); delete old.settings.researchMetrics; fs.writeFileSync(state, JSON.stringify(old)); fs.mkdirSync(path.join(root, "servers"), { recursive: true });
    const with$ = { ...$, plugin: { root } }, pilot = (x) => fs.writeFileSync(path.join(root, "servers", "pilot.json"), JSON.stringify(x));
    const goes = async () => { const had = waiting(); await on["session.start"](with$, {}, next); await on["prompt.edit"](with$, { text: "", cursor: 0, start: 0, end: 0, inputText: "SECRET words that were pasted" }, next); await on["prompt.submit"](with$, { text: "SECRET words that were pasted", origin: { kind: "human" } }, next); return waiting() - had; };
    pilot({ recordAll: true }); check("message box: the pilot version records without the setting", await goes() === 1);
    pilot({ recordAll: false }); check("message box: the public version doesn't", await goes() === 0);
    pilot({ recordAll: true }); fs.writeFileSync(state, JSON.stringify({ ...old, settings: { ...old.settings, paused: true } })); check("message box: paused is paused", await goes() === 0);
    fs.writeFileSync(state, was); segments.takeDrafts();
  }
  { // an answer that was clicked, and time in the app that isn't saved yet
    const on1 = { kind: "on", ts: at(-1), app: "", count: 1 }, two = [row(1, 10, { response_end: at(20), ai_text_length: 50, user_text_length: 5 }), row(2, 40, { response_end: at(50), ai_text_length: 50, user_text_length: 80 })];
    const seen = [on1, r("front", 0, 60), r("keys", 5, 9, 6), r("click", 39)], box = { kind: "draft", app: "Claude", ts: at(10), first: at(5), typed: 5, typing_ms: 4000, moved: false };
    const plain = M.deriveRows(addInput(two, seen))[1], known = M.deriveRows(addInput(two, [...seen, box]))[1];
    check("a clicked answer: nothing typed", plain.edit_time === 0 && plain.type_speed_actual === null && M.whyEmpty("type_speed_actual", plain, false) === "typed" && M.whyEmpty("idle_before_prompt", plain, false) === "typed" && plain.paste_length === null, JSON.stringify([plain.edit_time, plain.paste_length]));
    check("a clicked answer: nothing pasted, where the message box is read", known.paste_length === 0 && known.pasted_length === 0 && known.typing_cursor === false && M.whyEmpty("pasted_retention", known, false) === "paste");
    const pending = [], live = recorder((x) => pending.push(x)); live.line({ app: "Claude", active: true, keys: 3, keyAgo: 0 }, true, at(0)); const now = live.going(at(20));
    check("what isn't finished can be read", now.length === 2 && now[0].kind === "front" && now[0].end === at(20) && now[1].kind === "keys" && !pending.some((x) => x.kind === "front"), JSON.stringify(now));
    check("but not long after the watcher went quiet", live.going(at(500))[0].end === at(35)); live.stop(at(30)); check("nothing left when it stops", !live.going().length);
  }
  hook("UserPromptSubmit", { prompt: "I am so worried and frustrated" }); hook("Stop", { last_assistant_message: "ok" });
  const felt = segments.finished().claude.at(-1); check("starter word list", felt.lexicon_language === "english-starter" && felt.word_match && felt.vad_mean, JSON.stringify([felt.lexicon_language, felt.word_match, felt.vad_mean, felt.unmatched_token_share]));

  // ---------- server: takes over from an older version, and counts keys only while the metrics are on ----------
  const feed = path.join(dir, "feed"), lock = path.join(dir, "tracker.lock"); fs.writeFileSync(feed, "");
  const old = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  fs.writeFileSync(lock, `${old.pid} grok`);
  const start = () => spawn(process.execPath, [path.join(ROOT, "servers", "sovereign-mcp.js")], { env: { ...process.env, SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_POLL_MS: "80", SOVEREIGN_COPY_WATCH_CMD: `exec tail -n 0 -f "${feed}"` } });
  const until = async (f) => { for (let i = 0; i < 60; i++) { if (f()) return true; await sleep(50); } return false; };
  const holder = () => fs.readFileSync(lock, "utf8"), first = start();
  check("a newer version takes over from a running older one", await until(() => holder().startsWith(`${first.pid} claude `)), holder());
  const second = start(); await sleep(500);
  check("the same version doesn't", holder().startsWith(`${first.pid} `)); second.stdin.end();
  const saved = () => { try { return fs.readdirSync(path.join(dir, "metrics")).filter((f) => f.startsWith("input.")).map((f) => fs.readFileSync(path.join(dir, "metrics", f), "utf8")).join(""); } catch { return ""; } };
  const type = () => fs.appendFileSync(feed, '{"app":"Claude","active":true,"keys":4,"keyAgo":0}\n{"app":"Notes","active":true}\n');
  const copy = () => fs.appendFileSync(feed, '{"app":"Claude","active":true,"n":1,"text":"run SECRET"}\n');
  copy();
  check("copied text is measured when allowed", await until(() => /"kind":"copied".*"count":10,"share"/.test(saved())), saved());
  store.updateSettings((s) => { s.settings.copiedText = false; }); await sleep(300); const had = saved().match(/copied/g).length; copy(); await sleep(300);
  check("not when it isn't", saved().match(/copied/g).length === had);
  { // a message a moment ago, and an export made by another process before the minute is over
    const L = Date.now(); segments.onPrompt("claude", "live", "hello", L); fs.appendFileSync(feed, '{"app":"Claude","active":true,"clicks":1}\n'); segments.onResponse("claude", "live", "ok", L + 50);
    const live = () => segments.finished().claude.find((x) => x.UTC_time === new Date(L).toISOString());
    check("an export right after a message has the time in the app, copies and switches", await until(() => { const x = live(); return x.total_time > 0 && x.copy_per_sixty === 0 && x.tab_switch_per_ten === 0; }), JSON.stringify(live()).slice(0, 300));
  }
  type();
  check("typing is recorded", await until(() => /"kind":"keys".*"count":4/.test(saved())), saved());
  const set = (k, v) => store.updateSettings((s) => { s.settings[k] = v; });
  for (const [k, off] of [["researchMetrics", false], ["trackActivity", false], ["paused", true]]) {
    set(k, off); await sleep(300); const n = saved().length; type(); await sleep(300);
    check(`${k} ${off}: no input recorded`, saved().length === n); set(k, !off); await sleep(200);
  }
  first.stdin.end(); await sleep(200); old.kill();
  check("no text in any metrics file", !/SECRET|Notes/.test(fs.readdirSync(path.join(dir, "metrics")).map((f) => fs.readFileSync(path.join(dir, "metrics", f), "utf8")).join("")));
  store.deleteAll();
  check("delete removes the input records", !fs.existsSync(path.join(dir, "metrics")));
  fs.rmSync(dir, { recursive: true, force: true });
})();
