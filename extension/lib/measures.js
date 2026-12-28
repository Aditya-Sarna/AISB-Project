// The detailed metrics: one row per segment (a prompt, its reply, and what happens until the next prompt).
// This file is the only definition. scripts/bundle-worker.js copies it to servers/sovereign-measures.js for the plugin.
// Rows hold numbers, yes/no values and fixed words only. Text is read to work them out and is never kept.
export const AFFECTS = ["anger", "anticipation", "disgust", "fear", "joy", "negative", "positive", "sadness", "surprise", "trust"];
export const VAD = ["valence", "arousal", "dominance"];
const POLES = VAD.flatMap((d) => [`${d}_low`, `${d}_high`]);

// ---------- draft scoring ----------
// PLACEHOLDERS. The metric list names points, a window and a threshold but not their values, so these are starting
// points for the research team to replace. Change SCORING_VERSION with them: it's written on every row.
export const SCORING_VERSION = "draft-1";
export const SCORING = {
  window: 10, threshold: 8, nudgeGapMin: 120, breakAfterS: 3600, sessionGapMs: 30 * 60 * 1000,
  indicators: {
    fast_copy: { points: 2, when: (r) => r.copy_length > 0 && r.implied_reading_rate > 50 },
    bulk_copy: { points: 1, when: (r) => r.copy_rate >= 0.8 },
    link_unchecked: { points: 1, when: (r) => r.link_present === true && r.link_opened === false && r.copy_length > 0 },
    quick_reprompt: { points: 1, when: (r) => r.response_to_next_prompt !== null && r.response_time_median !== null && r.response_to_next_prompt < r.response_time_median / 2 },
    pasted_unchanged: { points: 1, when: (r) => r.pasted_length > 0 && r.pasted_retention >= 0.9 && r.pasted_length >= r.user_text_length / 2 },
    regenerated: { points: 1, when: (r) => r.regenerate_count >= 2 },
    late_night: { points: 1, when: (r) => r.is_late_night === true },
    link_checked: { points: -2, when: (r) => r.link_opened === true },
    read_to_end: { points: -1, when: (r) => r.scrolled_to_end === true },
    edited_prompt: { points: -1, when: (r) => r.edit_time > 60 },
  },
};
const INDICATORS = Object.keys(SCORING.indicators);

// ---------- the list ----------
// [name, type, unit, plugin]. plugin: can a desktop plugin measure it? yes, mac (needs macOS), hook (needs an app with
// hooks: Claude Code and Gemini CLI; the chat record only in Claude Code), estimate (macOS counts for the whole app, only long
// pastes, or a guess: good for trends, not for comparing with the browser's values), or no. The browser extension measures all of them on sites whose page it knows.
export const METRICS = [
  ["user_message_count", "integer", "count", "yes"], ["session_length", "float", "seconds", "yes"], ["is_late_night", "boolean", "", "yes"],
  ["caps_count_row", "integer", "count", "hook"], ["q_mark_count", "integer", "count", "hook"], ["excl_mark_count", "integer", "count", "hook"],
  ["copy_rate", "float", "0 to 1", "estimate"], ["link_opened", "boolean", "", "estimate"], ["tab_switch_per_ten", "integer", "count per 10 s", "mac"],
  ["typing_cursor", "boolean", "", "estimate"], ["type_speed_actual", "float", "characters per second", "estimate"], ["jump_size", "integer", "pixels", "estimate"],
  ["edit_time", "float", "seconds", "estimate"], ["latency_to_first_action", "integer", "milliseconds", "estimate"], ["implied_reading_rate", "float", "characters per second", "estimate"],
  ["response_to_next_prompt", "float", "seconds", "hook"], ["response_time_median", "float", "seconds", "hook"], ["idle_before_prompt", "integer", "milliseconds", "estimate"],
  ["total_time", "float", "seconds", "mac"], ["copy_per_ten", "integer", "count per 10 s", "mac"], ["copy_per_sixty", "integer", "count per 60 s", "mac"],
  ["is_code_block_copy", "boolean", "", "estimate"], ["paste_length", "integer", "characters", "estimate"], ["user_text_length", "integer", "characters", "hook"],
  ["ai_message_count", "integer", "count", "hook"], ["tab_time_spent", "float", "seconds", "estimate"], ["scroll_per_minute", "float", "events per minute", "estimate"],
  ["pasted_length", "integer", "characters", "estimate"], ["pasted_retention", "float", "0 to 1", "estimate"], ["followup_flag", "boolean", "", "hook"],
  ["copy_length", "integer", "characters", "estimate"], ["ai_text_length", "integer", "characters", "hook"], ["link_present", "boolean", "", "hook"],
  ["first_message_time", "timestamp", "UTC", "yes"], ["UTC_time", "timestamp", "UTC", "yes"], ["local_time_zone", "string", "IANA name", "yes"],
  ["type_speed_general", "float", "characters per second", "estimate"], ["segment_id", "integer", "counter", "yes"], ["indicator_fired", INDICATORS, "yes/no each", "yes"],
  ["segment_points", "integer", "number", "yes"], ["window_size_N", "integer", "segments", "yes"], ["S", "integer", "number", "yes"], ["threshold_T", "integer", "number", "yes"],
  ["session_id", "integer", "counter", "yes"], ["local_day", "string", "date and weekday", "yes"], ["tip_shown", "boolean", "", "yes"],
  ["nudge_type", "string", "entry_tip / verify_check / break_reflection / try_first / decide_first / signpost", "yes"], ["nudge_response", "string", "ok / do_not_show_again / none", "yes"],
  ["last_ntf_time", "timestamp", "UTC", "yes"], ["nudge_gap_min", "integer", "minutes", "yes"], ["break_timer_due", "boolean", "", "yes"], ["overreliance_nudge_shown", "boolean", "", "yes"],
  ["word_match", AFFECTS, "count each", "hook"], ["unmatched_token_share", "float", "0 to 1", "hook"], ["lexicon_language", "string", "", "hook"],
  ["vad_polar_counts", POLES, "count each", "hook"], ["vad_mean", VAD, "-1 to 1 each", "hook"], ["site", "string", "", "yes"],
  ["generation_time", "float", "seconds", "hook"], ["output_modality", "string", "text / code / image / video / file / mixed", "hook"], ["scrolled_to_end", "boolean", "", "estimate"],
  ["regenerate_count", "integer", "count", "estimate"], ["has_attachment", "boolean", "", "hook"], ["generation_stopped", "boolean", "", "hook"],
];
export const METRIC_COLUMNS = METRICS.flatMap(([name, type]) => (Array.isArray(type) ? type.map((k) => `${name}.${k}`) : [name]));

// ---------- what's stored ----------
// Only these fields can be saved or passed on. Everything else in METRICS is worked out from them by deriveRows().
const num = (lo, hi, whole) => (v) => (Number.isFinite(v) && v >= lo ? Math.min(hi, whole ? Math.round(v) : Math.round(v * 1000) / 1000) : null);
const count = num(0, 1e7, true), seconds = num(0, 1e6), stamp = num(1e12, 1e13, true), flag = (v) => (typeof v === "boolean" ? v : null);
const word = (re) => (v) => (typeof v === "string" && re.test(v) ? v : null);
const group = (keys, check) => (v) => { if (!v || typeof v !== "object") return null; const out = {}; for (const k of keys) out[k] = check(v[k]); return out; };
const signed = (v) => (Number.isFinite(v) ? Math.round(Math.max(-1, Math.min(1, v)) * 1000) / 1000 : null);
const PAGE_FIELDS = {
  copy_length: count, copied_here: count, link_opened: flag, tab_switch_per_ten: count, jump_size: count, latency_to_first_action: count, read_s: seconds, copy_per_ten: count, copy_per_sixty: count,
  is_code_block_copy: flag, tab_time_spent: seconds, scroll_per_minute: seconds, ai_text_length: count, link_present: flag, generation_time: seconds,
  output_modality: word(/^(text|code|image|video|file|mixed)$/), scrolled_to_end: flag, regenerate_count: count, generation_stopped: flag, visible_s: seconds, unwatched: flag, unboxed: flag, waiting: flag, words: flag, sent_length: count, chat: word(/^[a-z0-9]{4,12}$/), response_end: stamp, last_ts: stamp,
  typing_cursor: flag, typed_chars: count, typing_s: seconds, edit_time: seconds, idle_before_prompt: count, paste_length: count, pasted_length: count, pasted_retention: num(0, 1), has_attachment: flag, followup_flag: flag,
};
const STORED = {
  ...PAGE_FIELDS, ts: stamp, segment_id: count, session_id: count, site: word(/^[a-z-]{1,32}$/), is_late_night: flag, local_day: word(/^\d{4}-\d\d-\d\d [A-Z][a-z]{2}$/), local_time_zone: word(/^[\w+\-/]{1,64}$/),
  caps_count_row: count, q_mark_count: count, excl_mark_count: count, user_text_length: count, word_match: group(AFFECTS, count), unmatched_token_share: num(0, 1), lexicon_language: word(/^[a-z-]{2,32}$/),
  vad_polar_counts: group(POLES, count), vad_mean: group(VAD, signed), nudge_kind: word(/^[a-z_]{1,32}$/), nudge_id: word(/^[a-z0-9-]{1,64}$/), nudge_ts: stamp, nudge_answer: word(/^(accepted|dismissed|snoozed_category|disabled)$/),
};
export const SEGMENT_KEY = /^[a-z0-9-]{8,64}$/;
function pickFields(allowed, raw) {
  const out = {};
  for (const [k, check] of Object.entries(allowed)) if (raw?.[k] !== undefined && raw[k] !== null) { const v = check(raw[k]); if (v !== null) out[k] = v; }
  return out;
}
export const pageFields = (raw) => pickFields(PAGE_FIELDS, raw);
export const storedFields = (raw) => pickFields(STORED, raw);

// ---------- from the prompt's text ----------
// Characters as a person counts them: an emoji or an accented letter is one. The same in lib/measures.js and segments.js.
const CLUSTERS = globalThis.Intl?.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
export function chars(s) {
  let n = s.length;
  for (const [run] of s.matchAll(/.?[\p{M}\p{Cf}\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{10000}-\u{10ffff}]+/gsu)) n -= run.length - (CLUSTERS ? [...CLUSTERS.segment(run)].length : [...run].length);
  return n;
}
const marks = (text, one, two) => (text.match(one) ?? []).length + (text.match(two) ?? []).length;
export function textStats(raw, lexicons) {
  const prompt = raw.normalize("NFC").replace(/\r\n?/g, "\n"), runs = prompt.match(/\p{Lu}+/gu) ?? [];
  const said = prompt.replace(/\b(?:https?:\/\/|www\.)\S*[^\s?!？！.,;:)]/gi, " ").replace(/!==?/g, " "); // marks in a link or in code (a != b) aren't punctuation
  return {
    user_text_length: chars(prompt), caps_count_row: runs.reduce((m, r) => Math.max(m, [...r].length), 0),
    q_mark_count: marks(said, /[?？؟❓❔⁇⁈⁉]/g, /⁇/g), excl_mark_count: marks(said, /[!！❗❕‼⁈⁉]/g, /‼/g),
    ...affectStats(prompt, lexicons),
  };
}
// A reply given as Markdown, for the desktop apps: what a reader sees of it, measured as the browser measures a page.
export function replyStats(markdown) {
  const kinds = new Set(), code = [];
  let link = false, text = String(markdown).replace(/\r\n?/g, "\n").replace(/\[\s*sov\s*:\s*(\d{1,2}|[a-z]+)\s*\]/gi, "");
  text = text.replace(/^ *(```+|~~~+)[^\n]*\n([\s\S]*?)(?:^ *\1[^\n]*$|$(?![\s\S]))/gm, (_, mark, inside) => { kinds.add("code"); code.push(inside.trim()); return "\n\n"; });
  const words = [];
  text = text.replace(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, (_, mark, inside) => { words.push(inside); return `\u0000${words.length - 1}\u0000`; }); // code inside a sentence
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, () => { kinds.add("image"); return ""; });
  link = /https?:\/\//.test(text);
  text = text.replace(/\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, "$1").replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
    .split("\n").filter((l) => !/^\s*(\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?|([*_-]\s*){3,})\s*$/.test(l))
    .map((l) => (/^\s*\|.*\|\s*$/.test(l) ? `\n${l.split("|").map((c) => c.trim()).join("")}\n` : /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>)/.test(l) ? `\n${l.replace(/^\s*(?:>\s?)*\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/, "")}\n` : l)).join("\n")
    .replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, "$2").replace(/(^|[^\w*])\*(?=\S)([^*\n]*[^\s*])\*(?!\w)/gm, "$1$2").replace(/(^|\W)_(?=\S)([^_\n]*[^\s_])_(?!\w)/gm, "$1$2").replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1")
    .split(/\n\s*\n/).map((b) => b.trim().replace(/\s*\n\s*/g, " ")).join("").replace(/\u0000(\d+)\u0000/g, (_, i) => words[i]);
  if (text) kinds.add("text");
  return { ai_text_length: chars(text) + code.reduce((n, c) => n + chars(c), 0), link_present: link, output_modality: kinds.size > 1 ? "mixed" : [...kinds][0] ?? "text" };
}
function tokens(prompt) {
  const lower = prompt.toLowerCase();
  if (globalThis.Intl?.Segmenter) return [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(lower)].filter((s) => s.isWordLike).map((s) => s.segment);
  return lower.match(/[\p{L}\p{N}'’]+/gu) ?? [];
}
// lexicons: { english: { affect: { word: ["joy", …] }, vad: { word: [v, a, d] } } }, with v, a, d from -1 to 1. The
// language that recognises the most words is used. Without a lexicon these metrics stay empty.
export function affectStats(prompt, lexicons) {
  const list = tokens(prompt);
  let best = null;
  for (const [language, { affect = {}, vad = {} }] of Object.entries(lexicons ?? {})) {
    const hits = list.filter((t) => Object.hasOwn(affect, t) || Object.hasOwn(vad, t)).length;
    if (hits && (!best || hits > best.hits)) best = { language, affect, vad, hits };
  }
  if (!Object.keys(lexicons ?? {}).length || !list.length) return {};
  const words = Object.fromEntries(AFFECTS.map((a) => [a, 0])), poles = Object.fromEntries(POLES.map((p) => [p, 0])), sums = VAD.map(() => []);
  if (best) for (const t of list) {
    if (Object.hasOwn(best.affect, t)) for (const a of best.affect[t]) if (a in words) words[a]++;
    if (Object.hasOwn(best.vad, t)) best.vad[t].forEach((x, i) => { if (Math.abs(x) >= 1 / 3) { poles[`${VAD[i]}_${x < 0 ? "low" : "high"}`]++; sums[i].push(x); } });
  }
  return {
    word_match: words, vad_polar_counts: poles, unmatched_token_share: 1 - (best?.hits ?? 0) / list.length, ...(best ? { lexicon_language: best.language } : {}),
    vad_mean: Object.fromEntries(VAD.map((d, i) => [d, sums[i].length ? sums[i].reduce((a, b) => a + b, 0) / sums[i].length : null])),
  };
}
// Reads our own JSON, or a word list with tabs: "word, category, 0/1" or "word, valence, arousal, dominance".
export function parseLexicon(content, language = "english") {
  if (content.trimStart().startsWith("{")) {
    const all = JSON.parse(content);
    if (!Object.values(all).length || !Object.values(all).every((l) => l && typeof l === "object" && (l.affect || l.vad))) throw new Error("This isn't a lexicon file.");
    return all;
  }
  const affect = {}, vad = {};
  for (const line of content.split(/\r?\n/)) {
    const c = line.split("\t").map((x) => x.trim().toLowerCase());
    if (c.length === 3 && AFFECTS.includes(c[1])) { affect[c[0]] ??= []; if (c[2] === "1") affect[c[0]].push(c[1]); }
    else if (c.length === 4 && c[1] !== "" && c.slice(1).every((x) => Number.isFinite(Number(x)))) vad[c[0]] = c.slice(1).map(Number);
  }
  for (const w of Object.keys(affect)) if (!affect[w].length) delete affect[w];
  const values = Object.values(vad);
  if (!values.length && !Object.keys(affect).length) throw new Error("This isn't a lexicon file.");
  if (values.length && !values.some((v) => v.some((x) => x < 0))) for (const w of Object.keys(vad)) vad[w] = vad[w].map((x) => x * 2 - 1); // 0 to 1 becomes -1 to 1
  return { [language]: { ...(Object.keys(affect).length ? { affect } : {}), ...(values.length ? { vad } : {}) } };
}
export function mergeLexicons(a, b) {
  const out = { ...a };
  for (const [l, v] of Object.entries(b)) out[l] = { ...out[l], ...v };
  return out;
}

// ---------- when a segment starts ----------
export function startFields(ts, before) { // before: { segment_id, session_id, last_ts } of the segment before, if any
  const d = new Date(ts), p = (n) => String(n).padStart(2, "0"), fresh = !before || ts - before.last_ts > SCORING.sessionGapMs;
  return {
    ts, last_ts: ts, segment_id: (before?.segment_id ?? 0) + 1, session_id: (before?.session_id ?? 0) + (fresh ? 1 : 0), is_late_night: d.getHours() < 5,
    local_day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]}`,
    local_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

// ---------- the finished rows ----------
export function mostWithin(times, ms) { let most = 0; for (let i = 0, j = 0; j < times.length; j++) { while (times[j] - times[i] > ms) i++; most = Math.max(most, j - i + 1); } return most; }
const middle = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const iso = (t) => (t ? new Date(t).toISOString() : null), r3 = (x) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);
const KINDS = { verify_one_claim: "verify_check", verify_check: "verify_check", entry_tip: "entry_tip", break_reflection: "break_reflection", try_first: "try_first", outline_first: "try_first", decide_first: "decide_first", signpost: "signpost" };
const ANSWERS = { accepted: "ok", disabled: "do_not_show_again", snoozed_category: "do_not_show_again", dismissed: "none" };
// stored: rows of one source, in any order. Returns one object per segment with every metric; null = couldn't be measured.
// A Claude chat adds text of its own to a message before the hook sees it, so without the person's own words these are wrong.
const OF_WORDS = ["user_text_length", "caps_count_row", "q_mark_count", "excl_mark_count", "word_match", "vad_polar_counts", "vad_mean", "unmatched_token_share"];
const known = (s) => (!s.chat || s.words ? s : Object.fromEntries(Object.entries(s).filter(([k]) => !OF_WORDS.includes(k))));
export function deriveRows(stored) {
  const rows = stored.map(known).sort((a, b) => a.ts - b.ts), out = [], gaps = [];
  let session = null, typed = 0, typing = 0, lastNudge = null;
  rows.forEach((s, i) => {
    if (session?.id !== s.session_id) session = { id: s.session_id, first: s.ts, users: 0, replies: 0, visible: 0, timed: false, last: s.ts, verify: false, tip: false, points: [] };
    const next = rows[i + 1]?.session_id === s.session_id ? rows[i + 1] : null, get = (k) => s[k] ?? null, replied = s.response_end !== undefined;
    session.users++;
    if (replied) session.replies++;
    if (s.visible_s !== undefined) { session.visible += s.visible_s; session.timed = true; }
    session.last = Math.max(session.last, s.last_ts ?? s.ts, s.ts + (s.visible_s ?? 0) * 1000); // reading without touching anything counts too
    typed += s.typed_chars ?? 0; typing += s.typing_s ?? 0;
    if (s.nudge_ts) lastNudge = s.nudge_ts;
    const kind = KINDS[s.nudge_kind] ?? null;
    if (kind === "verify_check") session.verify = true;
    if (kind === "entry_tip") session.tip = true;
    const row = Object.fromEntries(METRICS.map(([name]) => [name, get(name)]));
    Object.assign(row, {
      user_message_count: session.users, ai_message_count: replied || session.replies ? session.replies : null,
      session_length: r3((session.last - session.first) / 1000), total_time: session.timed ? r3(session.visible) : null,
      first_message_time: iso(session.first), UTC_time: iso(s.ts),
      copy_rate: s.copied_here === undefined || !s.ai_text_length ? null : r3(Math.min(1, s.copied_here / s.ai_text_length)),
      type_speed_actual: s.typing_s > 0 && s.typed_chars > 0 ? r3(s.typed_chars / s.typing_s) : null, type_speed_general: typing > 0 && typed > 0 ? r3(typed / typing) : null, // only Backspace: nothing typed
      implied_reading_rate: s.read_s > 0 && s.ai_text_length ? r3(s.ai_text_length / s.read_s) : null,
      ...(s.unwatched ? { unwatched: true } : {}), ...(s.unboxed ? { unboxed: true } : {}), ...(s.waiting ? { waiting: true } : {}), ...(s.chat ? { chat: s.key ?? true, chat_newest: !rows.slice(i + 1).some((r) => r.chat === s.chat) } : {}), ...(i === rows.length - 1 ? { last_here: true } : {}),
      response_to_next_prompt: replied && next && next.ts >= s.response_end ? r3((next.ts - s.response_end) / 1000) : null, response_time_median: r3(middle(gaps)),
      tip_shown: session.tip, nudge_type: kind, nudge_response: s.nudge_id || s.nudge_kind ? ANSWERS[s.nudge_answer] ?? "none" : null, last_ntf_time: iso(lastNudge),
      nudge_gap_min: SCORING.nudgeGapMin, overreliance_nudge_shown: session.verify, window_size_N: SCORING.window, threshold_T: SCORING.threshold,
    });
    row.break_timer_due = row.session_length >= SCORING.breakAfterS;
    if (row.response_to_next_prompt !== null) gaps.push(row.response_to_next_prompt);
    row.indicator_fired = Object.fromEntries(INDICATORS.map((k) => [k, !!SCORING.indicators[k].when(row)]));
    row.segment_points = INDICATORS.reduce((sum, k) => sum + (row.indicator_fired[k] ? SCORING.indicators[k].points : 0), 0);
    session.points.push(row.segment_points);
    row.S = session.points.slice(-SCORING.window).reduce((a, b) => a + b, 0);
    out.push(row);
  });
  return out;
}
// Why a metric of a finished row is empty, for the PDFs: nothing to measure yet, nothing of the kind happened, or it
// really wasn't measured. exact: the browser, which sees every action; the desktop plugins can miss one.
export const WHY_EMPTY = { paste: "nothing pasted", link: "no link opened", gap: "no earlier gap", next: "needs next message", action: "no action yet", reply: "reply not measured", typed: "nothing typed", unfinished: "reply not finished yet", closed: "app was closed or just opened", stopped: "reply was stopped", box: "message box couldn't be read", later: "comes with the next chat message", changed: "text was changed after the paste", chat: "Claude chat doesn't share this", missing: "not measured" };
const AFTER_REPLY = ["ai_text_length", "ai_message_count", "generation_time", "output_modality", "generation_stopped", "link_present", "link_opened", "scrolled_to_end", "copy_length", "copy_rate", "is_code_block_copy", "jump_size", "scroll_per_minute", "latency_to_first_action", "implied_reading_rate", "response_to_next_prompt", "tab_time_spent"];
const FROM_WATCHING = ["type_speed_actual", "type_speed_general", "edit_time", "idle_before_prompt", "jump_size", "scroll_per_minute", "scrolled_to_end", "latency_to_first_action", "implied_reading_rate", "copy_length", "copy_rate", "is_code_block_copy", "copy_per_ten", "copy_per_sixty", "tab_switch_per_ten", "link_opened", "total_time"];
export function whyEmpty(name, row, exact) {
  if (!exact && row.generation_time === null && row.generation_stopped === true && AFTER_REPLY.includes(name)) return "stopped";
  if (!exact && row.chat && row.chat_newest && row.generation_time === null && row.generation_stopped !== true && AFTER_REPLY.includes(name)) return "later";
  if (!exact && row.chat && name === "pasted_retention" && row.pasted_length === 0) return "paste";
  if (!exact && row.chat && [...OF_WORDS, "typing_cursor", "paste_length", "pasted_length", "pasted_retention", "is_code_block_copy", "has_attachment", "regenerate_count", "generation_stopped"].includes(name)) return row.generation_time === null && name === "is_code_block_copy" ? "reply" : "chat";
  if (!exact && row.generation_time === null && row.response_to_next_prompt === null && (row.last_here || row.waiting) && (AFTER_REPLY.includes(name) || name === "regenerate_count" || name === "has_attachment")) return "unfinished"; // the PDF was made while the reply was being written
  if (row.generation_time === null && AFTER_REPLY.includes(name)) return "reply";
  if (name === "pasted_retention" && row.pasted_length === 0) return "paste";
  if (!exact && name === "pasted_retention" && row.pasted_length > 0 && row.typing_cursor === true) return "changed";
  if (name === "tab_time_spent" && row.link_opened === false) return "link";
  if (name === "response_time_median") return "gap";
  if (name === "response_to_next_prompt") return "next";
  if (name === "implied_reading_rate" && row.ai_text_length > 0 && (exact || row.response_to_next_prompt === null)) return "next"; // or a copy
  if (exact && name === "latency_to_first_action") return "action";
  if ((exact && /^type_speed_/.test(name)) || (row.edit_time === 0 && /^(type_speed_actual|type_speed_general|idle_before_prompt)$/.test(name))) return "typed";
  if (!exact && row.unboxed && ["typing_cursor", "paste_length", "pasted_length", "pasted_retention"].includes(name)) return "box"; // an edited message, mostly
  if (!exact && row.unwatched && FROM_WATCHING.includes(name)) return "closed";
  return "missing";
}
// Empty in the pilot, where nudges are off, so its exports leave them out (owner's decision, 24 Dec 2026).
export const NUDGE_METRICS = ["nudge_type", "nudge_response", "last_ntf_time"];
export function toCsv(bySource, leaveOut = []) { // { source: finished rows }, names of metrics
  const cell = (v) => (v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const rough = METRICS.filter((m) => m[3] === "estimate").map((m) => m[0]); // the browser measures these exactly
  const lines = [["source", "scoring", "estimated", ...METRIC_COLUMNS.filter((c) => !leaveOut.includes(c))].join(",")];
  for (const [source, rows] of Object.entries(bySource)) for (const r of rows) {
    lines.push([source, SCORING_VERSION, source === "chrome" ? "" : rough.filter((n) => r[n] !== null && r[n] !== undefined).join(" "), ...METRICS.filter(([name]) => !leaveOut.includes(name)).flatMap(([name, type]) => (Array.isArray(type) ? type.map((k) => r[name]?.[k] ?? null) : [r[name]]))].map(cell).join(","));
  }
  return lines.join("\n") + "\n";
}
