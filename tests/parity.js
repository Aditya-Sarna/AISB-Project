// The same conversations through Claude Code and through an ordinary Claude chat: every metric in the PDF must come out the same, and
// right. Three copies of the code stand for three places: Claude Code on this Mac, the chat's computer in the cloud, and this Mac when
// the chat's labels arrive. The clock is moved by hand, so hours pass in seconds. The right values are worked out here, not by the code.
// node tests/parity.js; PLUGIN=<built Claude plugin>, SEED=<number>, CHATS=<how many>
"use strict";
process.env.PILOT = "1"; delete process.env.SOVEREIGN_EDITION;
const { ROOT, check, tmp } = require("./helpers"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const P = process.env.PLUGIN || path.join(ROOT, "dist", "claude", "sovereign"), FROM = Number(process.env.SEED || 1), CHATS = Number(process.env.CHATS || 25);
function place() { // the plugin's code with a folder of its own
  const dir = (process.env.SOVEREIGN_DIR = tmp()); for (const k of Object.keys(require.cache)) if (k.startsWith(fs.realpathSync(P))) delete require.cache[k];
  const at = (n) => require(path.join(P, "servers", `sovereign-${n}.js`)); return { dir, S: at("segments"), store: at("store"), M: at("measures"), pdf: at("pdf"), chat: at("chat"), prompts: at("prompts") };
}
let clock = 0; const real = Date.now; Date.now = () => clock || real();
const bad = {}, seen = {}, empty = {}; let compared = 0, messages = 0;
const APPROX = { type_speed_actual: 0.15, type_speed_general: 0.15 }, ALLOWED = { pasted_retention: (c, t) => t.pasted > 0 && t.moved, is_code_block_copy: (c, t) => t.kind === "mixed" && t.copied > 0 };
const miss = (k, what) => { (bad[k] ??= []).push(what); };
for (let seed = FROM; seed < FROM + CHATS; seed++) {
  let n = seed * 7919 + 13; const rnd = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; }, int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), yes = (p) => rnd() < p, pick = (l) => l[int(0, l.length - 1)];
  const code = place(), cloud = place(), mac = place(), record = path.join(tmp(), "code.jsonl"), none = path.join(tmp(), "none.jsonl"); fs.writeFileSync(record, "");
  let t = new Date(2026, 11, 20, pick([1, 9, 14, 23]), int(0, 59)).getTime(), frontFrom = t; const input = [], events = [], truth = [];
  const note = (ts, o) => fs.appendFileSync(record, JSON.stringify({ timestamp: new Date(ts).toISOString(), ...o }) + "\n");
  const away = (ms) => { input.push({ kind: "front", ts: frontFrom, end: t }); events.push({ type: "switch", ts: t + 5, app: "Claude" }); t += ms; frontFrom = t; };
  input.push({ kind: "on", ts: t, app: "", count: 1 }); t += int(500, 4000);
  let old = null, parent = 0; const count = int(4, 9);
  for (let i = 0; i < count; i++) {
    const T = { away: 0 }, again = i > 0 && yes(0.1) && !old.stopped, typed = again ? 0 : int(8, 90);
    const own = again ? "" : Array.from({ length: typed }, () => pick([..."abcdefg hijk LMNO?!. éü"])).join("").replace(/^\s|\s$/g, "x").replace(/ (?= )/g, "y"), pasted = again || !yes(0.25) ? "" : pick(["Pasted: ", "FROM elsewhere? "]).repeat(int(4, 40)).trim();
    T.text = again ? old.text : own + pasted; T.attached = !again && yes(0.2);
    // writing
    const first = t; let typing = 0;
    if (again) { t += int(300, 2000); input.push({ kind: "click", ts: t }); t += 50; }
    else {
      const parts = typed > 30 && yes(0.4) ? [int(10, typed - 10)] : []; if (parts.length) parts.push(typed - parts[0]); else parts.push(typed);
      for (const [k, c] of parts.entries()) { if (k) { t += int(2500, 6000); if (yes(0.6)) { input.push({ kind: "click", ts: t }); T.moved = true; t += 400; } } const ms = c * int(110, 260), lead = 1; input.push({ kind: "keys", ts: t, end: t + ms, count: c, lead }); typing += ms; t += ms; }
      if (pasted) t += int(300, 1500); t += int(60, 900);
      if (i) code.S.logInput({ kind: "draft", app: "Claude", ts: t, first, typed: typed, typing_ms: typing, moved: !!T.moved, ...(pasted ? { paste_last: pasted.length, paste_total: pasted.length, kept: 1 } : {}) });
    }
    T.sent = t; T.edit = again ? 0 : (t - first) / 1000; T.speed = again ? null : typed / (typing / 1000); T.pasted = pasted.length;
    clock = t; const ref = crypto.createHash("md5").update(`${seed} ${i}`).digest("hex").slice(0, 8), before = cloud.S.openOf("claude", "chat");
    if (!again) parent = i; note(t, { type: "user", parentUuid: `p${parent}`, message: { content: T.attached ? [{ type: "text", text: T.text }, { type: "image" }] : T.text } });
    code.S.onPrompt("claude", "chat", T.text, t, record);
    cloud.S.onPrompt("claude", "chat", `<added>\nTODAY is it?! ${"x".repeat(i ? 90 : 1200)}\n</added>\n${T.text}`, t, none);
    const numbers = cloud.S.chatCode("claude", "chat", before, none);
    clock = t + int(900, 3500); mac.S.onLogged("claude", null, { ref, numbers, message: { text: T.text, attachment: T.attached } });
    // the reply
    T.kind = pick(["text", "text", "link", "code", "mixed"]); T.reply = { text: "Plain words, ".repeat(int(2, 30)).trim(), link: "Look [here](https://example.com/a) please.", code: "```js\nlet a = 1;\nlet b = 2;\n```", mixed: "Try it:\n\n```js\nlet a = 1;\n```" }[T.kind]; T.shown = { text: T.reply, link: "Look here please.", code: "let a = 1;\nlet b = 2;", mixed: "Try it:let a = 1;" }[T.kind];
    T.stopped = yes(0.1); const took = int(3800, yes(0.05) && i < count - 1 ? 2400e3 : 40e3); t += took; clock = t;
    if (T.stopped) note(t, { type: "user", parentUuid: "s", message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } });
    else { T.end = t; code.S.onResponse("claude", "chat", T.reply, t, record); cloud.S.onResponse("claude", "chat", T.reply, t, none); T.took = took / 1000; }
    // reading it
    const from = t; T.copied = 0; T.scrolls = 0; T.jump = 0; T.copies = 0; let act = null; const did = () => { act ??= t; };
    t += int(1200, 5000); let above = 0; T.bottom = true;
    for (let k = int(0, 2); k > 0; k--) { const px = pick([-300, -120, 400]); did(); input.push({ kind: "scroll", ts: t, end: t + 200, px, jump: Math.abs(px) }); T.scrolls++; T.jump = Math.max(T.jump, Math.abs(px)); t += int(700, 2500); }
    if (!T.stopped && yes(0.35)) { const share = pick([0.25, 0.5, 1]), len = Math.round([...T.shown].length * share); T.copied = len; T.copies = 1; T.code = T.kind === "code"; input.push({ kind: "copied", ts: t, count: len, share, codeCopy: true }); events.push({ type: "copy", ts: t, app: "Claude", count: 1 }); t += int(500, 3000); }
    if (!T.stopped && T.kind === "link" && yes(0.6)) { did(); input.push({ kind: "click", ts: t }); t += 100; input.push({ kind: "link", ts: t }); T.opened = int(1800, 30000); away(T.opened); t += int(200, 900); }
    else if (yes(0.15)) { t += 200; away(int(2000, 60000)); t += int(200, 900); }
    if (yes(0.06)) { away(45 * 60e3); T.brk = true; }
    T.act = act && T.end ? act - T.end : null; T.read = t; t += int(300, 6000); truth.push(T); old = T;
  }
  input.push({ kind: "front", ts: frontFrom, end: t });
  for (const r of input) { const { codeCopy, share, ...x } = { app: "Claude", ...r }, T = truth.findLast((m) => m.sent < r.ts); code.S.logInput({ ...x, ...(share !== undefined ? { share, code: T?.code || (T?.kind === "mixed" && !!codeCopy) } : {}) }); mac.S.logInput(x); }
  for (const e of events) for (const p of [code, mac]) p.store.append(e.type === "copy" ? "claude-desktop" : "claude-desktop", e);
  clock = t + 1000;
  const A = code.S.finished().claude, C = mac.S.finished().claude, words = mac.prompts.readAll();
  if (A.length !== truth.length || C.length !== truth.length) { miss("rows", `${seed}: ${truth.length} sent, ${A.length} code, ${C.length} chat`); continue; }
  let hazy = false; // a pasted text with typing before it may have been changed: from then on the points can differ
  for (const [i, T] of truth.entries()) {
    hazy ||= !!(T.pasted && T.moved);
    const a = A[i], c = C[i], where = `${seed}.${i + 1}`, last = i === truth.length - 1; messages++;
    if (words[i]?.prompt !== T.text) miss("words", where);
    const next = truth[i + 1], up = T.text.match(/\p{Lu}+/gu) ?? [];
    const right = { user_text_length: [...T.text].length, caps_count_row: Math.max(0, ...up.map((x) => x.length)), q_mark_count: T.text.split("?").length - 1, excl_mark_count: T.text.split("!").length - 1, has_attachment: T.attached, UTC_time: new Date(T.sent).toISOString(), segment_id: i + 1, user_message_count: undefined, pasted_length: T.pasted, paste_length: T.pasted, ...(T.pasted && !T.moved ? { pasted_retention: 1 } : {}), ...(T.copied && T.kind !== "mixed" && !last ? { is_code_block_copy: T.kind === "code" } : {}), regenerate_count: undefined, edit_time: T.edit, typing_cursor: T.edit ? !!T.moved : undefined, type_speed_actual: T.speed ?? undefined,
      ...(last && !T.stopped ? {} : { generation_stopped: T.stopped }), ...(T.stopped || last ? {} : { generation_time: T.took, output_modality: { link: "text" }[T.kind] ?? T.kind, link_present: T.kind === "link", copy_length: T.copied, link_opened: !!T.opened, response_to_next_prompt: next && a.session_id === A[i + 1].session_id ? (next.sent - T.end) / 1000 : undefined, ...(T.opened ? { tab_time_spent: T.opened / 1000 } : {}), ...(T.shown ? { ai_text_length: T.shown.length } : {}) }) };
    for (const [name] of code.pdf.PRINTED) {
      if (last && c[name] === null && mac.M.whyEmpty(name, c, false) === "later") continue; // known: a reply's numbers come with the next message
      const x = JSON.stringify(a[name]), y = JSON.stringify(c[name]), close = (p, q, by = APPROX[name] ?? 0) => p === q || (typeof p === "number" && typeof q === "number" && Math.abs(p - q) <= Math.max(by * Math.abs(p), name === "pasted_length" || name === "paste_length" ? 5 : 0.0011));
      if (ALLOWED[name]?.(c, T)) { empty[name] = (empty[name] ?? 0) + 1; continue; }
      if (last && ["indicator_fired", "ai_message_count", "S", "segment_points"].includes(name)) continue; // these wait for the last reply too
      if (hazy && ["indicator_fired", "S", "segment_points"].includes(name)) { empty[name] = (empty[name] ?? 0) + 1; continue; }
      compared++; seen[name] = (seen[name] ?? 0) + (c[name] !== null);
      if (!(x === y || close(a[name], c[name]))) miss(name, `${where} code ${x} chat ${y}${right[name] !== undefined ? ` right ${JSON.stringify(right[name])}` : ""}`);
      for (const [who, row] of [["code", a], ["chat", c]]) if (right[name] !== undefined && !close(right[name], row[name], APPROX[name] ?? (name === "edit_time" ? 0.02 : 0))) miss(`${name} (${who})`, `${where} ${JSON.stringify(row[name])} right ${JSON.stringify(right[name])}`);
      if (c[name] === null && mac.M.whyEmpty(name, c, false) === "missing") miss(`${name} "not measured"`, where);
    }
  }
  for (const p of [code, cloud, mac]) fs.rmSync(p.dir, { recursive: true, force: true });
}
for (const [k, l] of Object.entries(bad)) check(k, false, `${l.length} times: ${l.slice(0, 3).join("; ")}`);
check(`${messages} messages in ${CHATS} conversations, ${compared} values: Code and chat agree, and both are right`, !Object.keys(bad).length);
check("every metric had a value at least once", Object.values(seen).every(Boolean), Object.entries(seen).filter(([, v]) => !v).map(([k]) => k).join());
if (Object.keys(empty).length) console.log(`(left out, as a chat can't tell: ${JSON.stringify(empty)})`);
