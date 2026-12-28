// Copied text, for three of the detailed metrics (macOS). Off unless the user turns on `read_copied_text`.
// The text stays in this process's memory, is compared with the chat, and only numbers are written: its length, how much of
// the reply it covers, and whether it was code. Pastes are measured in the message box instead (hooks/draft.mjs).
"use strict";
const { chars } = require("./sovereign-measures");
const MAX = 200000;

// The screen shows Markdown without its marks, so only letters and digits are compared.
const letters = (s) => (s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join("");
const plain = (s) => letters(s.replace(/^ *```[^\n]*$/gm, "").replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, "$1"));
function ofReply(copied, reply) { // { share: 0 to 1, from: where it begins (0 to 1), code }
  const c = plain(copied), r = plain(reply);
  if (!c || !r.includes(c)) return { share: 0, code: false };
  const blocks = [...reply.matchAll(/^ *```[^\n]*\n([\s\S]*?)^ *```/gm)].map((m) => letters(m[1]));
  const prose = plain(reply.replace(/^ *```[^\n]*\n[\s\S]*?(^ *```|$(?![\s\S]))/gm, "\n"));
  return { share: c.length / r.length, from: r.indexOf(c) / r.length, code: blocks.some((b) => b.includes(c)) && !prose.includes(c) };
}
// chats(app): that app's open chats, { ts, record }, newest first. reply(record): the newest reply in the app's own record.
function copied({ write, chats, reply }) {
  return {
    copy(text, app, now = Date.now()) {
      text = String(text).slice(0, MAX).trim();
      if (!text) return;
      let known = false, best = { share: 0, code: false };
      for (const c of chats(app)) {
        const r = reply(c.record, c.size);
        if (!r) continue;
        known = true;
        const m = ofReply(text, r);
        if (m.share > 0) { best = m; break; }
      }
      write({ kind: "copied", ts: now, app, count: chars(best.code ? text : text.replace(/[ \t]*\r?\n\s*/g, "")), ...(known ? best : {}) });
    },
  };
}
module.exports = { ofReply, copied };
