// The setup survey, shared by the website, the installer, every app's server and the browser link.
// Answers are fixed options, packed into a short code such as SV1-1-3-9-3-3-1-2-1-2 (one number per question; for
// "pick any" questions, the number is a set of bits). The code never holds free text. No Node features are used
// here, because the website runs this file too.
"use strict";
const { TASKS, TASK_NAMES, GOALS, CATEGORY_NAMES, KEEP_GROUPS, BEFORE_2 } = require("./sovereign-labels");
const SETUP_URL = "https://sovereign-ai-habits.vercel.app/setup";
const tasks = TASKS.filter((t) => t !== "other").map((t) => [t, TASK_NAMES[t]]);

const QUESTIONS = [
  { id: "role", ask: "What describes you best?", options: [["student", "Student"], ["professional", "Working professional"], ["developer", "Developer or engineer"], ["researcher", "Researcher or teacher"], ["creative", "Writer or creative"], ["other", "Something else"]] },
  { id: "frequency", ask: "How often do you use AI assistants?", options: [["rarely", "Less than once a week"], ["weekly", "A few times a week"], ["daily", "Most days"], ["constantly", "Many times a day"]] },
  { id: "uses", many: true, ask: "What do you mostly use AI for?", options: tasks },
  { id: "handOver", many: true, ask: "Which of these are you happy to leave to AI?", help: "These won't count toward your score, and you won't get nudges about them.", options: tasks },
  { id: "keep", many: true, ask: "What do you want to keep doing yourself?", help: "Your score and nudges focus on these.", options: [["making", "Making things: writing, coding, analysing"], ["deciding", "Deciding, judging and planning"], ["finding", "Finding things out"], ["people", "Dealing with people: care, conflict, relationships"]] },
  { id: "stuck", ask: "When you get stuck, what do you do first?", options: [["try", "Keep trying on my own"], ["search", "Search or read about it"], ["person", "Ask someone"], ["ai", "Ask AI"]] },
  { id: "check", ask: "How often do you check what AI tells you before using it?", options: [["always", "Nearly always"], ["sometimes", "Sometimes"], ["rarely", "Rarely"]] },
  { id: "style", ask: "What kind of nudge would help you?", options: [["gentle", "A gentle suggestion before the answer"], ["challenge", "A challenge to try it myself first"], ["reflect", "A question to think about afterwards"], ["off", "No nudges, just the report"]] },
  { id: "perDay", ask: "How many nudges a day, at most?", when: (p) => p.style !== "off", options: [["1", "One"], ["2", "Two"], ["3", "Three"]] },
];
const DEFAULTS = { role: "other", frequency: "daily", uses: [], handOver: [], keep: ["making", "deciding"], stuck: "try", check: "sometimes", style: "gentle", perDay: "2" };

// Returns a complete profile, or null if anything isn't one of the options.
function checkProfile(p) {
  if (!p || typeof p !== "object") return null;
  const out = {};
  for (const q of QUESTIONS) {
    const ids = q.options.map(([id]) => id);
    let v = p[q.id];
    if (q.id === "keep" && Array.isArray(v)) v = v.map((x) => (Object.hasOwn(BEFORE_2, x) ? BEFORE_2[x] : x)); // saved before 2.0
    if (q.many) { if (!Array.isArray(v) || v.some((x) => !ids.includes(x))) return null; out[q.id] = ids.filter((id) => v.includes(id)); }
    else { if (!ids.includes(v)) return null; out[q.id] = v; }
  }
  return out;
}
function encode(profile) {
  const p = checkProfile(profile);
  if (!p) throw new Error("incomplete profile");
  return "SV1-" + QUESTIONS.map((q) => (q.many ? q.options.reduce((bits, [id], i) => bits + (p[q.id].includes(id) ? 2 ** i : 0), 0) : q.options.findIndex(([id]) => id === p[q.id]) + 1)).join("-");
}
function decode(code) {
  const m = /^SV1((?:-\d{1,3})+)$/.exec(String(code).trim().toUpperCase());
  const n = m ? m[1].slice(1).split("-").map(Number) : [];
  if (n.length !== QUESTIONS.length) return null;
  const p = {};
  for (const [i, q] of QUESTIONS.entries()) {
    if (q.many) { if (n[i] >= 2 ** q.options.length) return null; p[q.id] = q.options.filter((_, b) => n[i] & (2 ** b)).map(([id]) => id); }
    else { if (!q.options[n[i] - 1]) return null; p[q.id] = q.options[n[i] - 1][0]; }
  }
  return p;
}
// The settings a profile leads to. Tasks someone hands to AI are left out of the score and never nudged.
const toSettings = (p) => ({
  profile: p, goals: GOALS.filter((g) => p.keep.some((k) => KEEP_GROUPS[k].includes(g))), excludedTasks: p.handOver,
  nudgesEnabled: p.style !== "off", ...(p.style !== "off" ? { nudgeStyle: p.style, maxNudgesPerDay: Number(p.perDay) } : {}),
  setupDone: true, setupPostponedUntil: 0,
});

// ---------- the part of the skill file written for each person ----------
const START = "<!-- sovereign-profile:start -->", END = "<!-- sovereign-profile:end -->";
const ROLE = {
  student: ["a student", "“write my essay on Rome” is `write_create`; “when did Rome fall?” is `find_learn`; “which topic should I pick?” is `decide_plan`"],
  professional: ["a working professional", "“write an email to win this client” is `persuade_sell`; “is my report any good?” is `analyse_check`; “should I take the new job?” is `decide_plan`"],
  developer: ["a developer or engineer", "“build this feature” or “fix this bug” is `code_computers`; “what's the flag for…” is `find_learn`; “which database should we use?” is `decide_plan`"],
  researcher: ["a researcher or teacher", "“what does this data show?” is `analyse_check`; “plan a lesson on cells” is `explain_teach`; “find the year of this study” is `find_learn`"],
  creative: ["a writer or creative", "“write the next chapter” is `write_create`; “does this scene drag?” is `analyse_check`"],
  other: ["someone who chose “something else” for their role", "“write a poem” is `write_create`; “what should I do?” is `decide_plan`; “how much will it cost?” is `analyse_check`"],
};
const list = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const lower = (s) => s[0].toLowerCase() + s.slice(1);
const FREQUENCY = { rarely: "less than once a week", weekly: "a few times a week", daily: "most days", constantly: "many times a day" };
const STYLE = { gentle: "a gentle suggestion before the answer", challenge: "a challenge to try it first", reflect: "a question after the answer" };
function describe(p) {
  const [who, examples] = ROLE[p.role], t = (ids) => list(ids.map((id) => lower(TASK_NAMES[id])));
  return [
    `They are ${who} and use AI ${FREQUENCY[p.frequency]}${p.uses.length ? `, mostly for ${t(p.uses)}` : ""}.`,
    p.keep.length ? `They want to keep doing these themselves: ${list(p.keep.flatMap((k) => KEEP_GROUPS[k]).map((g) => `\`${g}\``))}. Take most care to label these correctly.` : "They didn't choose anything to keep doing themselves, so no nudges are due.",
    p.handOver.length ? `They are happy to hand over ${t(p.handOver)}. Set \`task\` to ${list(p.handOver.map((x) => `\`${x}\``))} when it fits, so these don't count.` : "They didn't choose any task to hand over, so every task counts.",
    p.style === "off" ? "They don't want nudges, only the report." : `Nudges: ${STYLE[p.style]}, at most ${p.perDay} a day. The server keeps the limit.`,
    p.stuck === "ai" ? "When stuck they usually ask AI first. If a nudge is due, add one small first step that fits this request." : p.stuck === "person" ? "When stuck they usually ask someone. If a nudge is due, asking that person counts as trying first." : p.stuck === "search" ? "When stuck they usually read up first. If they mention having done so, set `tried_first`." : "When stuck they usually keep trying first. If they mention having done so, set `tried_first`.",
    ...(p.check === "rarely" ? ["They rarely check answers. For research and study requests, say in a few words which claim is most worth checking."] : []),
    `Examples for this person: ${examples}.`,
  ];
}
const profileText = (p) => (p ? describe(p).join("\n") : "");
const block = (p) => `${START}\n${p ? describe(p).map((l) => `- ${l}`).join("\n") : `- Not set up yet. Setup is a short survey at ${SETUP_URL}.`}\n${END}`;
// Rewrites only the text between the two markers, so it can be repeated whenever the answers change.
function personalise(text, p) {
  const a = text.indexOf(START), b = text.indexOf(END);
  return a < 0 || b < a ? text : text.slice(0, a) + block(p) + text.slice(b + END.length);
}
module.exports = { SETUP_URL, QUESTIONS, DEFAULTS, CATEGORY_NAMES, checkProfile, encode, decode, toSettings, profileText, personalise };
