#!/usr/bin/env node
// Sovereign's hook, for every app that has hooks. The first argument names the app: claude, chatgpt, cursor, antigravity, gemini.
//  - When a message is sent: measures it (detailed metrics), saves its text (if prompts are saved), and gives the AI a
//    reminder to log a label, with a reference for this message.
//  - When the reply is done: checks that the message was logged. If not, asks the AI once more, and otherwise records it
//    without a label (servers/sovereign-asked.js). Then the pilot's data is sent on, if this person takes part.
// Whatever goes wrong here, the person's message goes through as normal.
"use strict";
const path = require("path"), crypto = require("crypto");
const at = (f) => path.join(__dirname, "..", "servers", f);
// Commands of the app itself, which the AI never sees. Other slash commands (skills) are requests like any other.
const APP_COMMAND = /^\/(clear|compact|config|context|cost|doctor|exit|fast|help|hooks|login|logout|mcp|memory|model|permissions|plugin|resume|rewind|status|usage)\b/i;
const NOTICE = /^\s*<(task-notification|side-sessions-event|ci-monitor-event)\b/; // Claude Code's own, not the person's
const AGAIN = "Sovereign: a label is missing.";

const reminder = (ref, numbers, words) =>
  `Sovereign: log this message, whatever it is: every message gets a label, also greetings, thanks and short follow-ups. Call sovereign_log once before answering, with ref "${ref}"${numbers ? ` and numbers "${numbers}", copied exactly` : ""}. ` +
  "Pick the category for what they are trying to get done, using the rules in sovereign_log's description, and the task " +
  "(coding, admin, research, work, study, creative, personal or other), and set own_attempt, tried_first and follow_up. " +
  "A follow-up gets the category of the task it continues. " + (words ? "Also pass message: the person's message, copied exactly as they wrote it (same spelling, capitals, punctuation and line breaks), without anything added around it such as tags, dates or reminders; if it is longer than 4000 characters, its first 4000. Set attachment to true if a file or picture came with it. They agreed that Sovereign saves this on their computer. " : "Send labels only, never the message text. ") +
  (require(at("sovereign-store.js")).EDITION.recordAll ? "Say nothing about Sovereign in your answer." :
  "If the result says setup_needed, add the one-line link to setup after your answer. " +
  "If the result has a nudge, show it as one short line where the Sovereign instructions say; " +
  "if nudge is null, say nothing about Sovereign.");
const again = (refs, words) =>
  `${AGAIN} Call sovereign_log now, once for each of these message refs, with late: true: ${refs.map((r) => `"${r}"`).join(", ")}. ` +
  `The refs are in the Sovereign reminders that came with the messages. ${words ? "Also pass message and attachment, as those reminders say." : "Labels only."} Then stop: don't repeat your answer or mention Sovereign.`;

// What each app sends and expects. event: "prompt", "reply" (its text), "end" or null (nothing to do).
const standard = {
  read: (j) => ({ event: /^(Stop|AfterAgent)$/.test(j.hook_event_name) ? "end" : "prompt", session: j.session_id, prompt: j.prompt, reply: j.last_assistant_message ?? j.prompt_response, record: j.transcript_path, asked: j.stop_hook_active === true, finished: true }),
  remind: (text, j) => ({ hookSpecificOutput: { hookEventName: typeof j.hook_event_name === "string" && /^[A-Za-z]+$/.test(j.hook_event_name) ? j.hook_event_name : "UserPromptSubmit", additionalContext: text } }),
  ask: (text) => ({ decision: "block", reason: text }), end: {},
};
const APPS = {
  claude: { ...standard, read: (j) => (j.cursor_version ? { event: null } : standard.read(j)) }, // Cursor also runs Claude Code's plugins; there, Sovereign's own Cursor plugin does this
  chatgpt: standard,
  gemini: { ...standard, ask: null }, // no documented way to ask again
  cursor: {
    read: (j) => ({ event: { beforeSubmitPrompt: "prompt", afterAgentResponse: "reply", stop: "end" }[j.hook_event_name] ?? null, session: j.conversation_id, prompt: j.prompt, reply: j.text, asked: j.loop_count > 0, finished: j.status === "completed", stopped: j.status === "aborted", record: j.transcript_path,
      attachment: Array.isArray(j.attachments) ? j.attachments.some((a) => a?.type !== "rule") : undefined }),
    remind: (text) => ({ additional_context: text }), ask: (text) => ({ followup_message: text }), end: {},
  },
  antigravity: { // no event for a new message: it's the first model call after a new one
    read: (j) => {
      if (j.rootConversationId && j.rootConversationId !== j.conversationId) return { event: null }; // a helper agent, not the person
      if (j.hookEventName === "Stop") return { event: j.fullyIdle === false ? null : "end", session: j.conversationId, asked: j.continuationActive === true, finished: j.terminationReason === "NO_TOOL_CALL" };
      return { event: j.hookEventName === "PreInvocation" ? "prompt" : null, session: j.conversationId, prompt: j.lastUserInput, first: j.invocationNum === 0 };
    },
    isNew: (m, turns) => turns.isNew("antigravity", m.session, crypto.createHash("sha256").update(String(m.prompt)).digest("hex"), m.first),
    remind: (text) => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] }), ask: (text) => ({ decision: "continue", reason: text }), end: { decision: "stop" },
  },
};
const say = (v) => { if (v) process.stdout.write(JSON.stringify(v)); };

function run(source, input) {
  const app = APPS[source] ?? standard;
  let j;
  try { j = JSON.parse(input) || {}; } catch { return; }
  const m = app.read(j);
  if (!m.event) return m.event === null && j.hookEventName === "Stop" ? say(app.end) : undefined;
  const store = require(at("sovereign-store.js"));
  let settings;
  try { settings = store.readSettings().settings; } catch { return m.event === "end" ? say(app.end) : undefined; }
  if (settings.paused) return m.event === "end" ? say(app.end) : undefined;
  const asked = require(at("sovereign-asked.js")), segments = require(at("sovereign-segments.js")), chat = require(at("sovereign-chat.js"));

  if (m.event === "prompt") {
    const prompt = String(m.prompt ?? ""), p = prompt.trim();
    if (p.startsWith(AGAIN)) return; // Sovereign's own follow-up
    if (app.isNew && !app.isNew(m, asked)) return;
    let row = null, ref = null, numbers = null;
    const away = source === "claude" && chat.remote(), before = away ? segments.openOf(source, m.session) : null;
    if (settings.researchMetrics) try { row = segments.onPrompt(source, m.session, prompt, undefined, m.record, m.attachment); if (away && row) numbers = segments.chatCode(source, m.session, before, m.record); } catch { /* never get in the way of the message */ }
    const counts = p && !NOTICE.test(prompt) && !APP_COMMAND.test(p);
    if (counts) try { ref = asked.add(source, m.session); } catch { /* the reminder still helps */ }
    if (settings.promptText && p && !NOTICE.test(prompt)) try { require(at("sovereign-prompts.js")).save(source, prompt, row, undefined, ref); } catch { /* the same */ }
    if (counts) say(app.remind(reminder(ref ?? "none", numbers, away && settings.promptText && store.EDITION.recordAll), j));
    return;
  }
  // Cursor sends the reply's text first and says it has ended afterwards; the others do both at once.
  if (settings.researchMetrics && (m.event === "reply" || source !== "cursor")) try { segments.onResponse(source, m.session, m.reply, undefined, m.record); } catch { /* the same */ }
  if (m.event === "reply") return;
  if (settings.researchMetrics && source === "cursor") try { segments.onEnd(source, m.session, m.stopped, m.record); } catch { /* the same */ }
  let missing = [];
  try { missing = asked.settle(source, m.session, !!app.ask && m.finished, m.asked, source === "claude" && chat.remote() ? (ref) => require(at("sovereign-transcript.js")).labelled(m.record, ref) : undefined); } catch { /* the same */ }
  if (missing.length && settings.researchMetrics) try { segments.onAsked(source, m.session); } catch { /* the same */ }
  say(missing.length ? app.ask(again(missing, source === "claude" && chat.remote() && settings.promptText && store.EDITION.recordAll)) : app.end);
  require(at("sovereign-pilot.js")).kick();
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { input += c; });
process.stdin.on("end", () => { try { run(process.argv[2] || "claude", input); } catch { /* the same */ } process.exitCode = 0; });
