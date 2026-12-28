// What the hook can learn about a message from Claude Code's own record of the chat, for the detailed metrics.
// Returns yes/no values and a count. The record's text is used to tell messages from commands, and
// (if the user allowed it) to compare with copied text in memory. It is never kept.
"use strict";
const fs = require("fs");
const TAIL = 8 * 1024 * 1024; // long chats: only the end is read
const STOPPED = "[Request interrupted by user", NOT_TYPED = /^\s*<(command-|local-command|task-notification|bash-)/;

function lines(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size, from = Math.max(0, size - TAIL), buf = Buffer.alloc(size - from);
    fs.readSync(fd, buf, 0, buf.length, from);
    const all = buf.toString("utf8").split("\n");
    return from ? all.slice(1) : all;
  } catch { return []; } finally { fs.closeSync(fd); }
}
const readable = (file) => typeof file === "string" && file.endsWith(".jsonl");
// The message sent at about `ts`. null: this isn't a record we can read, or the message isn't in it.
function look(file, ts, until = Infinity) {
  const p = find(file, ts, until);
  return p && { has_attachment: p.attached, generation_stopped: p.stopped, regenerate_count: p.again };
}
function lastReply(file, size) { // only for comparing with copied text; never kept
  if (!readable(file)) return null;
  let all;
  try { all = lines(file); } catch { return null; }
  if (isCursors(all)) return cursorTurns(all).findLast((t) => t.reply)?.reply.slice(0, size || undefined) ?? null; // Cursor adds the AI's thoughts after the reply; size is where the reply ends
  for (let i = all.length - 1; i >= 0; i--) {
    if (!/"type":\s*"assistant"/.test(all[i])) continue;
    try {
      const d = JSON.parse(all[i]), text = (d.message?.content ?? []).filter?.((b) => b.type === "text").map((b) => b.text).join("\n");
      if (d.type === "assistant" && !d.isSidechain && text) return text;
    } catch {}
  }
  return null;
}
function find(file, ts, until = Infinity) {
  if (!readable(file)) return null;
  let all;
  try { all = lines(file); } catch { return null; }
  if (isCursors(all)) {
    const p = cursorTurns(all).at(-1);
    return p && (!p.at || Math.abs(p.at - ts) < 120000) ? p : null; // its times are in whole minutes; it's always asked about the newest message
  }
  const prompts = [], stops = [], files = [];
  for (const line of all) {
    if (!/"type":\s*"(user|attachment)"/.test(line)) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    const at = Date.parse(d.timestamp), content = d.message?.content;
    if (d.isSidechain || (d.isMeta && d.origin?.kind !== "auto-continuation") || !Number.isFinite(at) || at > until) continue;
    if (d.type === "attachment") { if (d.attachment?.type === "file") files.push(at); continue; }
    if (d.type !== "user" || !content) continue;
    const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
    if (!blocks.length || blocks.some((b) => b.type === "tool_result")) continue;
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    if (text.startsWith(STOPPED)) stops.push(at);
    else if (!NOT_TYPED.test(text)) prompts.push({ at, parent: d.parentUuid ?? null, attached: blocks.some((b) => b.type !== "text") });
  }
  const far = (p) => Math.abs(p.at - ts), i = prompts.reduce((best, p, k) => (far(p) < 10000 && (best < 0 || far(p) < far(prompts[best])) ? k : best), -1);
  if (i < 0) return null;
  const p = prompts[i], end = prompts[i + 1]?.at ?? Infinity, mine = (t) => t >= p.at && t < end;
  return {
    attached: p.attached || files.some(mine), stopped: stops.some(mine),
    again: p.parent ? prompts.slice(0, i).filter((q) => q.parent === p.parent).length : 0, // the same place in the chat, sent again
  };
}
// Cursor's record: lines with a role and no time. A message is in <user_query>, after its time, its place in the chat and its files.
const isCursors = (all) => /^\{"role":/.test(all.find((l) => l.trim()) ?? "") || all.slice(0, 50).some((l) => /^\{"role":"(user|assistant)"/.test(l));
const ABORTED = /abort|interrupt|cancel|window closed|new_message_submitted/i;
function cursorTurns(all) { // the messages, oldest first, without the ones Sovereign sent to ask for a label
  const turns = [], places = new Map();
  let turn = null;
  for (const line of all) {
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    const text = Array.isArray(d.message?.content) ? d.message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n") : "";
    if (d.role === "user") {
      const said = text.indexOf("<user_query>"), around = said < 0 ? text : text.slice(0, said) + text.slice(text.lastIndexOf("</user_query>"));
      if (/^<user_query>\s*Sovereign: a label is missing\./.test(text.slice(Math.max(0, said)))) { turn = null; continue; }
      const place = /<message_address>([^<]+)</.exec(around)?.[1], [, day, zone] = /<timestamp>([^<(]+)\(UTC([^)]*)\)/.exec(around) ?? [], [, sign, h, m] = /^([+-])(\d+):?(\d*)$/.exec(zone ?? "") ?? [];
      const at = day ? Date.parse(`${day.trim()} UTC`) - (sign ? (sign === "-" ? -1 : 1) * (Number(h) * 60 + Number(m || 0)) * 60000 : 0) : NaN;
      const again = place ? places.get(place) ?? 0 : 0; // the same place in the chat, sent again
      if (place) places.set(place, again + 1);
      turns.push(turn = { at: Number.isFinite(at) ? at : 0, attached: /<(image_files|uploaded_documents)>/.test(around) || (d.message?.content ?? []).some?.((b) => b.type === "image") || false, stopped: false, again, reply: "" });
    } else if (turn && d.role === "assistant" && text) turn.reply = text;
    else if (turn && d.type === "turn_ended") turn.stopped = d.status === "aborted" || (d.status === "error" && ABORTED.test(String(d.error)));
  }
  return turns;
}
const answered = (file) => { try { return readable(file) && lines(file).some((l) => l.startsWith('{"role":"assistant"')); } catch { return false; } }; // Cursor: did this chat already have a reply?
// For a chat in the cloud. labelled: was the label with this reference sent? previous: the message before the one at `ts`, and its reply.
function labelled(file, ref) {
  if (!readable(file)) return false;
  try { return lines(file).some((l) => l.includes(ref) && /"type":\s*"tool_use"/.test(l) && l.includes("sovereign_log")); } catch { return false; }
}
function previous(file, ts, stats) {
  if (!readable(file)) return null;
  let sent = null, end = null, text = "";
  try {
    for (const line of lines(file)) {
      let d;
      try { d = JSON.parse(line); } catch { continue; }
      const at = Date.parse(d.timestamp), content = d.message?.content;
      if (d.isSidechain || d.isMeta || !content || !(at < ts - 1000)) continue;
      const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [], words = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      if (d.type === "user" && blocks.length && !blocks.some((b) => b.type === "tool_result") && !words.startsWith(STOPPED) && !NOT_TYPED.test(words)) { sent = at; end = null; text = ""; }
      else if (d.type === "assistant") { end = at; if (words) text = words; }
    }
  } catch { return null; }
  if (!sent) return null;
  const seen = look(file, sent, ts - 1000) ?? {};
  return { ts: sent, ...seen, ...(end && !seen.generation_stopped ? { response_end: end, generation_time: (end - sent) / 1000, ...(text ? stats(text) : {}) } : {}) };
}
module.exports = { answered, look, lastReply, readable, labelled, previous };
