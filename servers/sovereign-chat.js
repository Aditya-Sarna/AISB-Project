// Claude's ordinary chats run in the cloud, and so does the hook there: what it measures never reaches this computer. The label call
// does. So the hook puts its numbers in the reminder, and the AI passes them on with the label: about this message, and about the reply
// before it. Only lengths, counts, times and yes/no; never words. A code that was copied wrongly fails its check and is ignored.
"use strict";
const crypto = require("crypto");
const KINDS = ["text", "code", "image", "video", "file", "mixed"];
const NOW = ["ts", "user_text_length", "caps_count_row", "q_mark_count", "excl_mark_count", "followup_flag", "paste_length", "pasted_length"];
const BEFORE = ["ts", "response_end", "generation_ms", "ai_text_length", "link_present", "output_modality", "generation_stopped", "has_attachment", "regenerate_count"];
const FLAGS = new Set(["followup_flag", "link_present", "generation_stopped", "has_attachment"]);
const hash = (s, n) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, n);
const remote = () => process.env.CLAUDE_CODE_REMOTE === "true" || process.platform === "linux";

const put = (row, names) => names.map((n) => { const v = row?.[n]; return v === undefined || v === null ? "" : n === "output_modality" ? String(KINDS.indexOf(v)) : Math.round(Number(v)).toString(36); });
function encode(session, row, before) {
  const old = before && { ...before, generation_ms: Number.isFinite(before.generation_time) ? before.generation_time * 1000 : null };
  const body = ["c1", hash(session, 6), ...put(row, NOW), ...put(old, BEFORE)].join(".");
  return `${body}.${hash(body, 4)}`;
}
function decode(code) { // null: none, or not as it was sent
  const parts = typeof code === "string" && code.length < 300 ? code.trim().split(".") : [], check = parts.pop();
  if (parts[0] !== "c1" || parts.length !== 2 + NOW.length + BEFORE.length || hash(parts.join("."), 4) !== check) return null;
  const get = (names, from) => Object.fromEntries(names.map((n, i) => [n, parts[from + i]]).filter(([, v]) => v !== "").map(([n, v]) => [n, n === "output_modality" ? KINDS[Number(v)] : FLAGS.has(n) ? v === "1" : parseInt(v, 36)]));
  const row = get(NOW, 2), before = get(BEFORE, 2 + NOW.length);
  if (before.generation_ms !== undefined) before.generation_time = before.generation_ms / 1000;
  delete before.generation_ms;
  return { chat: parts[1], row, before: before.ts ? before : null };
}
module.exports = { remote, encode, decode };
