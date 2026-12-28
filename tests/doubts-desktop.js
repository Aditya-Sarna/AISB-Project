// Doubts, desktop side: ways each detailed metric could be wrong in the plugins, with the right answer known beforehand.
// Part 1 sends real hook events for every app. Part 2 feeds the macOS watcher and Claude's message box. Part 3 checks what
// is worked out from stored rows, in the plugins' and the browser's copy of the definitions. DOUBTS_CSV=<file> saves the
// log; PLUGIN=<folder> tests another version.
const { check, tmp, ROOT } = require("./helpers"), fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const HOME = process.env.PLUGIN || ROOT, dir = (process.env.SOVEREIGN_DIR = tmp()), at = (f) => path.join(HOME, "servers", f);
const M = require(at("sovereign-measures")), store = require(at("sovereign-store")), segments = require(at("sovereign-segments")), { recorder, addInput, cleanInput } = require(at("sovereign-input")), { ofReply, copied } = require(at("sovereign-copied"));
store.updateSettings((s) => { Object.assign(s.settings, { researchMetrics: true, trackActivity: true, trackCopies: true }); });
const log = [], near = { copy_rate: 0.011, pasted_retention: 0.002, type_speed_actual: 0.05, implied_reading_rate: 0.1, edit_time: 0.05 };
function say(platform, metric, why, want, row) {
  const wrong = [];
  for (const [m, known] of Object.entries(want)) {
    const [k, sub] = m.split("."), got = sub ? row?.[k]?.[sub] : row?.[k], ok = typeof known === "number" && typeof got === "number" ? Math.abs(got - known) <= (near[m] ?? 1e-9) : got === known;
    log.push({ platform, metric: m, doubt: why, known, recorded: got ?? "", ok });
    if (!ok) wrong.push(`${m} known ${known} recorded ${got}`);
  }
  check(`${platform} ${metric}: ${why}`, !wrong.length, wrong.join("; "));
}

// ---------- 1. every app, through its real hook ----------
const APPS = {
  claude: { prompt: (s, p) => ({ hook_event_name: "UserPromptSubmit", session_id: s, prompt: p }), reply: (s, r, again) => [{ hook_event_name: "Stop", session_id: s, last_assistant_message: r, stop_hook_active: again }] },
  chatgpt: { prompt: (s, p) => ({ hook_event_name: "UserPromptSubmit", session_id: s, prompt: p }), reply: (s, r, again) => [{ hook_event_name: "Stop", session_id: s, last_assistant_message: r, stop_hook_active: again }] },
  gemini: { prompt: (s, p) => ({ hook_event_name: "BeforeAgent", session_id: s, prompt: p }), reply: (s, r) => [{ hook_event_name: "AfterAgent", session_id: s, prompt_response: r }], once: true },
  cursor: { prompt: (s, p) => ({ hook_event_name: "beforeSubmitPrompt", conversation_id: s, prompt: p }), reply: (s, r, again) => [{ hook_event_name: "afterAgentResponse", conversation_id: s, text: r }, { hook_event_name: "stop", conversation_id: s, status: "completed", loop_count: again ? 1 : 0 }] },
  antigravity: { prompt: (s, p) => ({ hookEventName: "PreInvocation", conversationId: s, lastUserInput: p, invocationNum: 0 }), reply: (s, r, again) => [{ hookEventName: "Stop", conversationId: s, fullyIdle: true, terminationReason: "NO_TOOL_CALL", continuationActive: !!again }], silent: true },
};
const fire = (app, j) => spawnSync(process.execPath, [path.join(HOME, "hooks", "prompt-reminder.js"), app], { input: JSON.stringify(j), env: process.env, encoding: "utf8" });
const TEXT = [
  ["user_text_length", "an emoji could count as two characters", "hi 👍", { user_text_length: 4 }],
  ["caps_count_row", "accents typed as separate marks could cut a run of capitals", "CAFE\u0301S now", { caps_count_row: 5, user_text_length: 9 }],
  ["q_mark_count", "a question mark inside a link isn't a question", "see https://a.co/x?b=1 ok?", { q_mark_count: 1 }],
  ["q_mark_count, excl_mark_count", "marks from other keyboards and emoji could be missed", "really？ yes❓ no！ wow❗ ‼", { q_mark_count: 2, excl_mark_count: 4 }],
  ["excl_mark_count", "!= in code isn't an exclamation", "why is a != b! ok", { excl_mark_count: 1 }],
];
const REPLIES = [
  ["ai_text_length", "Markdown marks aren't seen by the reader", "# Title\n\nHere is **bold**, *it* and [a link](https://x.y/z).\n\n- one\n- two\n\n> said\n\n| a | b |\n|---|---|\n| c | d |", { ai_text_length: 5 + 28 + 6 + 4 + 4, link_present: true, output_modality: "text" }],
  ["ai_text_length, output_modality", "code: its marks aren't text, its lines are", "```js\nlet a = 1;\nlet b = 2;\n```", { ai_text_length: 21, output_modality: "code" }],
  ["ai_text_length", "a [sov:43] line from the user's own instruction could count", "👍 twelve chars\n\n[sov:43]", { ai_text_length: 14, output_modality: "text" }],
  ["link_present", "an address inside code isn't a link in the reply", "Run `curl http://a.co` now", { link_present: false }],
  ["output_modality", "a picture in the reply", "Here:\n\n![a cat](https://x.y/cat.png)", { output_modality: "mixed" }],
  // second round
  ["ai_text_length", "stars, underscores and code words that aren't Markdown", "2 * 3 * 4 uses snake_case_name and `a*b*c` ok", { ai_text_length: 43 }],
  ["ai_text_length", "numbered and nested lists, a task list, a line, bold inside", "1. **one**\n2. two\n   - three\n- [x] four\n\n---\n\nsoft\nwrap", { ai_text_length: 3 + 3 + 5 + 4 + 9, output_modality: "text" }],
  ["output_modality, ai_text_length", "code that was cut off before its end mark; ~~~ marks", "~~~\nabc\n~~~\n\n```py\nx = 1", { ai_text_length: 8, output_modality: "code" }],
  ["link_present", "a link given as plain text", "See https://a.co/b_c_d.", { link_present: true, ai_text_length: 23 }],
];
for (const [app, a] of Object.entries(APPS)) {
  const last = () => segments.finished()[app]?.at(-1);
  TEXT.forEach(([metric, why, text, want], i) => { fire(app, a.prompt(`${app}-t${i}`, text)); say(app, metric, why, want, last()); });
  if (a.silent) { fire(app, a.prompt("quiet", "ask")); a.reply("quiet", "x").forEach((j) => fire(app, j)); say(app, "ai_text_length", "this app doesn't give the reply's text: empty, not zero", { ai_text_length: null, link_present: null, ai_message_count: last().ai_message_count > 0 ? last().ai_message_count : "a count" }, last()); }
  else REPLIES.forEach(([metric, why, text, want], i) => { fire(app, a.prompt(`${app}-r${i}`, `ask ${i}`)); a.reply(`${app}-r${i}`, text).forEach((j) => fire(app, j)); say(app, metric, why, want, last()); });
  // The first reply has no label, so Sovereign asks once more; that second, short turn isn't the reply.
  if (!a.once) {
    const s = `${app}-again`; fire(app, a.prompt(s, "ask me")); const asked = a.reply(s, "The real answer.").map((j) => fire(app, j).stdout).join(""), one = last();
    a.reply(s, "ok", true).forEach((j) => fire(app, j)); const two = last();
    say(app, "generation_time, ai_text_length", "the extra turn that asks for a missing label could replace the real reply", { asked: true, generation_time: one.generation_time, ai_text_length: a.silent ? null : 16 }, { ...two, asked: /Sovereign: a label is missing/.test(asked) });
    fire(app, a.prompt(s, "and then")); a.reply(s, "Next one.").forEach((j) => fire(app, j));
    say(app, "ai_text_length, ai_message_count", "the message after that must be measured again", { ai_text_length: a.silent ? null : 9, ai_message_count: two.ai_message_count + 1 }, last());
  }
  const s = `${app}-f`; fire(app, a.prompt(s, "one")); const first = last(); a.reply(s, "ok").forEach((j) => fire(app, j)); fire(app, a.prompt(s, "two"));
  say(app, "followup_flag", "first and second message of a chat", { first: false, followup_flag: true }, { ...last(), first: first.followup_flag });
}
{ // Cursor reports a reply in parts, one after each round of tools
  const s = "cursor-parts"; fire("cursor", APPS.cursor.prompt(s, "do it"));
  for (const t of ["First I look.", "```\nls\n```", "Done, see https://a.co."]) fire("cursor", { hook_event_name: "afterAgentResponse", conversation_id: s, text: t });
  say("cursor", "ai_text_length, output_modality", "a reply that comes in parts could keep only the last one", { ai_text_length: 13 + 2 + 23, output_modality: "mixed", link_present: true, ai_message_count: segments.finished().cursor.at(-2).ai_message_count + 1 }, segments.finished().cursor.at(-1));
}
{
  const T = Date.now() - 5 * 3600e3; segments.onPrompt("claude", "gap", "one", T); segments.onResponse("claude", "gap", "ok", T + 5000); segments.onPrompt("claude", "gap", "two", T + 2 * 3600e3);
  const r = segments.finished().claude.find((x) => x.UTC_time === new Date(T + 2 * 3600e3).toISOString());
  say("claude", "followup_flag", "the same chat after a long break is still the same chat", { followup_flag: true }, r);
  segments.onPrompt("claude", "stop", "one", T + 3 * 3600e3); segments.onPrompt("claude", "stop", "two", T + 3 * 3600e3 + 9000);
  say("claude", "followup_flag", "after a reply that was stopped", { followup_flag: true }, segments.finished().claude.find((x) => x.UTC_time === new Date(T + 3 * 3600e3 + 9000).toISOString()));
  segments.onPrompt("claude", "crlf", '<pasted_content id="a">\r\none\r\ntwo\r\n</pasted_content id="a">', T + 4 * 3600e3);
  say("claude", "paste_length", "Windows line ends could make a paste longer", { paste_length: 7, pasted_length: 7 }, segments.finished().claude.find((x) => x.UTC_time === new Date(T + 4 * 3600e3).toISOString()));
}

// ---------- 2. the macOS watcher and Claude's message box ----------
(async () => {
  const { newDraft, edit, finish } = await import(require("url").pathToFileURL(path.join(HOME, "hooks", "draft.mjs")));
  const T = new Date(2026, 5, 10, 12).getTime(), t = (s) => T + s * 1000, R = (kind, a, b, x = {}) => ({ kind, app: "Claude", ts: t(a), ...(b === undefined ? {} : { end: t(b) }), ...x });
  const row = (n, s, x) => ({ ...M.startFields(t(s)), segment_id: n, session_id: 1, ...x }), DESK = "desktop (macOS)";
  const base = [row(1, 10, { response_end: t(20), ai_text_length: 1000 }), row(2, 200, { response_end: t(210), ai_text_length: 10 })], on = [R("on", -1, undefined, { app: "", count: 1 }), R("front", 0, 300)];
  const out = (rows, ...x) => M.deriveRows(addInput(rows, [...on, ...x].map(cleanInput).filter(Boolean)));
  // typing, seen twice a second
  const got = [], rec = recorder((r) => got.push(r)), see = (s, keys) => rec.line({ app: "Claude", active: true, keys, keyAgo: 0 }, true, t(s));
  see(100, 3); see(100.5, 3); see(101, 3); see(101.5, 3); rec.stop(t(104));
  say(DESK, "type_speed_actual", "the keys before the first look have no time of their own", { type_speed_actual: 6 }, out(base, ...got.filter((x) => x.kind === "keys"))[1]);
  const share = (from, len) => R("copied", from, undefined, { count: len * 1000, share: len, from: 0, code: false });
  say(DESK, "copy_rate", "copying the same half twice isn't copying all of it", { copy_length: 1000, copy_rate: 0.5 }, out(base, share(30, 0.5), share(40, 0.5))[0]);
  say(DESK, "copy_rate", "two different parts add up", { copy_rate: 0.6 }, out(base, { ...share(30, 0.3), from: 0 }, { ...share(40, 0.3), from: 0.5 })[0]);
  { const r = ofReply("bravo", "alpha **bravo** charlie"); say(DESK, "copy_rate", "where in the reply the copy was", { share: 5 / 17, from: 5 / 17 }, r); }
  { const w = [], c = copied({ write: (x) => w.push(x), chats: () => [{ record: 1 }], reply: () => "One two.\n\nThree 👍." }); c.copy("One two.\n\nThree 👍.", "Claude", t(1)); say(DESK, "copy_length", "line breaks between paragraphs and emoji", { count: 16, share: 1 }, w[0]); }
  const box = (steps, sent, end = 190) => { const d = newDraft(); let text = "", caret = 0; const f = { put: (s, x, start = caret, stop = start, key) => { edit(d, { text, cursor: caret, start, end: stop, inputText: x, ...(key ? { key } : {}) }, t(s)); if (x || start !== stop) { text = text.slice(0, start) + x + text.slice(stop); caret = start + x.length; } else caret = start; }, type: (s, x, gap = 0.2) => [...x].forEach((c, i) => f.put(s + i * gap, c, caret, caret, c)), text: () => text }; steps(f); return finish(d, sent ?? text, t(end)); };
  const with1 = (d) => out(base, { kind: "draft", app: "Claude", ...d, ts: t(199.5) })[1];
  say("claude", "type_speed_actual", "short messages: the first key takes no time", { type_speed_actual: 5 }, with1(box((b) => b.type(150, "short"))));
  say("claude", "typing_cursor", "looking around without changing anything isn't editing", { typing_cursor: false }, with1(box((b) => { b.type(150, "hello"); b.put(152, "", 2); })));
  say("claude", "typing_cursor", "going back and changing something is", { typing_cursor: true }, with1(box((b) => { b.type(150, "hello"); b.put(152, "", 2); b.put(153, "x", 2, 2, "x"); })));
  say("claude", "edit_time", "an empty box after a deleted draft isn't writing time", { edit_time: 50 - 28, typing_cursor: false }, with1(box((b) => { b.type(150, "wrong"); b.put(152, "", 0, 5, "backspace"); b.type(180, "right"); })));
  const wrong = "alpha beta gamma delta epsilon zeta", right = "one two three four five six seven";
  say("claude", "pasted_length, pasted_retention", "a paste that was deleted, then another", { paste_length: right.length, pasted_length: right.length, pasted_retention: 1 }, with1(box((b) => { b.put(150, wrong); b.put(151, "", 0, wrong.length, "backspace"); b.put(153, right); })));
  say("claude", "pasted_length, pasted_retention", "a paste replaced by another", { pasted_length: right.length, pasted_retention: 1 }, with1(box((b) => { b.put(150, wrong); b.put(153, right, 0, wrong.length); })));
  say("claude", "pasted_length, pasted_retention", "a paste cut out again, with other text left in the box", { pasted_length: right.length, pasted_retention: 1 }, with1(box((b) => { b.type(140, "note: "); b.put(150, wrong); b.put(151, "", 6, 6 + wrong.length, "backspace"); b.put(153, right); })));
  say("claude", "pasted_retention", "part of a paste changed", { pasted_length: right.length, pasted_retention: 6 / 7 }, with1(box((b) => b.put(150, right), right.replace("seven", "eight"))));
  { // copies and pastes together, through the stored files
    const L = Date.now() - 600e3; segments.onPrompt("claude", "cp", "one", L); segments.onResponse("claude", "cp", "ok", L + 1000); segments.onPrompt("claude", "cp", "two", L + 60e3);
    segments.logInput({ kind: "front", app: "Claude", ts: L, end: L + 60e3 }); store.append("claude", { type: "copy", app: "Claude", ts: L + 30e3 });
    const d = newDraft(); edit(d, { text: "", cursor: 0, start: 0, end: 0, inputText: right }, L + 33e3); segments.logInput({ ...finish(d, right, L + 60e3), kind: "draft", app: "Claude" });
    const r = segments.finished().claude.find((x) => x.UTC_time === new Date(L).toISOString());
    say("claude", "copy_per_ten, copy_per_sixty", "a paste isn't a copy", { copy_per_ten: 1, copy_per_sixty: 1 }, r);
  }

  // ---------- 3. worked out from stored rows: one definition, two copies ----------
  const web = await import(require("url").pathToFileURL(path.join(HOME, "extension", "lib", "measures.js")));
  for (const [who, X] of [["desktop", M], ["browser", web]]) {
    const start = (ts, b) => X.startFields(ts, b), rows = (list) => X.deriveRows(list), D = (...a) => new Date(...a).getTime(), q = (n, s, x = {}, session = 1) => ({ ts: t(s), last_ts: t(s), segment_id: n, session_id: session, ...x });
    say(who, "is_late_night", "the edges of the night", { a: true, b: false, c: true, d: false }, { a: start(D(2026, 0, 5, 4, 59, 59)).is_late_night, b: start(D(2026, 0, 5, 5)).is_late_night, c: start(D(2026, 0, 5)).is_late_night, d: start(D(2026, 0, 4, 23, 59, 59)).is_late_night });
    say(who, "local_day", "the day is the user's, not UTC's; a new year", { a: "2027-01-01 Fri", b: "2026-12-31 Thu" }, { a: start(D(2027, 0, 1, 0, 30)).local_day, b: start(D(2026, 11, 31, 23, 30)).local_day });
    say(who, "local_time_zone, UTC_time", "zone name and UTC", { local_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, UTC_time: "2026-06-10T00:00:00.000Z" }, { ...start(0), UTC_time: rows([{ ...q(1, 0), ts: Date.UTC(2026, 5, 10) }])[0].UTC_time });
    const b4 = { segment_id: 4, session_id: 2, last_ts: t(0) };
    say(who, "session_id, segment_id", "a break of exactly 30 minutes, and just over", { a: 2, b: 3, segment_id: 5 }, { a: start(t(1800), b4).session_id, b: start(t(1800) + 1, b4).session_id, segment_id: start(t(1), b4).segment_id });
    const day = rows([q(1, 0, { response_end: t(5), last_ts: t(50), visible_s: 20 }), q(2, 60, { response_end: t(70), last_ts: t(3599), visible_s: 30 }), q(3, 3600, { response_end: t(3610), last_ts: t(3700) }), q(4, 9000, {}, 2)]);
    say(who, "session_length, break_timer_due, total_time", "one second under an hour, then over; another session starts at zero", { a: 3599, a2: false, b: 3700, b2: true, c: 0, t: 50, u: null }, { a: day[1].session_length, a2: day[1].break_timer_due, b: day[2].session_length, b2: day[2].break_timer_due, c: day[3].session_length, t: day[2].total_time, u: day[3].total_time });
    say(who, "user_message_count, ai_message_count, first_message_time", "counts start again in a new session; no reply yet is empty, not zero", { a: 3, b: 3, c: 1, d: null, e: new Date(t(9000)).toISOString() }, { a: day[2].user_message_count, b: day[2].ai_message_count, c: day[3].user_message_count, d: day[3].ai_message_count, e: day[3].first_message_time });
    const gaps = rows([q(1, 0, { response_end: t(10) }), q(2, 20, { response_end: t(30) }), q(3, 60, { response_end: t(70) }), q(4, 90, { response_end: t(100) }), q(5, 95), q(6, 7000, { response_end: t(7001) }, 2)]);
    say(who, "response_to_next_prompt, response_time_median", "odd and even numbers of gaps, a message sent before the reply was done, and the last one", { g1: 10, m1: null, m2: 10, m3: 20, m4: 20, g4: null, g5: null, g6: null }, { g1: gaps[0].response_to_next_prompt, m1: gaps[0].response_time_median, m2: gaps[1].response_time_median, m3: gaps[2].response_time_median, m4: gaps[3].response_time_median, g4: gaps[3].response_to_next_prompt, g5: gaps[4].response_to_next_prompt, g6: gaps[5].response_to_next_prompt });
    const typed = rows([q(1, 0, { typed_chars: 10, typing_s: 2 }), q(2, 10, { typed_chars: 0, typing_s: 0 }), q(3, 20, { typed_chars: 30, typing_s: 3 })]);
    say(who, "type_speed_actual, type_speed_general", "a message with nothing typed; the average weighs long texts more", { a: 5, b: null, c: 10, g: 8 }, { a: typed[0].type_speed_actual, b: typed[1].type_speed_actual, c: typed[2].type_speed_actual, g: typed[2].type_speed_general });
    const hit = { copy_length: 90, copied_here: 90, ai_text_length: 100, read_s: 1, response_end: t(1), link_present: true, link_opened: false }, pts = rows([...Array.from({ length: 11 }, (_, i) => q(i + 1, i * 10, hit)), q(12, 5000, {}, 2)]);
    say(who, "indicator_fired, segment_points, S, window_size_N, threshold_T", "copied fast, nearly all, link not opened: 2 + 1 + 1; S covers ten messages and starts again", { "indicator_fired.fast_copy": true, "indicator_fired.bulk_copy": true, "indicator_fired.link_unchecked": true, "indicator_fired.link_checked": false, segment_points: 4, S: 40, window_size_N: 10, threshold_T: 8, next: 0 }, { ...pts[10], next: pts[11].S });
    const lex = { english: { affect: { happy: ["joy", "positive"], sad: ["sadness", "negative"] }, vad: { happy: [0.8, 0.5, 0.1], sad: [-0.6, -0.4, 0] } }, spanish: { affect: { feliz: ["joy", "positive"] } } };
    const w = X.textStats("Happy, HAPPY and sad today", lex);
    say(who, "word_match, unmatched_token_share, vad_mean, vad_polar_counts", "capitals, repeats and commas", { "word_match.joy": 2, "word_match.sadness": 1, "word_match.anger": 0, unmatched_token_share: 2 / 5, "vad_polar_counts.valence_high": 2, "vad_polar_counts.valence_low": 1, "vad_polar_counts.dominance_high": 0, lexicon_language: "english", mean: 1 / 3 }, { ...w, mean: Math.round(w.vad_mean.valence * 1e9) / 1e9 === Math.round(1e9 / 3) / 1e9 ? 1 / 3 : w.vad_mean.valence });
    say(who, "lexicon_language", "the language with the most known words; none known", { a: "spanish", b: undefined, c: 1 }, { a: X.textStats("estoy feliz", lex).lexicon_language, b: X.textStats("nothing here", lex).lexicon_language, c: X.textStats("nothing here", lex).unmatched_token_share });
    const only = rows([q(1, 0, { regenerate_count: 0, has_attachment: false })])[0];
    say(who, "all", "not measured must be empty, never zero", { copy_rate: null, type_speed_actual: null, total_time: null, implied_reading_rate: null, ai_text_length: null, regenerate_count: 0, has_attachment: false }, only);
  }
  console.log(`desktop: ${log.filter((l) => l.ok).length} of ${log.length} values right`);
  if (process.env.DOUBTS_CSV) fs.writeFileSync(process.env.DOUBTS_CSV, "platform,metric,why it could be wrong,known,recorded,right\n" + log.map((l) => [l.platform, l.metric, `"${l.doubt.replaceAll('"', '""')}"`, l.known, l.recorded, l.ok ? "yes" : "NO"].join(",")).join("\n") + "\n");
  fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
