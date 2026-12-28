// The detailed metrics: definitions, the plugin's hook, the macOS counts, the bridge, exports. No text may be stored.
const { ROOT, check, tmp, cli, bridge } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const dir = (process.env.SOVEREIGN_DIR = tmp());
process.env.SOVEREIGN_COPY_WATCH_CMD = "true"; // copies and app switches count as available on every system
const M = require("../servers/sovereign-measures"), store = require("../servers/sovereign-store"), segments = require("../servers/sovereign-segments");
const near = (a, b) => Math.abs(a - b) < 0.002, now = Date.now();

// every metric in the research team's list, by name
const LIST = "user_message_count session_length is_late_night caps_count_row q_mark_count excl_mark_count copy_rate link_opened tab_switch_per_ten typing_cursor type_speed_actual jump_size edit_time latency_to_first_action implied_reading_rate response_to_next_prompt response_time_median idle_before_prompt total_time copy_per_ten copy_per_sixty is_code_block_copy paste_length user_text_length ai_message_count tab_time_spent scroll_per_minute pasted_length pasted_retention followup_flag copy_length ai_text_length link_present first_message_time UTC_time local_time_zone type_speed_general segment_id indicator_fired segment_points window_size_N S threshold_T session_id local_day tip_shown nudge_type nudge_response last_ntf_time nudge_gap_min break_timer_due overreliance_nudge_shown word_match unmatched_token_share lexicon_language vad_polar_counts vad_mean site generation_time output_modality scrolled_to_end regenerate_count has_attachment generation_stopped".split(" ");
check("every metric in the list is there, and nothing else", JSON.stringify(M.METRICS.map((m) => m[0]).sort()) === JSON.stringify([...LIST].sort()));

// ---------- text measures ----------
const lex = { english: { affect: { happy: ["joy", "positive"], afraid: ["fear", "negative"] }, vad: { happy: [0.9, 0.4, 0.2], afraid: [-0.8, 0.6, -0.5] } } };
const t = M.textStats("WHY am I happy?? I'm NOT afraid!", lex);
check("capitals, question and exclamation marks, length", t.caps_count_row === 3 && t.q_mark_count === 2 && t.excl_mark_count === 1 && t.user_text_length === 32, JSON.stringify(t));
check("emotion words and unmatched share", t.word_match.joy === 1 && t.word_match.fear === 1 && t.word_match.anger === 0 && near(t.unmatched_token_share, 5 / 7) && t.lexicon_language === "english", JSON.stringify(t));
check("VAD poles and means", t.vad_polar_counts.valence_high === 1 && t.vad_polar_counts.valence_low === 1 && t.vad_polar_counts.dominance_low === 1 && t.vad_polar_counts.dominance_high === 0 && near(t.vad_mean.valence, 0.05) && near(t.vad_mean.arousal, 0.5), JSON.stringify(t.vad_mean));
check("no word list: left empty, not zero", !("word_match" in M.textStats("happy")));
const nrc = M.parseLexicon("happy\tjoy\t1\nhappy\tanger\t0\ntable\tjoy\t0"), vad = M.parseLexicon("Word\tValence\tArousal\tDominance\nhappy\t1.0\t0.735\t0.772\nsad\t0\t0.3\t0.1");
check("reads both NRC file layouts", JSON.stringify(nrc.english.affect) === '{"happy":["joy"]}' && vad.english.vad.happy[0] === 1 && vad.english.vad.sad[0] === -1 && !vad.english.vad.word);
check("other files are refused", (() => { try { M.parseLexicon("hello world"); } catch { try { M.parseLexicon('{"a":1}'); } catch { return true; } } return false; })());
check("only known fields of the right kind are kept", JSON.stringify(M.storedFields({ ts: now, text: "SECRET", output_modality: "SECRET", copy_length: "SECRET", site: "S E", word_match: { joy: 1, SECRET: 2 }, link_opened: true })).match(/SECRET|S E/) === null);

// ---------- finished rows ----------
const at = (s) => now - 7200e3 + s * 1000, seg = (s, extra) => ({ ...M.startFields(at(s)), session_id: 1, ...extra });
const rows = M.deriveRows([
  seg(0, { segment_id: 1, response_end: at(20), last_ts: at(50), ai_text_length: 1000, copy_length: 900, copied_here: 900, read_s: 10, typed_chars: 50, typing_s: 10, visible_s: 40, link_present: true, link_opened: false }),
  seg(60, { segment_id: 2, response_end: at(70), last_ts: at(75), ai_text_length: 400, copy_length: 0, copied_here: 0, typed_chars: 10, typing_s: 5, visible_s: 15, nudge_kind: "verify_one_claim", nudge_id: "7", nudge_ts: at(61), nudge_answer: "disabled" }),
  seg(80, { segment_id: 3 }), { ...seg(5000, { segment_id: 4 }), session_id: 2 }]);
const [a, b, c, d] = rows;
check("rates", a.copy_rate === 0.9 && a.implied_reading_rate === 100 && a.type_speed_actual === 5 && b.type_speed_actual === 2 && b.type_speed_general === 4 && b.copy_rate === 0);
check("gap to the next prompt, and the median of earlier gaps", a.response_to_next_prompt === 40 && a.response_time_median === null && b.response_to_next_prompt === 10 && b.response_time_median === 40 && c.response_to_next_prompt === null);
check("session totals start again with a new session", b.user_message_count === 2 && b.ai_message_count === 2 && b.total_time === 55 && b.session_length === 75 && d.user_message_count === 1 && d.first_message_time === new Date(at(5000)).toISOString());
check("the row adds up its indicators", a.indicator_fired.fast_copy && a.indicator_fired.bulk_copy && a.indicator_fired.link_unchecked && b.indicator_fired.quick_reprompt && a.segment_points === 4 + (a.is_late_night ? 1 : 0) && b.S === a.S + b.segment_points && d.S === d.segment_points, JSON.stringify([a.segment_points, b.S]));
check("messages shown", b.nudge_type === "verify_check" && b.nudge_response === "do_not_show_again" && !a.overreliance_nudge_shown && c.overreliance_nudge_shown && c.last_ntf_time === new Date(at(61)).toISOString() && a.nudge_type === null);
check("what couldn't be measured is empty", c.copy_rate === null && c.ai_text_length === null && c.link_opened === null && c.scrolled_to_end === null);

// ---------- the hook ----------
const hook = (input, app = "claude") => spawnSync(process.execPath, [path.join(ROOT, "hooks", "prompt-reminder.js"), app], { input: JSON.stringify(input), env: process.env, encoding: "utf8" });
const ask = (prompt, extra) => hook({ session_id: "s1", hook_event_name: "UserPromptSubmit", prompt, ...extra }), answer = (text, extra) => hook({ session_id: "s1", hook_event_name: "Stop", last_assistant_message: text, ...extra });
store.readSettings(); store.updateSettings((s) => Object.assign(s.settings, { researchMetrics: false, copiedText: false, promptText: false }));
ask("nothing should be SECRETLY stored"); answer("SECRET");
check("off: nothing written", !fs.existsSync(path.join(dir, "metrics")));
check("switch", cli({}, "metrics", "on").status === 0 && segments.isOn());
const list = path.join(dir, "words.txt"); fs.writeFileSync(list, "happy\tjoy\t1\n");
check("word list added", /english/.test(cli({}, "lexicon", list).stdout));
check("the reminder still comes", /sovereign_log/.test(ask("Is SECRET one happy? Tell me!").stdout));
{ const said = answer("Yes, see https://example.com/SECRET\n```js\nSECRET()\n```").stdout; check("the reply hook only asks for the missing label", JSON.parse(said).decision === "block" && !/SECRET|example\.com/.test(said), said); }
ask("ok"); answer("SECRET fine");
ask("/compact SECRET"); answer("a command's output, which is not a reply SECRET SECRET");
let mine = segments.finished().claude;
check("two messages, short ones included, commands not", mine.length === 2 && mine[1].user_text_length === 2 && mine[1].ai_text_length === 11, JSON.stringify(mine.map((r) => [r.user_text_length, r.ai_text_length])));
check("prompt and reply measured", mine[0].caps_count_row === 6 && mine[0].q_mark_count === 1 && mine[0].excl_mark_count === 1 && mine[0].word_match.joy === 1 && mine[0].link_present === true && mine[0].output_modality === "mixed" && mine[0].generation_time >= 0 && mine[1].output_modality === "text" && !mine[0].followup_flag && mine[1].followup_flag);
check("counters and dates", mine[1].segment_id === 2 && mine[1].session_id === 1 && mine[1].ai_message_count === 2 && /^\d{4}-\d\d-\d\d \w{3}$/.test(mine[0].local_day) && mine[0].local_time_zone.length > 1);
check("Gemini's reply event", (hook({ session_id: "g", hook_event_name: "BeforeAgent", prompt: "hello there gemini" }, "gemini"), hook({ session_id: "g", hook_event_name: "AfterAgent", prompt_response: "Hi." }, "gemini"), segments.finished().gemini[0].ai_text_length === 3));

// ---------- sovereign_log, nudges, macOS counts ----------
segments.onLogged("claude", { id: "abcd1234" }); segments.onNudgeAnswer("claude", "abcd1234", "accepted");
mine = segments.finished().claude;
check("the label call joins the hook's row", mine.length === 2 && mine[1].nudge_response === "ok");
segments.onLogged("antigravity", null);
check("apps without hooks get a row with fewer values", segments.finished().antigravity[0].user_message_count === 1 && segments.finished().antigravity[0].user_text_length === null);
const [mine0, { response_end: end }] = segments.readStored("claude").claude.sort((x, y) => x.ts - y.ts);
store.append("claude", [{ type: "copy", ts: end + 1000, app: "Claude", count: 2 }, { type: "copy", ts: end + 30000, app: "Claude", count: 1 }, { type: "copy", ts: end + 1000, app: "ChatGPT", count: 9 }, { type: "switch", ts: end + 2000, app: "Claude" }]);
mine = segments.finished().claude;
check("nothing watched: empty, not zero", mine[0].copy_per_sixty === null && mine[0].tab_switch_per_ten === null);
segments.logInput({ kind: "front", ts: mine0.response_end - 1, end: mine0.response_end + 5, app: "Claude" });
mine = segments.finished().claude;
check("macOS copies and switches land in the right row", mine[1].copy_per_ten === 2 && mine[1].copy_per_sixty === 3 && mine[1].tab_switch_per_ten === 1 && mine[0].copy_per_sixty === 0, JSON.stringify([mine[1].copy_per_ten, mine[1].copy_per_sixty]));

// ---------- from the browser, and out ----------
const key = "0f0e0d0c-1111-4222-8333-444455556666", row = { key, ...M.startFields(now), site: "chatgpt", user_text_length: 5, text: "SECRET", output_modality: "SECRET" };
const r = bridge(dir, { type: "segments", rows: [row, { ...row, key: "../../x" }, { ...row, ts: 5 }, null] }, { type: "segments", rows: [{ ...row, copy_length: 7 }] }, { type: "segments", rows: "x" });
check("browser rows arrive once, with later values", r[0].ok && r[1].ok && !r[2].ok && segments.finished().chrome.length === 1 && segments.finished().chrome[0].copy_length === 7);
const csv = cli({}, "metrics").stdout.trim().split("\n");
check("CSV has every column for every row", csv.length === 6 && csv[0].split(",").length === M.METRIC_COLUMNS.length + 3 && csv.slice(1).every((l) => l.split(",").length === csv[0].split(",").length), csv.length);
const walk = (p) => fs.readdirSync(p, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(p, e.name)) : [path.join(p, e.name)]));
check("no text in any file", walk(dir).every((f) => f === list || !/SECRET|example\.com|compact/.test(fs.readFileSync(f, "utf8"))));
check("files are private", process.platform === "win32" || walk(path.join(dir, "metrics")).every((f) => !(fs.statSync(f).mode & 0o077)));
cli({}, "metrics", "off"); ask("one more message here");
check("off again: nothing added", segments.finished().claude.length === 2);
store.deleteAll();
check("delete removes the metrics and word lists", !fs.existsSync(path.join(dir, "metrics")) && !fs.existsSync(path.join(dir, "lexicon.json")));
fs.rmSync(dir, { recursive: true, force: true });

// ---------- typing and pastes in the summary ----------
{
  const { compute, behaviour } = require("../servers/sovereign-metrics"), T = Date.now() - 600e3, sum = () => compute(store.readSettings(), { from: T - 3600e3 }).behaviour;
  const none = behaviour([{ signals: { gap: 5 } }]);
  check("not measured is empty, not zero", none.clicks === null && none.switches === null && none.pastes === null && none.typing_seconds_median === null && none.looked_elsewhere_first === null && none.measured_requests.clicks === 0 && none.measured_requests.gap === 1);
  const some = behaviour([{ signals: { gap: 5 } }, { signals: { clicks: 0, switches: 0, pastes: 0 } }, {}]);
  check("a measured zero stays zero, and says how many it covers", some.clicks === 0 && some.pastes === 0 && some.looked_elsewhere_first === 0 && some.measured_requests.clicks === 1 && some.requests === 2);
  const req = (ts, signals) => ({ type: "request", ts, category: "find_learn", task: "other", ...(signals ? { signals } : {}) });
  store.append("claude", [req(T + 1000), req(T + 100e3, { gap: 99, clicks: 3 }), req(T + 200e3)]);
  store.append("grok", [req(T + 1500, { gap: 9 })]);
  store.append("chrome", [{ ...req(T + 2000, { typing: 50, pastes: 4 }), site: "chatgpt", uid: "u1" }]);
  check("detailed metrics off: only the browser's values", sum().pastes === 4 && sum().measured_requests.pastes === 1 && sum().measured_requests.typing === 1);
  const msg = (n, ts, extra) => segments.log("claude", [{ key: String(n).repeat(24), ...M.startFields(ts), segment_id: n, session_id: 1, ...extra }]);
  const draft = (ts, typing_ms, extra) => segments.logInput({ kind: "draft", app: "Claude", ts, first: ts - typing_ms, typed: 10, typing_ms, moved: false, ...extra });
  msg(1, T); draft(T, 10e3);
  msg(2, T + 50e3); draft(T + 50e3, 4e3, { paste_last: 30, paste_total: 60, kept: 1 }); // a message without a request of its own
  msg(3, T + 99e3, { pasted_length: 500 }); draft(T + 99e3, 2e3);
  msg(4, T + 199e3); // nothing saw this one being written
  const b = sum();
  check("they reach the summary: pastes", b.pastes === 6 && b.measured_requests.pastes === 3, JSON.stringify(b));
  check("they reach the summary: typing, added up since the last request", b.typing_seconds_median === 10 && b.measured_requests.typing === 3, JSON.stringify(b));
  check("other values are untouched", b.clicks === 3 && b.measured_requests.clicks === 1);
  const apps = compute(store.readSettings(), { from: T - 3600e3 }).byApp;
  check("another app doesn't get them", apps["Cursor (before 3.0)"].behaviour.pastes === null && apps["Cursor (before 3.0)"].behaviour.clicks === null && apps.Claude.behaviour.pastes === 2, JSON.stringify(apps));
  check("reports show a dash", /Clicks \/ times you left the app\s+3 \/ –/.test(cli({}, "report", "--days", "2").stdout), cli({}, "report", "--days", "2").stdout);
  store.updateSettings((s) => { s.settings.trackActivity = false; });
  check("activity tracking off: nothing is added", sum().pastes === 4);
}
fs.rmSync(dir, { recursive: true, force: true });
