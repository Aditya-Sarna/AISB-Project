// Sovereign vocabulary, shared by every part of the product. Only these fixed labels are ever stored.
"use strict";
const CATEGORIES = ["lookup", "learning", "substitution", "delegation", "emotional"];
const CATEGORY_NAMES = {
  lookup: "Looking things up",
  learning: "Learning with help",
  substitution: "AI does the work",
  delegation: "AI makes the decision",
  emotional: "Emotional support",
};
// The categories a user can choose to keep doing themselves.
const GOALS = ["lookup", "substitution", "delegation", "emotional"];
// What a request is about. Users pick in setup which of these they're happy to hand to AI; those don't count
// toward the hand-off score and never get nudges. They are still recorded, so the choice can be changed later.
const TASKS = ["coding", "admin", "research", "work", "study", "creative", "personal", "other"];
const TASK_NAMES = {
  coding: "Coding and technical work",
  admin: "Emails, admin and formatting",
  research: "Research and looking things up",
  work: "Work documents and reports",
  study: "Studying and schoolwork",
  creative: "Creative and personal writing",
  personal: "Personal life and decisions",
  other: "Other",
};
// gentle = a suggestion before the answer; challenge = try it first; reflect = a question after the answer.
const STYLES = ["gentle", "challenge", "reflect"];
const RESPONSES = ["accepted", "dismissed", "snoozed_category", "disabled"];
const SOURCE_NAMES = { claude: "Claude", "claude-desktop": "Claude (chat)", chatgpt: "ChatGPT", gemini: "Gemini", antigravity: "Antigravity", chrome: "Browser extension" };
const SITE_NAMES = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", copilot: "Copilot", lechat: "Le Chat", deepseek: "DeepSeek" };

// What a person did since their previous request. Counts and seconds only, with an upper limit for each.
const SIGNALS = { clicks: 5000, switches: 500, away: 86400, typing: 7200, pastes: 100, gap: 86400 };
const cleanSignals = (raw) => {
  const out = {};
  for (const [k, max] of Object.entries(SIGNALS)) if (Number.isFinite(raw?.[k]) && raw[k] >= 0) out[k] = Math.min(max, Math.round(raw[k]));
  return Object.keys(out).length ? out : null;
};

module.exports = { SIGNALS, cleanSignals, CATEGORIES, CATEGORY_NAMES, GOALS, TASKS, TASK_NAMES, STYLES, RESPONSES, SOURCE_NAMES, SITE_NAMES };
