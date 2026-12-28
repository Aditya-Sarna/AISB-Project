// The built plugin as a whole, the way an app runs it: its hooks and its server as separate processes, the message box hook, a stand-in
// for macOS, and an export right after the last reply. state.json has lost the pilot's settings, as an older Sovereign can cause.
// Every printed metric is checked against what was done here. node tests/whole.js <claude|chatgpt|cursor|antigravity>; PLUGIN=<built Claude plugin>
"use strict";
process.env.PILOT = "1"; delete process.env.SOVEREIGN_EDITION;
const { ROOT, check, tmp, logPrompt } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawn, spawnSync } = require("child_process"), { pathToFileURL } = require("url");
const who = process.argv[2] || "claude", P = process.env.PLUGIN || path.join(ROOT, "dist", "claude", "sovereign"), dir = (process.env.SOVEREIGN_DIR = tmp());
const APP = { claude: "Claude", chatgpt: "ChatGPT", cursor: "Grok Build", antigravity: "Antigravity" }[who], isClaude = who === "claude", isCursor = who === "cursor", full = isClaude || isCursor, hasText = who !== "antigravity";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), about = (is, within) => ({ is, within });
fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ version: 2, installedAt: Date.now() - 864e5, settings: { goals: [], nudgesEnabled: false, paused: false, trackCopies: true, trackActivity: true }, snoozed: [] }));
const feed = path.join(dir, "feed"), chat = path.join(dir, "chat.jsonl"); fs.writeFileSync(feed, ""); fs.writeFileSync(chat, "");
const mac = (x, app = APP) => fs.appendFileSync(feed, JSON.stringify({ app, active: true, ...x }) + "\n");
const note = (o) => fs.appendFileSync(chat, JSON.stringify({ timestamp: new Date().toISOString(), ...o }) + "\n");
const hook = (o) => { const r = spawnSync(process.execPath, [path.join(P, "hooks", "prompt-reminder.js"), who], { input: JSON.stringify(o), env: process.env, encoding: "utf8" }); return r.stdout; };
let calls = 0;
const common = { conversation_id: "s", session_id: "s", cursor_version: "3.36.4", transcript_path: chat }, line = (o) => fs.appendFileSync(chat, JSON.stringify(o) + "\n"); let asked = 0; // as the app sends and records it
const prompt = (text, image) => hook(who === "antigravity" ? { conversationId: "s", rootConversationId: "s", hookEventName: "PreInvocation", lastUserInput: text, invocationNum: calls++ ? 1 : 0 }
  : who === "cursor" ? { ...common, hook_event_name: "beforeSubmitPrompt", prompt: text, attachments: image ? [{ type: "file", file_path: "/x/a.pdf" }] : [{ type: "rule", file_path: "/x/r.mdc" }] } : { session_id: "s", hook_event_name: "UserPromptSubmit", prompt: text, ...(isClaude ? { transcript_path: chat } : {}) });
const replied = (text) => { if (who === "antigravity") return hook({ conversationId: "s", rootConversationId: "s", hookEventName: "Stop", fullyIdle: true, terminationReason: "NO_TOOL_CALL" });
  if (isCursor) { line({ role: "assistant", message: { content: [{ type: "text", text: `${text}\n\nI'm done, I think.\n\n` }] } }); line({ type: "turn_ended", status: "success" }); hook({ ...common, hook_event_name: "afterAgentResponse", text }); return hook({ ...common, hook_event_name: "stop", status: "completed", loop_count: 0 }); }
  if (isClaude) note({ type: "assistant", message: { content: [{ type: "text", text }] } });
  return hook({ session_id: "s", hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: text, ...(isClaude ? { transcript_path: chat } : {}) }); };

(async () => {
  // Older servers still running: OLD=<plugin folders, with commas>. Without it, what they do is acted out: take the draft files, and stop late.
  const M_ = path.join(dir, "metrics"), olds = (process.env.OLD || "").split(",").filter(Boolean).map((o) => spawn(process.execPath, [path.join(o, "servers", "sovereign-mcp.js")], { env: { ...process.env, SOVEREIGN_SOURCE: "claude", SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_POLL_MS: "80", SOVEREIGN_COPY_WATCH_CMD: `exec tail -n 0 -f "${feed}"` } }));
  let front = 0; if (olds.length) { await sleep(700); mac({}); front = Date.now(); await sleep(500); }
  const thief = setInterval(() => { try { for (const n of fs.readdirSync(M_)) if (/^draft\.\d+-[a-z0-9]+\.json$/.test(n)) fs.unlinkSync(path.join(M_, n)); } catch { /* not there yet */ } }, 5);
  const server = spawn(process.execPath, [path.join(P, "servers", "sovereign-mcp.js")], { env: { ...process.env, SOVEREIGN_SOURCE: who, SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_POLL_MS: "80", SOVEREIGN_COPY_WATCH_CMD: `exec tail -n 0 -f "${feed}"` } });
  const on = {}; if (isClaude) (await import(pathToFileURL(path.join(P, "hooks", "register.mjs")))).register((n, f) => { on[n] = f; });
  const $ = { plugin: { root: P }, env: { get: async (k) => (k === "SOVEREIGN_DIR" ? dir : undefined) }, clock: { now: async () => Date.now() }, fs: { read: async (p) => fs.readFileSync(p, "utf8"), write: async (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); } } }, next = async (e) => e;
  if (isClaude) await on["session.start"]($, {}, next);
  let box = "", caret = 0;
  const edit = async (inputText, key, end = caret) => { if (isClaude) await on["prompt.edit"]($, { text: box, cursor: caret, start: caret, end, inputText, ...(key ? { key } : {}) }, next); box = box.slice(0, caret) + inputText + box.slice(end); caret += inputText.length; };
  const type = async (s, gap = 100) => { const at = []; let n = 0; for (const c of s) { at.push(Date.now()); await edit(c, c); if (++n % 5 === 0 || n === s.length) { mac({ keys: n % 5 || 5, keyAgo: 0 }); } await sleep(gap); } return at; };
  const paste = async (s) => { const at = Date.now(); await edit(s); mac({ keys: 1, keyAgo: 0 }); await sleep(50); return at; };
  let parent = 0;
  const send = async (text, { boxed = true, image = false, again = false } = {}) => {
    if (!again) parent++;
    if (isClaude) await on["prompt.submit"]($, { text, origin: { kind: "human" } }, next);
    const at = Date.now(); prompt(text, image); if (isCursor) line({ role: "user", message: { content: [{ type: "text", text: `<message_address>t${again ? asked - 1 : asked++}u</message_address>\n<user_query>\n${text}\n</user_query>` }] } }); if (isClaude) note({ type: "user", parentUuid: `p${parent}`, message: { content: [...(image ? [{ type: "image", source: {} }] : []), { type: "text", text }] } });
    if (boxed) { box = ""; caret = 0; } return at;
  };
  await sleep(700); mac({}); await sleep(1500); front ||= Date.now() - 1500;
  { const t = new Date(), f = path.join(M_, `input.${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}.jsonl`); fs.mkdirSync(M_, { recursive: true }); fs.appendFileSync(f, JSON.stringify({ kind: "off", ts: Date.now(), app: "" }) + "\n"); }

  // 1: typed, then a paste. The reply has code and a link; the code is copied, a word too, the link opened for two seconds.
  const pasted = "one two three four five six seven eight nine ten", k1 = await type("Is this OK? HELLO now! ", 80); await paste(pasted);
  const t1 = await send(`Is this OK? HELLO now! ${pasted}`, { image: true }); await sleep(900);
  const R1 = "Use this code.\n```js\nlet total = 1;\n```\nSee [docs](https://example.com/x)."; const e1 = Date.now(); replied(R1); const r1 = Date.now();
  await sleep(1200); const act1 = Date.now(); mac({ scrolls: 5, px: 300, top: 320 }); await sleep(1000); mac({ scrolls: 5, px: -300, top: -300 }); await sleep(1000);
  mac({ n: 1, text: "let total = 1;" }); await sleep(300); mac({ n: 1, text: "docs" }); await sleep(300);
  mac({ clicks: 1 }); await sleep(300); const left = Date.now(); mac({}, "Safari"); await sleep(2000); mac({}); const back = Date.now(); await sleep(800);
  // 2: an answer that was clicked, nothing typed. While the reply comes in, the reader scrolls up and stays there.
  mac({ clicks: 1 }); const t2 = await send("Yes, please do that", { boxed: false }); await sleep(400); mac({ scrolls: 4, px: 500, top: 500 }); await sleep(800);
  const e2 = Date.now(); replied("Done, all of it."); const r2 = Date.now(); await sleep(1500);
  // 3: typed with a cursor move and a paste of which one word is changed; stopped before the reply is done
  const k3 = await type("fix this: ", 90); await paste(pasted); caret = 3; mac({ clicks: 1 }); await sleep(600); await type("x"); await sleep(100);
  const t3 = await send(`fixx this: ${pasted.replace("ten", "TEN!")}`); await sleep(900); if (isClaude) note({ type: "user", parentUuid: "x", message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } }); else if (isCursor) { line({ type: "turn_ended", status: "error", error: "User aborted request" }); hook({ ...common, hook_event_name: "stop", status: "aborted", loop_count: 0 }); } else replied("Half"); const r3 = Date.now(); await sleep(1300);
  // 4: the same again, answered with code only; exported at once by another process
  const k4 = await type("fix this again", 110), t4 = await send("fix this again", { again: true }); await sleep(700);
  const e4 = Date.now(); replied("```\nlet a = 1;\n```"); const r4 = Date.now(); await sleep(1300); mac({ scrolls: 2, px: -10, top: -10 }); const act4 = Date.now(); await sleep(1300);
  const S = require(path.join(P, "servers", "sovereign-segments.js")), M = require(path.join(P, "servers", "sovereign-measures.js")), NOW = Date.now(), rows = S.finished()[who] ?? [];
  server.stdin.end(); server.kill(); clearInterval(thief); for (const o of olds) o.kill();

  const hour = new Date(t1).getHours(), d = new Date(t1), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${d.toLocaleDateString("en", { weekday: "short" })}`;
  const s = (a, b, within = 0.6) => about((b - a) / 1000, within), speed = (k) => { const v = (k.length - 1) / ((k.at(-1) - k[0]) / 1000); return about(v, isClaude ? v * 0.12 : v * 0.35); }, all = (v) => [v, v, v, v];
  const gaps = [t2 - r1, t3 - r2, t4 - r3], half = "(only Claude Code shows it)", none = null;
  const read1 = 37 / ((isClaude || hasText ? t2 - r1 - (back - left) : 1) / 1000);
  const want = {
    user_message_count: [1, 2, 3, 4], session_length: [s(t1, t2, 1.2), s(t1, t3, 1.2), s(t1, t4, 1.2), s(t1, NOW, 1.6)], is_late_night: all(hour < 5), caps_count_row: [5, 1, 3, 0], q_mark_count: [1, 0, 0, 0], excl_mark_count: [1, 0, 1, 0],
    UTC_time: [t1, t2, t3, t4].map((t) => about(t, 400)), first_message_time: all(about(t1, 400)), local_time_zone: all(Intl.DateTimeFormat().resolvedOptions().timeZone), local_day: all(day), segment_id: [1, 2, 3, 4], session_id: all(1), site: all(who),
    followup_flag: [false, true, true, true], user_text_length: [23 + pasted.length, 19, 11 + pasted.length + 1, 14],
    ai_message_count: full ? [1, 2, 2, 3] : [1, 2, 3, 4], generation_time: [s(t1, e1, 0.4), s(t2, e2, 0.4), full ? none : s(t3, r3, 0.4), s(t4, e4, 0.4)],
    response_to_next_prompt: [s(r1, t2), s(r2, t3), full ? none : s(r3, t4), none], response_time_median: [none, about(gaps[0] / 1000, 0.6), about((gaps[0] + gaps[1]) / 2000, 0.6), about((full ? (gaps[0] + gaps[1]) / 2 : [...gaps].sort((a, b) => a - b)[1]) / 1000, 0.6)],
    total_time: [about((t2 - t1 - (back - left)) / 1000, 1), about((t3 - t1 - (back - left)) / 1000, 1), about((t4 - t1 - (back - left)) / 1000, 1.2), about((NOW - t1 - (back - left)) / 1000, 1.8)],
    tab_switch_per_ten: [1, 0, 0, 0], copy_per_ten: [2, 0, 0, 0], copy_per_sixty: [2, 0, 0, 0],
    type_speed_actual: [speed(k1), none, isClaude ? undefined : undefined, speed(k4)], edit_time: [s(k1[0], t1, 0.8), 0, s(k3[0], t3, 0.8), s(k4[0], t4, 0.8)],
    idle_before_prompt: [about(k1[0] - front, 900), none, about(k3[0] - r2, 700), full ? undefined : about(k4[0] - r3, 700)],
    jump_size: [320, 500, 0, 10], scroll_per_minute: [undefined, about(6, 0.2), 0, about(6, 0.2)],
    latency_to_first_action: [about(act1 - r1, 700), about(k3[0] - r2, 700), full ? none : undefined, about(act4 - r4, 700)],
    scrolled_to_end: [true, false, full ? none : undefined, true],
    link_present: hasText ? [true, false, full ? none : false, false] : undefined, link_opened: hasText ? [true, false, full ? none : false, false] : undefined, tab_time_spent: hasText ? [s(left, back, 0.4), none, none, none] : undefined,
    ai_text_length: hasText ? [37, 16, full ? none : 4, 10] : undefined, output_modality: hasText ? ["mixed", "text", full ? none : "text", "code"] : undefined,
    implied_reading_rate: hasText ? [undefined, about(16 / ((k3[0] - r2) / 1000), 5), undefined, none] : undefined,
    copy_length: [18, 0, full ? none : 0, 0],
    window_size_N: all(10), threshold_T: all(8), nudge_gap_min: all(120), tip_shown: all(false), break_timer_due: all(false), overreliance_nudge_shown: all(false), type_speed_general: [speed(k1), speed(k1), undefined, undefined],
    ...(full ? {
      copy_rate: [about(13 / 27, 0.03), 0, none, 0], is_code_block_copy: [true, false, none, false], typing_cursor: [false, false, true, false],
      has_attachment: [true, false, false, false], generation_stopped: [false, false, true, false], regenerate_count: [0, 0, 0, 1],
      // Cursor: more words than keys; what a click without a key brought counts as pasted, and nobody can say what was kept after a change
      ...(isClaude ? { paste_length: [48, 0, 48, 0], pasted_length: [48, 0, 48, 0], pasted_retention: [1, none, about(0.9, 0.001), none] } : { paste_length: [about(47, 1), 19, about(48, 2), 0], pasted_length: [about(47, 1), 19, about(48, 2), 0], pasted_retention: [1, 1, none, none] }),
    } : {}),
  };
  check(`${who}: four messages, four rows`, rows.length === 4, rows.length);
  const seen = new Set(), used = [{}, {}, {}, {}];
  for (const [m, list] of Object.entries(want)) { if (!list) continue; const bad = []; list.forEach((w, i) => {
    if (w === undefined || !rows[i]) return; let g = rows[i][m]; if (/_time$/.test(m) && /UTC|first_message/.test(m)) g = Date.parse(g); used[i][m] = w;
    if (w !== null) seen.add(m); if (!(w && typeof w === "object" ? typeof g === "number" && Math.abs(g - w.is) <= w.within : g === w)) bad.push(`message ${i + 1}: known ${JSON.stringify(w)} recorded ${JSON.stringify(g)}`); });
    check(`${who} ${m}`, !bad.length && rows.length === 4, bad.join("; ")); }
  // The points, by hand: the rules are in SCORING.
  const F = rows.map((r) => r.indicator_fired), on1 = (f) => Object.keys(f).filter((k) => f[k]).sort().join(), pts = { fast_copy: 2, bulk_copy: 1, link_unchecked: 1, quick_reprompt: 1, pasted_unchanged: 1, regenerated: 1, late_night: 1, link_checked: -2, read_to_end: -1, edited_prompt: -1 };
  if (hasText && F[0]) check(`${who} indicator_fired`, on1({ ...F[0], late_night: false }) === (full ? "link_checked,pasted_unchanged,read_to_end" : "link_checked,read_to_end"), on1(F[0]));
  const sum = F.map((f) => Object.keys(f).reduce((n, k) => n + (f[k] ? pts[k] : 0), 0)); check(`${who} segment_points, S`, rows.every((r, i) => r.segment_points === sum[i] && r.S === sum.slice(0, i + 1).reduce((a, b) => a + b, 0)), JSON.stringify(rows.map((r) => [r.segment_points, r.S])));
  // What the export would call "not measured": nothing in Claude; elsewhere only what that app doesn't show.
  const blind = full ? [] : ["typing_cursor", "paste_length", "pasted_length", "pasted_retention", "copy_rate", "is_code_block_copy", "has_attachment", "generation_stopped", "regenerate_count", ...(hasText ? [] : ["ai_text_length", "output_modality", "link_present", "link_opened", "tab_time_spent", "implied_reading_rate"])];
  const { METRICS, NUDGE_METRICS, whyEmpty } = M, skip = new Set([...NUDGE_METRICS, "word_match", "unmatched_token_share", "lexicon_language", "vad_polar_counts", "vad_mean"]), PRINTED = METRICS.map((x) => x[0]).filter((n) => !skip.has(n));
  const gone = rows.flatMap((r, i) => PRINTED.filter((n) => r[n] === null && whyEmpty(n, r, false) === "missing" && !blind.includes(n)).map((n) => `${i + 1}: ${n}`));
  check(`${who}: nothing says "not measured" that this app shows`, !gone.length, gone.join(", "));
  const missed = PRINTED.filter((n) => !seen.has(n) && !blind.includes(n) && !["indicator_fired", "segment_points", "S"].includes(n)); check(`${who}: every metric had a value to check (${PRINTED.length - blind.length} of ${PRINTED.length}; the rest this app doesn't show)`, !missed.length, missed.join());
  rows.forEach((r, i) => logPrompt({ suite: "whole", app: who, case: "whole plugin", message: i + 1, expected: used[i], recorded: r }));
  process.exit();
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
