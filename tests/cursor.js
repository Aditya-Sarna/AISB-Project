// Cursor (since December 2026 it calls itself "Grok Build"): random days in two chats next to code typed in its editor. Every metric in the
// PDF against the right answer, worked out here from what the pretend person did, never by the plugin's code. The clock is moved by hand.
// node tests/cursor.js; PLUGIN=<built plugin>, SEED=<number>, DAYS=<how many>
"use strict";
process.env.PILOT = "1"; delete process.env.SOVEREIGN_EDITION;
const { ROOT, check, tmp } = require("./helpers"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const P = process.env.PLUGIN || path.join(ROOT, "dist", "cursor", "sovereign"), FROM = Number(process.env.SEED || 1), DAYS = Number(process.env.DAYS || 40), MIN = 60e3;
function place() { // the plugin's code with a folder of its own
  const dir = (process.env.SOVEREIGN_DIR = tmp()); for (const k of Object.keys(require.cache)) if (k.startsWith(fs.realpathSync(P))) delete require.cache[k];
  const at = (n) => require(path.join(P, "servers", `sovereign-${n}.js`)); return { dir, S: at("segments"), store: at("store"), M: at("measures"), pdf: at("pdf"), prompts: at("prompts"), T: at("transcript") };
}
let clock = 0; const real = Date.now; Date.now = () => clock || real();
const tally = {}, bad = {}, sent = { a: 0, b: 0 }; let printed;
const NEAR = { type_speed_actual: 0.15, type_speed_general: 0.15 };
const same = (name, right, got) => right === got || (typeof right === "number" && typeof got === "number" && Math.abs(right - got) <= Math.max((NEAR[name] ?? 0) * Math.abs(right), 0.0021)) || (right && typeof right === "object" && JSON.stringify(right) === JSON.stringify(got));
const REPLIES = { text: (n) => ["Plain words, ".repeat(n).trim()], link: () => ["Look [here](https://example.com/a) please.", "Look here please."], code: () => ["```js\nlet a = 1;\nlet b = 2;\n```", "let a = 1;\nlet b = 2;"], mixed: () => ["Try it:\n\n```js\nlet a = 1;\n```", "Try it:let a = 1;"] };
for (let seed = FROM; seed < FROM + DAYS; seed++) {
  let n = (seed * 7919 + 13) >>> 0; const rnd = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; }, int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), yes = (p) => rnd() < p, pick = (l) => l[int(0, l.length - 1)];
  const mac = place(), folder = tmp(), records = { a: path.join(folder, "a.jsonl"), b: path.join(folder, "b.jsonl") }, older = { a: yes(0.3), b: false }, turns = { a: 0, b: 0 };
  const write = (w, o) => fs.appendFileSync(records[w], JSON.stringify(o) + "\n"), says = (w, text, tool) => write(w, { role: "assistant", message: { content: [{ type: "text", text }, ...(tool ? [{ type: "tool_use", name: "Shell", input: {} }] : [])] } });
  const stamp = (ts) => { const d = new Date(ts + 330 * MIN), h = d.getUTCHours(); return `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getUTCDay()]}, Dec ${d.getUTCDate()}, 2026, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"} (UTC+5:30)`; };
  const asks = (w, ts, text, place, image) => write(w, { role: "user", message: { content: [{ type: "text", text: `<timestamp>${stamp(ts)}</timestamp>\n<message_address>t${place}u</message_address>\n${image ? "[Image]\n<image_files>\n1. /x/a.png\n</image_files>\n" : ""}<user_query>\n${text}\n</user_query>` }] } }), ends = (w, bad) => write(w, { type: "turn_ended", ...(bad ? { status: "error", error: "User aborted request" } : { status: "success" }) });
  if (older.a) { asks("a", Date.UTC(2026, 10, 1), "from before", turns.a++); says("a", "An old reply"); ends("a"); }
  let t = new Date(2026, 11, 20, pick([1, 9, 14, 22]), int(0, 59)).getTime(), since = t; const fronts = [], clicks = [], scrolls = [], switches = [], sends = [], started = {}, all = [];
  const log = (r) => mac.S.logInput({ app: "Cursor", ...r });
  const click = () => { clicks.push(t); log({ kind: "click", ts: t }); }, away = (ms) => { fronts.push([since, t]); switches.push(t); mac.store.append("cursor", { type: "switch", ts: t, app: "Cursor" }); t += ms; since = t; };
  log({ kind: "on", ts: t, app: "", count: 1 }); t += int(500, 4000);
  // five or six of each, in any order, then one more in the chat, so that its last reply's numbers have arrived
  const half = int(5, 6), order = [...Array(half).fill("a"), ...Array(half).fill("b")]; for (let i = order.length - 1; i > 0; i--) { const j = int(0, i); [order[i], order[j]] = [order[j], order[i]]; } order.push("b");
  let was = null; const last = {};
  for (const [i, where] of order.entries()) {
    const closing = i === order.length - 1, T = { where, closing, first: !started[where] && !older[where], copies: [] }, old = last[where], again = !closing && !!old && !old.stopped && !T.first && yes(0.08); started[where] = true;
    if (was && was !== where) { t += int(300, 1500); click(); t += int(200, 900); } was = where;
    T.coded = !again && yes(0.35) ? t : null; const typed = again ? 0 : int(8, 90), own = again ? "" : Array.from({ length: typed }, () => pick([..."abcdefg hijk LMNO?!. éü"])).join("").replace(/^\s|\s$/g, "x").replace(/ (?= )/g, "y"), pasted = again || !yes(0.25) ? "" : pick(["Pasted: ", "FROM elsewhere? "]).repeat(int(8, 40)).trim();
    Object.assign(T, { typed, pasted: pasted.length, text: again ? old.text : own + pasted, attached: !again && yes(0.2), again: again ? (old.again ?? 0) + 1 : 0, typing: 0 });
    if (again) { t += int(300, 2000); click(); t += 50; }
    else {
      if (T.coded) { // code typed in the editor first, then a click on the message box
        t += int(200, 900); click(); t += 300; T.coded = t; for (let k = int(1, 3); k; k--) { const c = T.text.length * 2 + int(30, 200), ms = c * 60; log({ kind: "keys", ts: t, end: t + ms, count: c, lead: 1 }); t += ms + int(2500, 9000); }
        if (yes(0.5)) { log({ kind: "copied", ts: t, count: int(20, 300), share: 0, code: false }); mac.store.append("cursor", { type: "copy", ts: t, app: "Cursor", count: 1 }); t += 700; } // copied in the editor
        click(); t += int(600, 1500);
      }
      T.key = t; const parts = typed > 30 && yes(0.4) ? [int(10, typed - 10)] : []; parts.push(typed - (parts[0] ?? 0));
      for (const [k, c] of parts.entries()) { if (k) { t += int(2500, 6000); if (yes(0.6)) { click(); T.moved = true; t += 400; } } const ms = c * int(110, 260); log({ kind: "keys", ts: t, end: t + ms, count: c, lead: 1 }); T.typing += ms; t += ms; }
      if (yes(0.06)) { t += int(61e3, 90e3); } if (pasted) t += int(300, 1500); t += int(60, 900);
    }
    T.sent = t; clock = t; sends.push(t); T.kind = pick(["text", "text", "link", "code", "mixed"]); const [reply, shown] = REPLIES[T.kind](int(2, 40)); T.shown = shown ?? reply; T.stopped = !closing && yes(0.1); const took = int(3800, 60e3);
    { const byHook = T.attached && yes(0.5), at = again ? old.at : turns[where]++; T.at = at;
      mac.prompts.save("cursor", T.text, mac.S.onPrompt("cursor", where, T.text, t, records[where], byHook), t, crypto.createHash("md5").update(`${seed} ${i}`).digest("hex").slice(0, 8));
      asks(where, t + 100, T.text, at, T.attached && !byHook); if (yes(0.4)) says(where, "First I look.", true);
      t += took; clock = t; const quiet = T.stopped && yes(0.5); // a stop that the hook reports, or only the record
      if (!T.stopped) { says(where, reply + (yes(0.5) ? "\n\nI'm thinking that this is what they wanted.\n\n" : "")); mac.S.onResponse("cursor", where, reply, t, records[where]); }
      ends(where, T.stopped); if (!quiet) mac.S.onEnd("cursor", where, T.stopped, records[where]);
      if (!T.stopped && yes(0.15)) { mac.S.onAsked("cursor", where); write(where, { role: "user", message: { content: [{ type: "text", text: `<timestamp>${stamp(t)}</timestamp>\n<message_address>t${turns[where]++}u</message_address>\n<user_query>\nSovereign: a label is missing. Call sovereign_log now.\n</user_query>` }] } }); says(where, "Logged."); clock = t + 900; mac.S.onResponse("cursor", where, "Logged.", t + 900, records[where]); mac.S.onEnd("cursor", where, false, records[where]); }
      T.seen = T.stopped ? null : mac.T.lastReply(records[where], reply.length) === reply; }
    if (!T.stopped) { T.end = t; T.took = took / 1000; }
    t += int(1200, 5000); T.scrolls = [];
    for (let k = int(0, 3); k > 0; k--) { const px = pick([-300, -120, 120, 400]); scrolls.push([t, px]); T.scrolls.push(px); log({ kind: "scroll", ts: t, end: t + 200, px, jump: Math.abs(px) }); t += int(700, 2500); }
    if (!T.stopped && yes(0.4)) for (const share of pick([[0.25], [0.5], [1], [0.25, 0.5], [0.5, 0.5]])) { const len = Math.round(T.shown.length * share), code = true ? { share: len / T.shown.length, code: T.kind === "code" || T.kind === "mixed" } : {}; T.copies.push([t, len]); log({ kind: "copied", ts: t, count: len, ...code }); mac.store.append("cursor", { type: "copy", ts: t, app: "Cursor", count: 1 }); t += pick([1500, 9000, 14000]); }
    if (!T.stopped && T.kind === "link" && yes(0.6)) { click(); t += 100; log({ kind: "link", ts: t }); T.opened = int(1800, 30000); away(T.opened); t += int(200, 900); }
    else if (yes(0.15)) { t += 200; away(int(2000, 60e3)); t += int(200, 900); }
    if (!closing && yes(0.05)) { away(45 * MIN); t += 300; T.brk = true; }
    t += int(300, 6000); all.push(T); last[where] = T;
  }
  fronts.push([since, t]); for (const [a, b] of fronts) log({ kind: "front", ts: a, end: b }); clock = t + 1000;

  // the right answers
  const infront = (a, b) => fronts.reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0), r3 = (x) => Math.round(x * 1000) / 1000, most = (list, ms) => Math.max(0, ...list.map((x) => list.filter((y) => y >= x && y - x <= ms).length)), mid = (l) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length ? r3(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
  const gaps = []; let session = 0, S0, chars = 0, writing = 0;
  for (const [i, T] of all.entries()) {
    const prev = all[i - 1], next = all[i + 1], to = next?.sent ?? t, between = (l, a, b) => l.filter((x) => (x[0] ?? x) > a && (x[0] ?? x) <= b);
    if (!prev || prev.brk) { session++; S0 = { first: T.sent, users: 0, replies: 0, visible: 0, points: [], end: 0 }; }
    const fresh = S0.users === 0, d = new Date(T.sent), up = T.text.match(/\p{Lu}+/gu) ?? [], len = T.shown.length, left = T.brk ? switches.filter((x) => x < to).at(-1) : to, seen = infront(T.sent, left);
    S0.users++; if (T.end) S0.replies++; S0.visible += seen; S0.end = left; chars += T.typed; writing += T.typing;
    const keyed = next?.coded ?? next?.key ?? (next ? null : undefined), acts = T.end ? [...between(clicks, T.end, to), ...between(scrolls, T.end, to).map((x) => x[0]), ...(keyed ? [keyed] : [])] : [], stop = keyed ?? (T.brk ? null : next?.sent), // after a break, without a key, nobody can say when the reading stopped
      read = T.end && stop ? infront(T.end, stop) / 1000 : 0;
    const bottom = true; // the chat is at its end when the reply is done, and nobody here scrolls before that
    const wait = T.end && next && !T.brk ? (next.sent - T.end) / 1000 : null, copied = T.copies.reduce((s, x) => s + x[1], 0), hazy = T.pasted && T.moved, inspan = fronts.findLast(([a]) => a <= (T.key ?? 0))?.[0] ?? 0;
    const right = {
      user_message_count: S0.users, session_length: r3((Math.max(S0.end, T.end ?? 0) - S0.first) / 1000), is_late_night: d.getHours() < 5, caps_count_row: Math.max(0, ...up.map((x) => x.length)), q_mark_count: T.text.split("?").length - 1, excl_mark_count: T.text.split("!").length - 1,
      copy_rate: T.end ? r3(Math.min(1, copied / len)) : null, link_opened: T.end ? !!T.opened : null, tab_switch_per_ten: most(switches.filter((x) => x >= (T.end ?? T.sent) && x < to), 10e3), typing_cursor: !!T.moved, type_speed_actual: T.typed ? r3(T.typed / (T.typing / 1000)) : null,
      jump_size: Math.max(0, ...T.scrolls.map(Math.abs)), edit_time: T.key ? r3((T.sent - T.key) / 1000) : 0, latency_to_first_action: T.end && acts.length ? Math.min(...acts) - T.end : null, implied_reading_rate: read >= 1 ? r3(len / read) : null, response_to_next_prompt: wait === null ? null : r3(wait), response_time_median: mid(gaps),
      idle_before_prompt: T.key ? T.key - Math.max(inspan, fresh ? 0 : prev.end ?? prev.sent) : null, total_time: r3(S0.visible / 1000), copy_per_ten: most(T.copies.map((x) => x[0]), 10e3), copy_per_sixty: most(T.copies.map((x) => x[0]), 60e3), is_code_block_copy: !T.end ? null : !T.copies.length ? false : T.kind === "mixed" ? true : T.kind === "code",
      paste_length: T.pasted, user_text_length: [...T.text].length, ai_message_count: S0.replies || null, tab_time_spent: T.opened ? T.opened / 1000 : null, scroll_per_minute: r3(T.scrolls.length / (Math.max(10e3, (next ? to : t) - T.sent) / MIN)), pasted_length: T.pasted, pasted_retention: !T.pasted || hazy ? null : 1, followup_flag: !T.first, copy_length: T.end ? copied : null, ai_text_length: T.end ? len : null, link_present: T.end ? T.kind === "link" : null,
      first_message_time: new Date(S0.first).toISOString(), UTC_time: d.toISOString(), local_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, type_speed_general: chars ? r3(chars / (writing / 1000)) : null, segment_id: i + 1, window_size_N: 10, threshold_T: 8, session_id: session, local_day: `${d.getFullYear()}-12-${String(d.getDate()).padStart(2, "0")} ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]}`,
      tip_shown: false, nudge_gap_min: 120, overreliance_nudge_shown: false, site: "cursor", generation_time: T.took ?? null, output_modality: T.end ? (T.kind === "link" ? "text" : T.kind) : null, scrolled_to_end: T.end ? bottom : null, regenerate_count: T.again, has_attachment: T.attached, generation_stopped: T.stopped };
    right.break_timer_due = right.session_length >= 3600;
    const R = right, fired = { fast_copy: copied > 0 && R.implied_reading_rate > 50, bulk_copy: R.copy_rate >= 0.8, link_unchecked: R.link_present === true && !T.opened && copied > 0, quick_reprompt: wait !== null && R.response_time_median !== null && R.response_to_next_prompt < R.response_time_median / 2, pasted_unchanged: R.pasted_retention === 1 && T.pasted >= R.user_text_length / 2, regenerated: T.again >= 2, late_night: R.is_late_night, link_checked: !!T.opened, read_to_end: R.scrolled_to_end === true, edited_prompt: R.edit_time > 60 };
    const worth = { fast_copy: 2, link_checked: -2, read_to_end: -1, edited_prompt: -1 }; right.indicator_fired = fired; right.segment_points = Object.entries(fired).reduce((s, [k, v]) => s + (v ? worth[k] ?? 1 : 0), 0); S0.points.push(right.segment_points); right.S = S0.points.slice(-10).reduce((a, b) => a + b, 0);
    if (wait !== null) gaps.push(R.response_to_next_prompt); T.right = right;
  }
  const rows = mac.S.finished().cursor, words = mac.prompts.readAll(); printed ??= mac.pdf.PRINTED.map((x) => x[0]);
  if (rows.length !== all.length) { (bad.rows ??= []).push(`${seed}: ${rows.length} of ${all.length}`); continue; }
  for (const [i, T] of all.entries()) {
    if (T.closing) continue; sent[T.where]++;
    const one = (name, ok, what) => { const c = ((tally[name] ??= { a: [0, 0], b: [0, 0] })[T.where]); c[1]++; if (ok) c[0]++; else (bad[`${name} (${T.where})`] ??= []).push(what); };
    if (T.seen !== null) one("the reply in Cursor's record", T.seen, `${seed}.${i + 1}`);
    if (rows[i].pasted_length > 0 && rows[i].pasted_retention === null) one("why the kept paste is empty", mac.M.whyEmpty("pasted_retention", rows[i], false) === "changed", `${seed}.${i + 1}`);
    { const gone = printed.filter((k) => rows[i][k] === null && mac.M.whyEmpty(k, rows[i], false) === "missing"); one('nothing says "not measured"', !gone.length, `${seed}.${i + 1}: ${gone}`); }
    one("exact words", words[i]?.prompt === T.text && words[i].segment_id === i + 1, `${seed}.${i + 1}`);
    for (const name of printed) one(name, name in T.right && same(name, T.right[name], rows[i][name]), `${seed}.${i + 1}: ${JSON.stringify(rows[i][name])}, right ${JSON.stringify(T.right[name])}`);
  }
  for (const d of [mac.dir, folder]) fs.rmSync(d, { recursive: true, force: true });
}
for (const [k, l] of Object.entries(bad)) check(k, false, `${l.length} times: ${l.slice(0, 3).join("; ")}`);
const sum = (w) => Object.values(tally).reduce((s, c) => [s[0] + c[w][0], s[1] + c[w][1]], [0, 0]), A = sum("a"), B = sum("b");
check(`Cursor: ${sent.a + sent.b} messages, ${A[0] + B[0]} of ${A[1] + B[1]} values right`, A[0] + B[0] === A[1] + B[1]);
check("every metric in the PDF", printed.every((k) => tally[k]));
