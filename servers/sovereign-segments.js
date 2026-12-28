// The detailed metrics on this computer (see sovereign-measures.js for the list). Off unless settings.researchMetrics.
// metrics/<source>.<YYYY-MM>.jsonl holds partial rows; lines with the same key belong to one segment and later values win.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DECISIONS } = require("./sovereign-labels");
const store = require("./sovereign-store");
const M = require("./sovereign-measures");
const { cleanInput, addInput } = require("./sovereign-input");
const transcript = require("./sovereign-transcript"), chat = require("./sovereign-chat"), asked = require("./sovereign-asked"), prompts = require("./sovereign-prompts");
const DIR = path.join(store.DIR, "metrics"), LEXICON = path.join(store.DIR, "lexicon.json");
const FILE = /^([a-z0-9][a-z0-9-]{0,31})\.(\d{4})-(\d{2})\.jsonl$/;
const APPS = { claude: ["claude"], "claude-desktop": ["claude"], chatgpt: ["chatgpt", "codex"], gemini: ["gemini"], antigravity: ["antigravity"], cursor: ["cursor"] };
const HOOK_WAIT = 10 * 60 * 1000;

const isOn = () => { try { const s = store.readSettings().settings; return s.researchMetrics && !s.paused; } catch { return false; } };
const INPUT = "input"; // metrics/input.<YYYY-MM>.jsonl: what the macOS watcher saw. Not an app, so readStored() skips it.
const readsText = () => { try { return wantsText(store.readSettings().settings); } catch { return false; } };
const wantsText = (s) => s.researchMetrics && s.trackActivity && s.trackCopies && s.copiedText && !s.paused;
const files = () => { try { return fs.readdirSync(DIR).map((n) => [n, FILE.exec(n)]).filter(([, m]) => m).map(([name, m]) => ({ name, source: m[1], end: new Date(Number(m[2]), Number(m[3]), 1).getTime() })); } catch { return []; } };
// Until the user adds a real word list, a small one of our own. Its rows say "english-starter", so they can be told apart.
const lexicons = () => store.readJson(LEXICON).value ?? store.readJson(path.join(__dirname, "lexicon-starter.json")).value ?? null;

function log(source, rows) { // rows: { key, ts, … }; ts is the segment's start, so all its lines go to one file
  const byMonth = {};
  for (const raw of rows) {
    if (!M.SEGMENT_KEY.test(raw.key)) continue;
    const row = M.storedFields(raw);
    if (row.ts) (byMonth[store.dayKey(row.ts).slice(0, 7)] ??= []).push(JSON.stringify({ key: raw.key, ...row }) + "\n");
  }
  store.ensureDir(DIR);
  for (const [month, lines] of Object.entries(byMonth)) fs.appendFileSync(path.join(DIR, `${store.normaliseSource(source)}.${month}.jsonl`), lines.join(""), { mode: 0o600 });
}
function readStored(source = null) { // { source: rows }
  const out = {};
  for (const f of files()) {
    if (f.source === INPUT || (source && f.source !== source)) continue;
    const rows = (out[f.source] ??= new Map());
    for (const line of fs.readFileSync(path.join(DIR, f.name), "utf8").split("\n")) {
      let r;
      try { r = line && JSON.parse(line); } catch {}
      if (r?.key) rows.set(r.key, { ...rows.get(r.key), ...r });
    }
  }
  return Object.fromEntries(Object.entries(out).map(([s, m]) => [s, [...m.values()].filter((r) => r.ts && r.segment_id)]));
}
function logInput(record) {
  const r = cleanInput(record);
  if (!r) return;
  store.ensureDir(DIR);
  fs.appendFileSync(path.join(DIR, `${INPUT}.${store.dayKey(r.ts).slice(0, 7)}.jsonl`), JSON.stringify(r) + "\n", { mode: 0o600 });
}
// hooks/register.mjs leaves one file of numbers per message; they join the other input records here.
// Until 3.4.5 it was called draft.*: an older server still running takes those, and throws them away if its own metrics are off.
function takeDrafts() {
  let names = [];
  try { names = fs.readdirSync(DIR).filter((n) => /^(box|draft)\.\d+-[a-z0-9]+\.json$/.test(n)); } catch {}
  for (const n of names) {
    const mine = path.join(DIR, `${n}.${process.pid}`);
    try { fs.renameSync(path.join(DIR, n), mine); } catch { continue; } // another server took it
    const d = store.readJson(mine).value;
    if (d && isOn()) logInput({ ...d, kind: "draft", app: "Claude" });
    try { fs.unlinkSync(mine); } catch {}
  }
}
const NOW = path.join(DIR, "now.json"); // what the watcher hasn't finished yet
function saveNow(records) { store.ensureDir(DIR); const tmp = `${NOW}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify({ records }), { mode: 0o600 }); fs.renameSync(tmp, NOW); }
function readInput() {
  const saved = files().filter((f) => f.source === INPUT).flatMap((f) => fs.readFileSync(path.join(DIR, f.name), "utf8").split("\n").map((l) => { try { return cleanInput(JSON.parse(l)); } catch { return null; } })).filter(Boolean);
  const now = store.readJson(NOW).value?.records, id = (r) => `${r.kind} ${r.ts} ${r.app}`, had = new Set(saved.slice(-200).map(id));
  return [...saved, ...(Array.isArray(now) ? now : []).map(cleanInput).filter((r) => r && !had.has(id(r)))];
}
function prune() {
  const cutoff = Date.now() - store.RETENTION_DAYS * store.DAY;
  for (const f of files()) if (f.end <= cutoff) try { fs.unlinkSync(path.join(DIR, f.name)); } catch {}
  let names = [];
  try { names = fs.readdirSync(DIR); } catch {}
  for (const n of names) if (/^(open|draft|box)\./.test(n)) try { if (fs.statSync(path.join(DIR, n)).mtimeMs < Date.now() - (n.startsWith("open.") ? store.RETENTION_DAYS : 1) * store.DAY) fs.unlinkSync(path.join(DIR, n)); } catch {}
}

// ---------- recording ----------
const small = (name) => path.join(DIR, name);
const save = (name, value) => { store.ensureDir(DIR); fs.writeFileSync(small(name), JSON.stringify(value), { mode: 0o600 }); };
function start(source, ts, extra) { // counters are shared by every session of an app, so they change under a lock
  return store.withLock(".metrics.lock", 1000, () => {
    const name = `last.${source}.json`, before = store.readJson(small(name)).value, key = crypto.randomBytes(12).toString("hex"), row = { ...M.startFields(ts, before), site: source, ...extra };
    log(source, [{ key, ...row }]);
    save(name, { key, ts, segment_id: row.segment_id, session_id: row.session_id, last_ts: ts, hook: !!extra?.user_text_length });
    return key;
  }, null);
}
const openName = (source, session) => `open.${source}.${crypto.createHash("sha256").update(String(session || "")).digest("hex").slice(0, 12)}.json`;
// Claude puts long pastes between these tags. Shorter ones can't be told from typing, so without a tag nothing is claimed.
// Claude Code also passes its own notices through the prompt hook. They aren't the person's messages.
const isNotice = (prompt) => /^\s*<(task-notification|side-sessions-event|ci-monitor-event)\b/.test(prompt);
const PASTE = /<pasted_content\b[^>]*>\n?([\s\S]*?)\n?<\/pasted_content\b[^>]*>/g;
function pasteStats(prompt) {
  const sizes = [...prompt.replace(/\r\n?/g, "\n").matchAll(PASTE)].map((m) => M.chars(m[1]));
  return sizes.length ? { paste_length: sizes.at(-1), pasted_length: sizes.reduce((a, b) => a + b, 0), pasted_retention: 1 } : {}; // such a paste can't be edited, only removed
}
// From the hooks. The text is measured here and dropped.
function onPrompt(source, session, prompt, ts = Date.now(), record = null, attachment) {
  const open = openName(source, session), before = store.readJson(small(open)).value;
  if (!prompt.trim()) return;
  if (before?.key && !before.replied && !before.stopped && source === "cursor") log(source, [{ key: before.key, ts: before.ts, ...fromCursor(before, record, true) }]); // Cursor reports every reply that ends by itself
  else if (before?.key && !before.replied && !before.stopped) { // no reply was reported: it may have been stopped
    const seen = transcript.look(record, before.ts, ts - 1);
    if (seen) log(source, [{ key: before.key, ts: before.ts, ...seen, generation_stopped: seen.generation_stopped || null }]);
  }
  if (prompt.trimStart().startsWith("/") || isNotice(prompt)) { if (before) save(open, { ...before, key: null }); return; } // a command, not a message: its answer isn't measured
  const key = start(source, ts, { ...M.textStats(prompt.replace(PASTE, "$1"), lexicons()), ...pasteStats(prompt), followup_flag: !!before || (source === "cursor" && transcript.answered(record)), ...(attachment === undefined ? {} : { has_attachment: attachment }) }); // before: an earlier message in this chat
  if (key) save(open, { key, ts, last: ts, ...(readsText() && transcript.readable(record) ? { record } : {}) }); // where the app keeps this chat
  else if (before) save(open, { ...before, key: null });
  const last = key && store.readJson(small(`last.${source}.json`)).value;
  return last?.key === key ? last : null; // which row this message got
}
function onResponse(source, session, reply, ts = Date.now(), record = null) {
  const open = openName(source, session), o = store.readJson(small(open)).value;
  if (!o?.key || o.settled) return;
  const row = { key: o.key, ts: o.ts, last_ts: ts, response_end: ts, generation_time: (ts - o.ts) / 1000, ...(source === "cursor" ? fromCursor(o, record, false) : transcript.look(record, o.ts)) };
  if (typeof reply === "string" && reply) {
    const part = M.replyStats(reply), had = source === "cursor" ? o.parts : null; // Cursor gives a reply in parts, one after each round of tools
    o.parts = !had ? part : { ai_text_length: had.ai_text_length + part.ai_text_length, link_present: had.link_present || part.link_present, output_modality: had.output_modality === part.output_modality ? part.output_modality : "mixed" };
    Object.assign(row, o.parts);
    if (source === "cursor") o.size = reply.length;
  }
  log(source, [row]);
  save(open, { ...o, replied: true, last: ts });
  const name = `last.${source}.json`, last = store.readJson(small(name)).value;
  if (last?.key === o.key) save(name, { ...last, last_ts: ts });
}
// Cursor says how a reply ended, and its record has the pictures and whether the message was sent again. A file is also named by the hook.
function fromCursor(o, record, stopped) {
  const seen = transcript.look(record, o.ts);
  return { generation_stopped: stopped || seen?.generation_stopped || false, ...(seen ? { regenerate_count: seen.regenerate_count, ...(seen.has_attachment ? { has_attachment: true } : {}) } : {}) };
}
function onEnd(source, session, stopped, record = null) {
  const open = openName(source, session), o = store.readJson(small(open)).value;
  if (!o?.key || o.settled) return;
  const row = fromCursor(o, record, stopped);
  log(source, [{ key: o.key, ts: o.ts, ...row }]);
  if (!o.replied) save(open, { ...o, ...(row.generation_stopped ? { stopped: true } : { replied: true }) }); // ended without a text, such as at a usage limit
}
// Sovereign asks once more for a missing label. What the AI says to that isn't the reply.
function onAsked(source, session) {
  const open = openName(source, session), o = store.readJson(small(open)).value;
  if (o) save(open, { ...o, settled: true });
}
// From sovereign_log. Apps without hooks get a row here, with fewer metrics.
const openOf = (source, session) => store.readJson(small(openName(source, session))).value;
// In the cloud: the numbers of the message that was just measured and of the reply before it, as one code (see sovereign-chat.js).
function chatCode(source, session, before, record) {
  const rows = readStored(source)[source] ?? [], mine = rows.find((r) => r.key === openOf(source, session)?.key);
  if (!mine) return null;
  let old = before?.key && rows.find((r) => r.key === before.key);
  if (!old?.response_end && !old?.generation_stopped) old = transcript.previous(record, mine.ts, M.replyStats) ?? old; // the cloud computer may be a new one
  // The app's record may not say it, but a reply that was reported wasn't stopped, and one that never was before the next message, was.
  if (old) old = { ...old, generation_stopped: old.response_end ? false : old.generation_stopped ?? true };
  return chat.encode(session, { ...mine, followup_flag: mine.followup_flag || !!old }, old || null);
}
// A label with a reference that no hook on this computer gave out: a message in one of Claude's ordinary chats.
const fromChat = (source, ref) => /^claude/.test(source) && !!ref && !asked.ours(source, ref) && !prompts.readAll().some((p) => p.ref === ref);
// message: { text, attachment }: the person's words, copied by the AI. The cloud's own count has the app's added text in it.
const LONGEST = 4000;
function onChat(source, ref, code, message = {}) {
  const now = Date.now(), got = chat.decode(code), key = `chat-${ref}`, rows = readStored(source)[source] ?? [];
  const old = got?.before && rows.filter((r) => r.chat === got.chat || r.chat === "unknown").sort((a, b) => Math.abs(a.ts - got.before.ts) - Math.abs(b.ts - got.before.ts))[0];
  if (old && Math.abs(old.ts - got.before.ts) < 10000) log(source, [{ ...got.before, regenerate_count: Math.max(old.regenerate_count ?? 0, got.before.regenerate_count ?? 0), has_attachment: old.has_attachment ?? got.before.has_attachment, key: old.key, ts: old.ts, chat: got.chat, ...(got.before.response_end ? { last_ts: got.before.response_end } : {}) }]);
  if (old && got.before.response_end) store.withLock(".metrics.lock", 1000, () => { // the session goes on from the end of the reply, however long it took
    const name = `last.${source}.json`, last = store.readJson(small(name)).value;
    if (last?.key === old.key) save(name, { ...last, last_ts: Math.max(last.last_ts ?? 0, got.before.response_end) });
  }, null);
  if (rows.some((r) => r.key === key)) return;
  const sent = got?.row.ts, ts = sent > now - 15 * 60000 && sent < now + 60000 ? Math.min(sent, now) : now;
  store.withLock(".metrics.lock", 1000, () => {
    const name = `last.${source}.json`, before = store.readJson(small(name)).value, row = { ...M.startFields(ts, before), site: source, chat: got?.chat ?? "unknown", ...got?.row, ts };
    if (row.user_text_length !== undefined) row.sent_length = row.user_text_length;
    const text = typeof message.text === "string" ? message.text.trim() : "";
    if (text) {
      const same = rows.filter((r) => r.chat === row.chat && row.chat !== "unknown"), last = same.sort((a, b) => a.ts - b.ts).at(-1);
      Object.assign(row, M.textStats(text, lexicons()), { words: true, has_attachment: message.attachment === true, regenerate_count: 0 });
      if (text.length >= LONGEST - 50 && row.sent_length > text.length) { // only its start was copied: the cloud's count, without what the app added to other messages
        const added = same.filter((r) => r.words && r.sent_length >= r.user_text_length && r.user_text_length < LONGEST - 50).map((r) => r.sent_length - r.user_text_length);
        if (added.length) row.user_text_length = Math.max(text.length, row.sent_length - Math.min(...added)); else delete row.user_text_length;
      }
      if (last && prompts.readAll().some((p) => p.ref && `chat-${p.ref}` === last.key && p.prompt === text)) row.regenerate_count = (last.regenerate_count ?? 0) + 1;
      if (prompts.isOn()) prompts.save(source, text, row, ts, ref);
    }
    log(source, [{ key, ...row }]);
    save(name, { key, ts, segment_id: row.segment_id, session_id: row.session_id, last_ts: ts, hook: false });
  }, null);
}
function onLogged(source, nudge, { ref = null, numbers = null, message } = {}) {
  if (!isOn()) return;
  if (fromChat(source, ref)) return onChat(source, ref, numbers, message);
  const now = Date.now(), last = store.readJson(small(`last.${source}.json`)).value;
  const fromHook = last?.hook && now - last.ts < HOOK_WAIT, key = fromHook ? last.key : start(source, now);
  if (key && nudge) { log(source, [{ key, ts: fromHook ? last.ts : now, nudge_id: nudge.id, nudge_ts: now, nudge_kind: DECISIONS.includes(nudge.category) ? "decide_first" : "try_first" }]); save(`nudge.${source}.json`, { id: nudge.id, key, ts: fromHook ? last.ts : now }); }
}
function onNudgeAnswer(source, id, answer) {
  const n = store.readJson(small(`nudge.${source}.json`)).value;
  if (isOn() && n?.id === id) log(source, [{ key: n.key, ts: n.ts, nudge_answer: answer }]);
}

// The app's chats whose record can be read, newest first.
function openChats(app) {
  let names = [];
  try { names = fs.readdirSync(DIR); } catch {}
  return names.filter((n) => APPS[/^open\.([a-z0-9-]+)\.[0-9a-f]{12}\.json$/.exec(n)?.[1]]?.includes(app.toLowerCase()))
    .map((n) => store.readJson(small(n)).value).filter((o) => o?.record && o.ts).sort((a, b) => (b.last ?? b.ts) - (a.last ?? a.ts));
}

// ---------- reading ----------
// Copies, app switches and input are counted by the macOS watcher, so they're matched to segments here, by app and time.
// A row the watcher didn't see (it wasn't running, or the app is in a terminal) stays empty rather than zero.
function joined(input) {
  const stored = readStored(), events = store.readAll(0);
  const mac = process.platform === "darwin" || !!process.env.SOVEREIGN_COPY_WATCH_CMD;
  return Object.fromEntries(Object.entries(stored).map(([source, rows]) => {
    if (APPS[source] && mac) {
      rows.sort((a, b) => a.ts - b.ts);
      const own = input.filter((e) => APPS[source].includes(e.app.toLowerCase()) || !e.app);
      const mine = events.filter((e) => (e.type === "copy" || e.type === "switch") && APPS[source].includes(String(e.app).toLowerCase()));
      rows = rows.map((r, i) => {
        const from = r.response_end ?? r.ts, to = rows[i + 1]?.ts ?? from + M.SCORING.sessionGapMs, within = mine.filter((e) => e.ts >= from && e.ts < to);
        if (!within.length && !own.some((e) => e.kind === "front" && e.end > from && e.ts < to)) return r;
        const elsewhere = (e) => source === "cursor" && own.some((x) => x.kind === "copied" && x.share === 0 && Math.abs(x.ts - e.ts) < 1500); // code copied in the editor, not from the chat
        const copies = [...within.filter((e) => e.type === "copy" && !elsewhere(e)).flatMap((e) => Array(e.count || 1).fill(e.ts))].sort((x, y) => x - y); // copies only, not pastes
        return { ...r, copy_per_ten: M.mostWithin(copies, 10000), copy_per_sixty: M.mostWithin(copies, 60000), tab_switch_per_ten: M.mostWithin(within.filter((e) => e.type === "switch").map((e) => e.ts), 10000) };
      });
      rows = addInput(rows, own);
      const waiting = waitingKeys(source);
      if (waiting.size) rows = rows.map((r) => (waiting.has(r.key) && !r.response_end ? { ...r, waiting: true } : r));
    }
    return [source, rows];
  }));
}
// Messages whose reply is still being written, in any chat of the app.
function waitingKeys(source) {
  let names = [];
  try { names = fs.readdirSync(DIR).filter((n) => n.startsWith(`open.${source}.`)); } catch {}
  return new Set(names.map((n) => store.readJson(small(n)).value).filter((o) => o?.key && !o.replied && !o.stopped && o.ts > Date.now() - 3 * 3600e3).map((o) => o.key));
}
// The raw rows as they are now, with what the watcher saw.
// A stopped reply has no "end" hook. The next message in the chat tells, but there may be none: editing a message goes on in a copy of the chat.
function takeStopped() {
  let names = [];
  try { names = fs.readdirSync(DIR).filter((n) => /^open\.[a-z]+\.[0-9a-f]{12}\.json$/.test(n)); } catch {}
  for (const n of names) try {
    const o = store.readJson(small(n)).value;
    if (!o?.key || o.replied || o.stopped || !o.record) continue;
    const seen = transcript.look(o.record, o.ts);
    if (!seen?.generation_stopped) continue;
    const source = n.split(".")[1];
    log(source, [{ key: o.key, ts: o.ts, ...(source === "cursor" ? fromCursor(o, o.record, true) : seen) }]);
    if (store.readJson(small(n)).value?.key === o.key) save(n, { ...o, stopped: true });
  } catch { /* the next export tries again */ }
}
function current() { if (!files().length) return {}; takeDrafts(); takeStopped(); return joined(readInput()); }
function finished() {
  return Object.fromEntries(Object.entries(current()).map(([source, rows]) => [source, M.deriveRows(rows)]));
}
// Time typing and pastes per message, for the summary: { source: [{ ts, typing?, pastes? }] }, oldest first. A value that
// wasn't measured is left out. pastes is 1 for a message with a paste, however many: the stored rows don't say.
function writing() {
  if (!files().length) return {};
  takeDrafts();
  const input = readInput(), drafts = input.filter((r) => r.kind === "draft");
  return Object.fromEntries(Object.entries(joined(input)).filter(([source]) => APPS[source]).map(([source, rows]) => [source, rows.map((r) => {
    const boxSeen = drafts.some((d) => APPS[source].includes(d.app.toLowerCase()) && Math.abs(d.ts - r.ts) < 5000);
    return { ts: r.ts, ...(Number.isFinite(r.typing_s) ? { typing: r.typing_s } : {}), ...(r.pasted_length > 0 ? { pastes: 1 } : boxSeen ? { pastes: 0 } : {}) };
  }).sort((a, b) => a.ts - b.ts)]));
}
function addLexicon(file, language) {
  const all = M.mergeLexicons(store.readJson(LEXICON).value ?? {}, M.parseLexicon(fs.readFileSync(file, "utf8"), language));
  store.ensureDir(store.DIR);
  fs.writeFileSync(LEXICON, JSON.stringify(all), { mode: 0o600 });
  return Object.keys(all);
}
module.exports = { onEnd, openOf, chatCode, fromChat, isOn, wantsText, openChats, log, logInput, saveNow, takeDrafts, isNotice, readStored, prune, onPrompt, onResponse, onAsked, onLogged, onNudgeAnswer, current, finished, writing, addLexicon };
