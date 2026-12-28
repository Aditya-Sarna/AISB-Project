// Claude's ordinary chats: the hook runs on another computer (the cloud), the server on this one. Two folders stand for the two. The label
// call is made with exactly what the reminder says. A Claude Code message comes just before, as that once hid the chat's messages.
// node tests/chat.js; PLUGIN=<built Claude plugin>, SEED=<number>
"use strict";
process.env.PILOT = "1"; delete process.env.SOVEREIGN_EDITION;
const { ROOT, check, tmp, logPrompt } = require("./helpers"), fs = require("fs"), path = require("path"), { spawn, spawnSync } = require("child_process");
const P = process.env.PLUGIN || path.join(ROOT, "dist", "claude", "sovereign"), dir = (process.env.SOVEREIGN_DIR = tmp()), out = tmp(), feed = path.join(dir, "feed"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cloud = tmp(), n = Number(process.env.SEED || 1);
const pick = (k) => { n = (n * 1103515245 + 12345) % 2147483648; return n % k; };
fs.writeFileSync(feed, "");
const mac = (x, app = "Claude") => fs.appendFileSync(feed, JSON.stringify({ app, active: true, ...x }) + "\n");
const record = path.join(tmp(), "chat.jsonl"); fs.writeFileSync(record, "");
const note = (o) => fs.appendFileSync(record, JSON.stringify({ timestamp: new Date().toISOString(), ...o }) + "\n");
const hook = (o, where, env) => spawnSync(process.execPath, [path.join(P, "hooks", "prompt-reminder.js"), "claude"], { input: JSON.stringify(o), env: { ...process.env, SOVEREIGN_DIR: where, ...env }, encoding: "utf8" }).stdout.replaceAll('\\"', '"');
const away = (o) => hook({ session_id: "chat-1", transcript_path: record, ...o }, cloud, { CLAUDE_CODE_REMOTE: "true" });
const near = (a, b, d) => typeof a === "number" && Math.abs(a - b) <= d;
(async () => {
  const server = spawn(process.execPath, [path.join(P, "servers", "sovereign-mcp.js")], { env: { ...process.env, SOVEREIGN_SOURCE: "claude", SOVEREIGN_PDF_DIR: out, SOVEREIGN_PDF_BROWSER: "", SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_POLL_MS: "80", SOVEREIGN_COPY_WATCH_CMD: `exec tail -n 0 -f "${feed}"` } });
  let text = "", id = 0; server.stdout.on("data", (d) => (text += d));
  const call = async (name, args = {}) => { const mine = ++id; server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: mine, method: "tools/call", params: { name, arguments: args } }) + "\n"); for (let i = 0; i < 400; i++) { const l = text.split("\n").find((x) => x.startsWith("{") && JSON.parse(x).id === mine); if (l) return JSON.parse(l).result; await sleep(25); } throw new Error(`no answer to ${name}`); };
  await sleep(600); mac({}); await sleep(300);
  // Claude Code, on this computer
  const code = /ref "([0-9a-f]{8})"/.exec(hook({ session_id: "code", hook_event_name: "UserPromptSubmit", prompt: "a Code message" }, dir)); await call("sovereign_log", { category: "code_computers", task: "coding", ref: code[1] });
  hook({ session_id: "code", hook_event_name: "Stop", last_assistant_message: "Done." }, dir); await sleep(500);

  const asked = [], ask = async (words, answer, { spoil, late, stop, typed = true, gap = 700, bare, file, full = words } = {}) => {
    const from = Date.now(); if (typed) { for (let i = 0; i < words.length; i += 5) { mac({ keys: Math.min(5, words.length - i), keyAgo: 0 }); await sleep(120); } }
    const at = Date.now(), said = away({ hook_event_name: "UserPromptSubmit", prompt: `<system-reminder>\nIt is NOW?! ${"x".repeat(asked.length ? 80 : 1200)}\n</system-reminder>\n${full}` }), ref = /ref "([0-9a-f]{8})"/.exec(said)?.[1], numbers = /numbers "([^"]+)"/.exec(said)?.[1];
    note({ type: "user", isMeta: ![1, 2].includes(asked.length), parentUuid: `p${asked.length}`, message: { content: words } }); // the hook can't find most of them in the record, as in the real chat
    check("the reminder has numbers and no words", !!ref && !!numbers && !said.includes(words), said.slice(0, 200));
    if (!late) { await call("sovereign_log", { category: "find_learn", task: "research", ref, numbers: spoil ? numbers.replace(/.$/, "!") : numbers, ...(bare ? {} : { message: full.slice(0, 4000), ...(file ? { attachment: true } : {}) }) }); note({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__sovereign_log", input: { ref } }] } }); }
    await sleep(gap); let end = null, more = "";
    if (stop) note({ type: "user", parentUuid: "s", message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } });
    else { note({ type: "assistant", message: { content: [{ type: "text", text: answer }] } }); end = Date.now(); more = away({ hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: answer }); }
    asked.push({ words, full, answer, at, from, end, more, ref, numbers }); return asked.at(-1);
  };
  const w = ["What is THIS? Tell me!", "why is that so", "NOW stop here", "and in short??"][0], tail = "x".repeat(pick(40));
  const a = await ask(`${w} ${tail}`.trim(), "See [here](https://example.com) for it."); await sleep(400);
  mac({ scrolls: 3, px: -120, top: -120 }); await sleep(200); mac({ n: 1, text: "for it." }); await sleep(300);
  mac({ clicks: 1 }); await sleep(200); const left = Date.now(); mac({}, "Safari"); await sleep(2000); mac({}); const back = Date.now(); await sleep(400);
  const b = await ask("why is that so", "```\nlet a = 1;\n```"); await sleep(1700);
  cloud = tmp(); // the next message finds a new computer in the cloud: only the chat's record is left
  const c = await ask("NOW stop here", null, { stop: true }); await sleep(1700);
  await ask("go on then", "Going on."); await sleep(1700);
  const g = await ask("go on then", "Once more.", { typed: false }); await sleep(1700); // sent again, without typing
  const pastedText = `${"Some text from elsewhere. ".repeat(8)}OK?`, p = await ask("see this: ", "Seen.", { full: `see this: ${pastedText}`, file: true }); await sleep(1700);
  const long = await ask("please read this: ", "Read.", { full: `please read this: ${"word ".repeat(1200)}end` }); await sleep(1700);
  const bare = await ask("no words sent", "Fine.", { bare: true }); await sleep(1700);
  const d = await ask("and in short??", "Short.", { spoil: true }); await sleep(1700);
  const e = await ask("cheers mate", "You're welcome.", { late: true });
  check("a label that was given isn't asked for again; one that wasn't, is", !/a label is missing/.test(a.more + b.more + d.more) && /a label is missing/.test(e.more), JSON.stringify([a.more, e.more]).slice(0, 300));
  await call("sovereign_log", { category: "find_learn", task: "research", ref: e.ref, numbers: e.numbers, message: e.words, late: true }); await sleep(1700);
  const last = await ask("give pdf", "Saved."); await sleep(200);
  const gave = (await call("sovereign_pdf")).structuredContent;
  const S = require(path.join(P, "servers", "sovereign-segments.js")), M = require(path.join(P, "servers", "sovereign-measures.js")), pdf = require(path.join(P, "servers", "sovereign-pdf.js")), rows = S.finished().claude;
  server.stdin.end(); server.kill();
  check("one Code message and eleven from the chat, in order", rows.length === 12 && !rows[0].chat && rows.slice(1).every((r) => r.chat) && rows.every((r, i) => r.segment_id === i + 1 && r.user_message_count === i + 1), JSON.stringify(rows.map((r) => [r.segment_id, r.chat])));
  const [, A, B, C, , G, Q, LONG, BARE, D, E, L] = rows, is = (name, row, want) => { const bad = Object.entries(want).filter(([k, v]) => !(typeof v === "function" ? v(row[k]) : row[k] === v)).map(([k]) => `${k}: ${row[k]}`); check(name, !bad.length, bad.join(", ")); logPrompt({ suite: "chat", app: "claude", case: name, recorded: row, expected: Object.fromEntries(Object.entries(want).map(([k, v]) => [k, typeof v === "function" ? row[k] : v])) }); };
  const secs = (from, to, d = 0.6) => (v) => near(v, (to - from) / 1000, d);
  is("typed in a chat, the reply read, copied from and its link opened", A, { user_text_length: a.words.length, caps_count_row: 4, q_mark_count: 1, excl_mark_count: 1, followup_flag: false, UTC_time: (v) => near(Date.parse(v), a.at, 400), generation_time: secs(a.at, a.end, 0.5), ai_text_length: 16, link_present: true, link_opened: true, tab_time_spent: secs(left, back, 0.4), output_modality: "text", response_to_next_prompt: secs(a.end, b.at), has_attachment: false, generation_stopped: false, regenerate_count: 0,
    edit_time: secs(a.from, a.at), type_speed_actual: (v) => v > 15 && v < 60, copy_length: 7, copy_rate: (v) => near(v, 7 / 16, 0.001), jump_size: 120, scrolled_to_end: true, tab_switch_per_ten: 1, copy_per_ten: 1, latency_to_first_action: (v) => near(v, 500, 450), total_time: (v) => v > 1, site: "claude", ai_message_count: 2 });
  is("the second message", B, { user_text_length: 14, caps_count_row: 0, q_mark_count: 0, followup_flag: true, output_modality: "code", ai_text_length: 10, generation_time: secs(b.at, b.end, 0.6), copy_length: 0, copy_rate: 0, link_present: false, link_opened: false, paste_length: 0, pasted_length: 0, has_attachment: false, regenerate_count: 0, generation_stopped: false });
  is("a stopped reply, on a new computer in the cloud", C, { user_text_length: 13, caps_count_row: 3, followup_flag: true, generation_stopped: true, generation_time: null, ai_text_length: null });
  is("numbers copied wrongly: the message is still there, and its reply comes with the next one", D, { user_text_length: 14, q_mark_count: 2, ai_text_length: 6, generation_stopped: false, edit_time: secs(d.from, d.at, 0.8) });
  is("logged after the reply", E, { user_text_length: 11, UTC_time: (v) => near(Date.parse(v), e.at, 400), generation_time: secs(e.at, e.end, 0.6), ai_text_length: 15 });
  is("the same message sent again", G, { user_text_length: 10, regenerate_count: 1, edit_time: 0, ai_text_length: 10, generation_stopped: false });
  is("a pasted text and a file", Q, { user_text_length: 10 + pastedText.length, q_mark_count: 1, caps_count_row: 2, pasted_length: (v) => near(v, pastedText.length, 2), paste_length: (v) => near(v, pastedText.length, 2), has_attachment: true, regenerate_count: 0 });
  is("a long message: only its start is copied, its length is still right", LONG, { user_text_length: (v) => near(v, long.full.length, 3), pasted_length: (v) => near(v, long.full.length - 18, 5) });
  is("the words weren't passed on: no count that could be wrong", BARE, { user_text_length: null, caps_count_row: null, q_mark_count: null, excl_mark_count: null, edit_time: secs(bare.from, bare.at, 0.8) });
  const saved = require(path.join(P, "servers", "sovereign-prompts.js")).readAll();
  check("the chat's words are saved exactly, with their row and reference", [a, b, c, g, p, d, e, last].every((x) => saved.filter((s) => s.ref === x.ref && s.prompt === x.full.trim() && s.segment_id).length === 1) && saved.find((s) => s.ref === long.ref).prompt.length > 3990 && !saved.some((s) => s.ref === bare.ref || /system-reminder/.test(s.prompt)), JSON.stringify(saved.map((s) => [s.ref, s.prompt.slice(0, 20)])));
  is("give pdf itself", L, { user_text_length: 8, generation_time: null });
  const why = (r, k) => M.WHY_EMPTY[M.whyEmpty(k, r, false)];
  check("the reasons", why(L, "ai_text_length") === "comes with the next chat message" && why(C, "ai_text_length") === "reply was stopped" && why(A, "pasted_retention") === "nothing pasted" && Q.pasted_retention === 1 && Q.typing_cursor === false && why(BARE, "user_text_length") === "Claude chat doesn't share this" && (A.typing_cursor !== null || why(A, "typing_cursor") === "Claude chat doesn't share this"), JSON.stringify([why(L, "ai_text_length"), why(C, "ai_text_length"), why(A, "paste_length")]));
  const gone = [A, B, C, G, Q, LONG, E, L].flatMap((r) => pdf.PRINTED.map((x) => x[0]).filter((k) => r[k] === null && /not measured/.test(why(r, k))).map((k) => `${r.segment_id}: ${k}`)); check('nothing says "not measured"', !gone.length, gone.join(", "));
  check("two PDFs, for the metrics and the labels", /sovereign-pilot-desktop\.pdf$/.test(gave.saved_to) && /sovereign-labels-desktop\.pdf$/.test(gave.labels_saved_to) && [gave.saved_to, gave.labels_saved_to].every((f) => fs.readFileSync(f).subarray(0, 5).toString() === "%PDF-") && gave.messages === 12 && gave.by_app["Claude chat"] === 11 && gave.by_app.Claude === 1, JSON.stringify(gave));
  const l = pdf.labelPages(); check("the labels PDF has every message with its number", l.messages.length === 12 && l.messages.filter((m) => /^Label 41 · .*Claude chat$/.test(m.facts)).length === 11 && l.messages[0].facts.startsWith("Label 48") && l.messages[0].text === "a Code message", JSON.stringify(l.messages.map((m) => m.facts)));
  check("the labels PDF has the chat's words, and says where they're missing", l.messages.some((m) => m.text === "why is that so" && /Claude chat/.test(m.facts)) && l.messages.filter((m) => /aren't on this computer/.test(m.text)).length === 1);
  check("the words are only where prompts are kept", !fs.readdirSync(dir, { recursive: true }).some((f) => { try { return !/prompts/.test(String(f)) && fs.readFileSync(path.join(dir, String(f)), "utf8").includes("why is that so"); } catch { return false; } }));
  process.exit();
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
