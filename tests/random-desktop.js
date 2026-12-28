// Random sessions for the desktop side; the right answers are worked out here, not with Sovereign's code. SEED=<n>,
// PLUGIN=<folder> tests another version. 1: messages and Markdown replies through every app's real hook. 2: writing in
// Claude's message box. 3: whole histories, for what is worked out from stored rows (the plugins' and the browser's copy).
"use strict";
const { check, tmp, ROOT, logPrompt } = require("./helpers"), path = require("path"), { spawnSync } = require("child_process"), { pathToFileURL } = require("url");
const HOME = process.env.PLUGIN || ROOT; process.env.SOVEREIGN_DIR = tmp();
const at = (f) => require(path.join(HOME, "servers", f)), M = at("sovereign-measures"), store = at("sovereign-store"), segments = at("sovereign-segments"), { addInput, cleanInput } = at("sovereign-input"), { ofReply } = at("sovereign-copied");
store.updateSettings((s) => { Object.assign(s.settings, { researchMetrics: true, trackActivity: true, trackCopies: true }); });
let seed = (Number(process.env.SEED) || 1) * 7919;
const R = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(R() * (b - a + 1)), chance = (p) => R() < p, one = (l) => l[int(0, l.length - 1)], many = (n, f) => Array.from({ length: n }, f), words = (l, a, b = a) => many(int(a, b), () => one(l)).join(" ");
const PLAIN = "here is what the report shows and how each part fits together with some more words".split(" "), SAID = "why does this fail please tell NASA WOW ok? really?! no! AND snake_case UNESCO hmm it's 3.5".split(" ");
const tally = {}; let bad = {};
function compare(where, want, got) { for (const [m, w] of Object.entries(want)) { const g = got?.[m], known = w?.within !== undefined ? w.is : w, ok = typeof known === "number" && typeof g === "number" ? Math.abs(g - known) <= (w?.within ?? 0.0011) : g === known; tally[where] ??= [0, 0]; tally[where][1]++; if (ok) tally[where][0]++; else (bad[where] ??= []).push(`${m} known ${known} recorded ${g}`); } }
const done = (where, what) => check(`${where}: ${what}`, !bad[where], (bad[where] ?? []).slice(0, 6).join("; "));

// ---------- 1 ----------
function message(unique) {
  const parts = many(int(1, 5), () => R() < 0.12 ? { s: "https://a.co/x?b=1&c=!d", link: true } : R() < 0.1 ? { s: "👍🏽" } : R() < 0.1 ? { s: "\n" } : { s: words(SAID, 1, 6) });
  parts.push({ s: unique });
  const text = parts.map((p) => p.s).join(" "), own = parts.filter((p) => !p.link).map((p) => p.s).join(" "), n = (c) => own.split(c).length - 1;
  return { text, want: { user_text_length: parts.reduce((a, p) => a + (p.s === "👍🏽" ? 1 : p.s.length), 0) + parts.length - 1, caps_count_row: Math.max(...text.split(/[^A-Z]/).map((x) => x.length)), q_mark_count: n("?"), excl_mark_count: n("!") } };
}
function reply() { // Markdown, and what a reader sees of it
  const blocks = many(int(1, 6), () => {
    const k = int(0, 8), a = words(PLAIN, 2, 12), b = words(PLAIN, 1, 4), c = words(PLAIN, 1, 5);
    if (k === 0) return [`${"#".repeat(int(1, 4))} ${a}`, a];
    if (k === 1) return [`${a} **${b}** ${c}`, `${a} ${b} ${c}`];
    if (k === 2) return [`- ${a}\n- *${b}*\n  - ${c}`, a + b + c];
    if (k === 3) return [`1. ${a}\n2. ${b}`, a + b];
    if (k === 4) { const code = `let x = ${int(1, 99)}; // ${b}\n\nif (x > 1) return "*${c}*";`; return ["```" + one(["js", "", "python"]) + "\n" + code + "\n```", code, "code"]; }
    if (k === 5) return [`${a} [${b}](https://x.y/${int(1, 99)}) ${c}`, `${a} ${b} ${c}`, "text", true];
    if (k === 6) return [`| ${b} | ${c} |\n| --- | :---: |\n| ${a} | \`x_y\` |`, b + c + a + "x_y"];
    if (k === 7) return [`> ${a}\n> ${b}`, null, "text", false, [a, b]];
    return [`${a}\n${b} \`a * b\` 👍`, `${a} ${b} a * b #`];
  });
  const size = (b) => (b[4] ? b[4][0].length + b[4][1].length : b[1].length), kinds = new Set(blocks.map((b) => b[2] ?? "text"));
  return { text: blocks.map((b) => b[0]).join("\n\n") + (chance(0.5) ? "\n\n[sov:12]" : ""), want: { ai_text_length: blocks.reduce((n, b) => n + size(b), 0), link_present: blocks.some((b) => b[3]), output_modality: kinds.size > 1 ? "mixed" : [...kinds][0] } };
}
const claude = [(s, p) => ({ hook_event_name: "UserPromptSubmit", session_id: s, prompt: p }), (s, r) => [{ hook_event_name: "Stop", session_id: s, last_assistant_message: r }]];
const APPS = {
  claude, chatgpt: claude,
  gemini: [(s, p) => ({ hook_event_name: "BeforeAgent", session_id: s, prompt: p }), (s, r) => [{ hook_event_name: "AfterAgent", session_id: s, prompt_response: r }]],
  cursor: [(s, p) => ({ hook_event_name: "beforeSubmitPrompt", conversation_id: s, prompt: p }), (s, r) => [{ hook_event_name: "afterAgentResponse", conversation_id: s, text: r }, { hook_event_name: "stop", conversation_id: s, status: "completed", loop_count: 0 }]],
  antigravity: [(s, p) => ({ hookEventName: "PreInvocation", conversationId: s, lastUserInput: p, invocationNum: 0 }), (s) => [{ hookEventName: "Stop", conversationId: s, fullyIdle: true, terminationReason: "NO_TOOL_CALL" }]],
};
for (const [app, [ask, answer]] of Object.entries(APPS)) {
  const fire = (j) => spawnSync(process.execPath, [path.join(HOME, "hooks", "prompt-reminder.js"), app], { input: JSON.stringify(j), env: process.env, encoding: "utf8" }), wants = [], sent = [], chats = new Set();
  for (let i = 0; i < 16; i++) {
    const chat = `${app}-chat-${int(1, 4)}`, m = message(`m${i}`), r = reply();
    const a = Date.now(); fire(ask(chat, m.text)); const b = Date.now(); if (chance(0.3)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, int(100, 900));
    const stopped = chance(0.12), c = Date.now(); if (!stopped) answer(chat, r.text).forEach(fire); const d = Date.now();
    wants.push({ ...m.want, followup_flag: chats.has(chat), user_message_count: i + 1, ...(stopped ? { generation_time: null, ai_text_length: null } : { ...(app === "antigravity" ? { ai_text_length: null, link_present: null } : r.want), generation_time: { is: ((c + d) / 2 - (a + b) / 2) / 1000, within: (b - a + d - c) / 2000 + 0.01 } }) });
    chats.add(chat); sent.push([chat, m.text]);
  }
  const rows = segments.finished()[app]; compare(app, { rows: 16 }, { rows: rows.length }); wants.forEach((w, i) => { compare(app, w, rows[i]); logPrompt({ suite: "desktop", app, case: sent[i][0], message: i + 1, prompt: sent[i][1], expected: w, recorded: rows[i] }); }); done(app, "16 random messages and replies");
}

(async () => {
  // ---------- 2 ----------
  const { newDraft, edit, finish } = await import(pathToFileURL(path.join(HOME, "hooks", "draft.mjs"))), T = new Date(2026, 5, 10, 12).getTime(), t = (s) => T + Math.round(s * 1000);
  const CUT = "river stone cloud lamp forest violin copper meadow harbor candle ribbon tunnel orchid saddle magnet pepper walnut anchor".split(" ");
  for (let i = 0; i < 60; i++) {
    let s = 100 + R() * 20, text = "", caret = 0, moved = false, first = 0, kept = 1, off = false, empty = 0; const d = newDraft(), keys = [], pastes = [], away = [];
    const put = (x, key, a = caret, b = caret) => { edit(d, { text, cursor: caret, start: a, end: b, inputText: x, ...(key ? { key } : {}) }, t(s)); text = text.slice(0, a) + x + text.slice(b); caret = a + x.length; first ||= s; };
    const type = (x) => { for (const c of x) { s += 0.08 + R() * 0.2; put(c, c); keys.push([s, 1]); } };
    for (let n = int(1, 6); n; n--) {
      const k = R();
      if (k < 0.45) type((text ? " " : "") + words(SAID, 1, 4));
      else if (k < 0.7 && !off) {
        s += 0.5; const x = (text ? " " : "") + words(CUT, 5, 30); if (caret === text.length) { put(x); pastes.push(x.length);
          if (pastes.length === 1 && chance(0.4)) { const l = x.trim().split(" "), o = int(1, l.length - 2), len = l.slice(-o).join(" ").length + 1; s += 0.7; put("", "backspace", caret - len, caret); keys.push([s, 0]); kept = (l.length - o) / l.length; off = true; } }
      } else if (k < 0.8) s += 2.5 + R() * 20; // thinking
      else if (k < 0.9 && first) { s += 0.1; away.push([s, s + 5 + R() * 20]); s = away.at(-1)[1] + 2.1; }
      else if (/\w{4}$/.test(text) && keys.length > 4 && !pastes.length) { edit(d, { text, cursor: caret, start: caret - 2, end: caret - 2, inputText: "" }, t(s)); caret -= 2; s += 0.3; const was = caret; edit(d, { text, cursor: was, start: was, end: was, inputText: "q", key: "q" }, t(s)); text = text.slice(0, was) + "q" + text.slice(was); caret = was + 1; keys.push([s, 1]); moved = true; s += 0.1; edit(d, { text, cursor: caret, start: text.length, end: text.length, inputText: "" }, t(s)); caret = text.length; }
    }
    type(`${text ? " " : ""}m${i}`); s += R() * 5;
    keys.forEach((k) => { k[0] = Math.round(k[0] * 1000) / 1000; }); let c = 0, sec = 0; keys.forEach(([a, n], j) => { const g = a - (keys[j - 1]?.[0] ?? -1e9); if (g < 2) { c += n; sec += g; } });
    const row = (n, a, x) => ({ ...M.startFields(t(a)), segment_id: n, session_id: 1, ...x }), fronts = []; let from = 0; for (const [a, b] of away) { fronts.push([from, a]); from = b; } fronts.push([from, 900]);
    const draft = { ...finish(d, text, t(s)), kind: "draft", app: "Claude" }, input = [{ kind: "on", app: "", ts: t(-1), count: 1 }, ...fronts.map(([a, b]) => ({ kind: "front", app: "Claude", ts: t(a), end: t(b) })), draft, { kind: "keys", app: "Claude", ts: t(first), end: t(s), count: keys.length }].map(cleanInput).filter(Boolean);
    const got = M.deriveRows(addInput([row(1, 10, { response_end: t(20), ai_text_length: 500 }), row(2, s, { response_end: t(s + 9), ai_text_length: 10 })], input))[1], total = pastes.reduce((a, b) => a + b, 0), gone = pastes.length && kept < 0.0999;
    if (!moved || keys.length) compare("claude's box", { typing_cursor: moved, type_speed_actual: { is: c / sec, within: 0.05 }, edit_time: { is: s - first - away.reduce((n, [a, b]) => n + b - a, 0), within: 0.05 }, idle_before_prompt: { is: (first - 20) * 1000, within: 5 }, pasted_length: gone ? 0 : total, paste_length: gone ? 0 : pastes.at(-1) ?? 0, pasted_retention: !total || gone ? null : { is: pastes.length > 1 ? (pastes[0] * kept + (total - pastes[0])) / total : kept, within: 0.002 } }, got.pasted_length === null ? { ...got, pasted_length: 0, paste_length: 0 } : got);
  }
  done("claude's box", "60 messages written at random");
  // the share of a reply that was copied
  for (let i = 0; i < 60; i++) { const l = many(int(6, 40), (_, j) => `${one(CUT)}${j}`), a = int(0, l.length - 3), b = int(a + 2, l.length), md = l.map((w, j) => (j % 5 === 2 ? `**${w}**` : w)).join(" "), all = l.join(" "), x = l.slice(a, b).join(" "); compare("copies", { share: { is: x.length / all.length, within: 0.02 }, from: { is: all.indexOf(x) / all.length, within: 0.02 } }, ofReply(x, md)); } // letters and digits only: an estimate
  done("copies", "60 parts of a reply");

  // ---------- 3 ----------
  const web = await import(pathToFileURL(path.join(HOME, "extension", "lib", "measures.js")));
  const med = (l) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), h = Math.floor(s.length / 2); return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  for (const [who, X] of [["history, desktop", M], ["history, browser", web]]) {
    const state = seed;
    for (let i = 0; i < 25; i++) {
      const raw = [], want = []; let now = 1000, last = null, session = 0, seg = 0, S = null, gaps = [], tc = 0, ts = 0;
      for (let n = int(2, 25); n; n--) {
        const start = X.startFields(t(now), last), fresh = last === null || t(now) - last.last_ts > 1800e3; if (fresh) { session++; S = { first: now, end: now, users: 0, replies: 0, visible: 0, points: [] }; } seg++;
        const r = { ...start }, w = { segment_id: seg, session_id: session, user_message_count: ++S.users }, len = int(1, 3000), prev = raw.at(-1), pw = want.at(-1);
        if (pw) pw.response_to_next_prompt = !fresh && prev.response_end && t(now) >= prev.response_end ? (t(now) - prev.response_end) / 1000 : null;
        if (pw?.response_to_next_prompt !== undefined && pw?.response_to_next_prompt !== null) gaps.push(pw.response_to_next_prompt);
        w.response_time_median = med(gaps);
        const typing = chance(0.8) ? int(1, 40) : 0; Object.assign(r, { typed_chars: typing * int(2, 9), typing_s: typing }); tc += r.typed_chars; ts += typing;
        w.type_speed_actual = typing ? r.typed_chars / typing : null; w.type_speed_general = ts ? tc / ts : null;
        const gen = int(1, 60), used = int(0, 400), copied = chance(0.4) ? int(1, len) : 0, read = chance(0.7) ? int(1, 200) : 0; let endS = now;
        if (chance(0.85)) { S.replies++; endS = now + gen; Object.assign(r, { response_end: t(endS), ai_text_length: len, generation_time: gen, copied_here: copied, copy_length: copied, ...(read ? { read_s: read } : {}) }); w.copy_rate = copied / len; w.implied_reading_rate = read ? len / read : null; } else { w.copy_rate = null; w.implied_reading_rate = null; }
        w.ai_message_count = S.replies || null;
        r.visible_s = used; r.last_ts = t(endS + used); S.visible += used; S.end = Math.max(S.end, endS + used); w.total_time = S.visible; w.session_length = S.end - S.first; w.break_timer_due = w.session_length >= 3600; w.first_message_time = new Date(t(S.first)).toISOString();
        const h = new Date(t(now)).getHours(); w.is_late_night = h < 5; w.UTC_time = new Date(t(now)).toISOString();
        raw.push(r); want.push(w); last = r; now += gen + (chance(0.1) ? int(1700, 5000) : int(1, 500)) + used;
      }
      want.at(-1).response_to_next_prompt = null;
      const got = X.deriveRows(raw); want.forEach((w, j) => compare(who, w, got[j]));
      for (const id of new Set(got.map((r) => r.session_id))) { const p = got.filter((r) => r.session_id === id); p.forEach((r, j) => compare(who, { S: p.slice(Math.max(0, j - 9), j + 1).reduce((n, q) => n + q.segment_points, 0) }, r)); }
    }
    done(who, "25 random days"); seed = state;
  }
  for (const [k, [a, b]] of Object.entries(tally)) console.log(`${k}: ${a} of ${b} values right`);
})();
