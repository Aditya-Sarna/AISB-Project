#!/usr/bin/env node
// Sovereign prompt hook — zero dependencies. Runs as UserPromptSubmit (Claude Code, ChatGPT desktop/Codex)
// and BeforeAgent (Gemini CLI). Adds a one-paragraph reminder to the model's context so it calls sovereign_log before answering.
// It reads the prompt only to skip slash commands and very short messages (greetings, "thanks").
// The prompt text is never stored, logged or sent anywhere.
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");

const DIR = process.env.SOVEREIGN_DIR || path.join(os.homedir(), ".sovereign");
const MIN_CHARS = 12;
const SKIP = /^(hi|hey|hello|thanks|thank you|thx|ty|ok|okay|cool|great|nice|yes|no|yep|nope|sure)[\s.!?]*$/i;

const REMINDER =
  "Sovereign: if this message is a substantive request (not a greeting, thanks, a short follow-up inside the same task, " +
  "or a reply to a Sovereign nudge), classify it as lookup, learning, substitution, delegation or emotional, pick its task " +
  "(coding, admin, research, work, study, creative, personal or other), and call sovereign_log once before answering, " +
  "with own_attempt and tried_first. Send labels only, never the message text. If the result says setup_needed, add " +
  "the one-line link to setup after your answer. " +
  "If the result has a nudge, show it as one short line where the Sovereign instructions say; " +
  "if nudge is null, say nothing about Sovereign.";

function paused() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(DIR, "state.json"), "utf8"));
    return !!(s.settings && s.settings.paused);
  } catch {
    return false; // no state yet: the server creates it on first call
  }
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { input += c; });
process.stdin.on("end", () => {
  let prompt = "", event = "UserPromptSubmit";
  try {
    const j = JSON.parse(input);
    prompt = String(j.prompt || "");
    if (typeof j.hook_event_name === "string" && /^[A-Za-z]+$/.test(j.hook_event_name)) event = j.hook_event_name;
  } catch { /* malformed input: fall through */ }
  const p = prompt.trim();
  const skip = paused() || p.startsWith("/") || p.length < MIN_CHARS || SKIP.test(p);
  prompt = input = ""; // drop the text as soon as we're done with it
  if (skip) process.exit(0);
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: event, additionalContext: REMINDER },
  }));
  process.exit(0);
});
