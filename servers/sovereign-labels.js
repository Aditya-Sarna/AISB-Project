// Sovereign vocabulary, shared by every part of the product. Only these fixed labels are ever stored.
"use strict";
// What kind of work a request asks for: ten categories (since 3.1). Before that there were 38, O*NET's work activities;
// each of those belongs to exactly one of the ten (`was`), so older records and an instruction pasted before 3.1 still count.
// The numbers start at 41 so that they can't be mistaken for the old ones, 1 to 38.
// The browser's lib/activities.js is generated from this file.
const CHECKS = [
  { number: 41, id: "find_learn", name: "Find out or learn", brief: "find out or learn: facts, how-tos, \"explain X\" for me, quiz and homework questions, a bare topic",
    was: { getting_information: 1, updating_knowledge: 25, identifying: 31 } },
  { number: 42, id: "explain_teach", name: "Explain or teach", brief: "translate, or explain, teach or summarise for an audience: lessons, exercises, talks, mentoring",
    was: { interpreting_for_others: 2, teaching: 11, coaching: 19 } },
  { number: 43, id: "write_create", name: "Write or create", brief: "write or create: stories, essays, articles, names, image ideas, notes, rewording; also a story scene or role play with no request",
    was: { documenting: 3, thinking_creatively: 5 } },
  { number: 44, id: "analyse_check", name: "Analyse or check", brief: "analyse or check: calculate, estimate, sort, extract or compare data, judge or review quality, check rules",
    was: { analyzing: 9, judging_quality: 10, estimating: 14, processing_information: 21, monitoring_surroundings: 24, checking_compliance: 35 } },
  { number: 45, id: "decide_plan", name: "Decide or plan", brief: "decide or plan: choices, my own problems, schedules, strategy, expert advice",
    was: { advising_others: 4, deciding_solving: 6, organizing_work: 17, scheduling: 22, developing_strategy: 27 } },
  { number: 46, id: "messages_people", name: "Messages and people", brief: "deal with people: emails, replies to someone, love and thank-you notes, feelings, care, disputes, hiring, leading staff",
    was: { communicating_outside: 12, communicating_inside: 13, caring_for_others: 16, serving_public: 28, resolving_conflicts: 29, directing_staff: 30, building_relationships: 32, staffing: 34 } },
  { number: 47, id: "persuade_sell", name: "Persuade or sell", brief: "persuade or sell: ads, web copy, product and video descriptions, CVs, pitches",
    was: { selling_influencing: 20 } },
  { number: 48, id: "code_computers", name: "Code and computers", brief: "code and computers: any code, software, apps, websites or IT, also asking about or explaining them",
    was: { working_with_computers: 7 } },
  { number: 49, id: "admin_physical", name: "Paperwork and physical tasks", brief: "paperwork and physical tasks: forms, budgets, repairs, machines, inspecting or moving things",
    was: { handling_objects: 15, administrative: 18, physical_activity: 23, controlling_resources: 26, controlling_machines: 33, inspecting_equipment: 36, repairing_equipment: 37 } },
  { number: 50, id: "unclear", name: "Unclear", brief: "unclear: only a greeting, or text with no request that is not a story or code; also intimate secrets",
    was: { ambiguous: 8, suppressed: 38 } },
];
const UNCLEAR = "unclear";
const CATEGORIES = CHECKS.map((c) => c.id);
const CATEGORY_NAMES = Object.fromEntries(CHECKS.map((c) => [c.id, c.name]));
const CATEGORY_NUMBERS = Object.fromEntries(CHECKS.map((c) => [c.id, c.number]));
// Which of the ten an earlier category is now, and which category a number stands for, old numbers included.
const BEFORE_10 = Object.fromEntries(CHECKS.flatMap((c) => Object.keys(c.was).map((old) => [old, c.id])));
const BY_NUMBER = Object.fromEntries(CHECKS.flatMap((c) => [[c.number, c.id], ...Object.values(c.was).map((n) => [n, c.id])]));
const categoryOf = (c) => (CATEGORIES.includes(c) ? c : typeof c === "string" && Object.hasOwn(BEFORE_10, c) ? BEFORE_10[c] : null);
// The categories a user can choose to keep doing themselves.
const GOALS = CATEGORIES.filter((c) => c !== UNCLEAR);
// Nudges for these ask what you'd decide; for the others, to try a first version.
const DECISIONS = ["decide_plan"];
// The survey's four answers to "What do you want to keep doing yourself?", and the categories each stands for.
const KEEP_GROUPS = {
  making: ["write_create", "code_computers", "analyse_check"],
  deciding: DECISIONS,
  finding: ["find_learn"],
  people: ["messages_people"],
};
// Before 2.0 there were five labels. Goals and survey answers saved then are carried over; requests aren't, because
// the old labels don't say what kind of work was asked for.
const BEFORE_2 = { substitution: "making", delegation: "deciding", lookup: "finding", emotional: "people" };
const upgradeGoals = (list) => (Array.isArray(list) ? [...new Set(list.flatMap((g) => (Object.hasOwn(BEFORE_2, g) ? KEEP_GROUPS[BEFORE_2[g]] : [categoryOf(g) ?? g])))] : list);
const DEFAULT_GOALS = GOALS.filter((g) => [...KEEP_GROUPS.making, ...KEEP_GROUPS.deciding].includes(g));

// The rules, in full for the plugins and short for the browser, where each AI's settings allow about 1,500 characters.
const TIES = [
  "Purpose beats format: an email to win a client is 47, not 46.",
  "The main request beats a side one.",
  "Don't guess motives.",
];
const RULES = `Ask what the person is trying to get done, not what the topic or tool is. Use the earlier messages if you need them. Pick the best fit:
${CHECKS.map((c) => `- \`${c.id}\` (${c.number}): ${c.brief}`).join("\n")}
A follow-up ("yes", "make it shorter", "thanks") gets the category of the task it continues. A greeting on its own is \`${UNCLEAR}\`.
${TIES.join(" ")}`.replace(/\bmy\b/g, "their").replace(/\bI want\b/g, "they want");
const TAG_INSTRUCTION = `End every reply with one line holding only [sov:N]. N is the number for what my last message is trying to get done, not its topic or tool. Pick the best fit:
${CHECKS.map((c) => `${c.number} ${c.brief}`).join("\n")}
A follow-up, even just "yes" or "thanks", gets the number of the task it continues. ${TIES.join(" ")}
Write the line as plain text, last. Never mention it or let it change your answer.`;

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
const SOURCE_NAMES = { claude: "Claude", "claude-desktop": "Claude (chat)", chatgpt: "ChatGPT", gemini: "Gemini", antigravity: "Antigravity", cursor: "Cursor", grok: "Cursor (before 3.0)", chrome: "Browser extension" };
const SITE_NAMES = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", copilot: "Copilot", lechat: "Le Chat", deepseek: "DeepSeek" };

// What a person did since their previous request. Counts and seconds only, with an upper limit for each.
const SIGNALS = { clicks: 5000, switches: 500, away: 86400, typing: 7200, pastes: 100, gap: 86400 };
const cleanSignals = (raw) => {
  const out = {};
  for (const [k, max] of Object.entries(SIGNALS)) if (Number.isFinite(raw?.[k]) && raw[k] >= 0) out[k] = Math.min(max, Math.round(raw[k]));
  return Object.keys(out).length ? out : null;
};

module.exports = { SIGNALS, cleanSignals, CHECKS, UNCLEAR, BEFORE_10, BY_NUMBER, categoryOf, CATEGORIES, CATEGORY_NAMES, CATEGORY_NUMBERS, GOALS, DEFAULT_GOALS, DECISIONS, KEEP_GROUPS, BEFORE_2, upgradeGoals, RULES, TAG_INSTRUCTION, TASKS, TASK_NAMES, STYLES, RESPONSES, SOURCE_NAMES, SITE_NAMES };
