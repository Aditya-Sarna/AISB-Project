// The extension's logic: weekly numbers, nudges, text checks, and the categories shared with the plugins.
import fs from "node:fs";
import { createRequire } from "node:module";
import { CATEGORIES, CATEGORY_NUMBERS, DECISIONS, DEFAULT_GOALS, GOALS, BY_NUMBER, TAG_INSTRUCTION } from "../extension/lib/activities.js";
import { DAY, DEFAULTS, dayKey, upgradeGoals } from "../extension/lib/common.js";
import { aiLabelStats, pilotSummary, weeklyStats } from "../extension/lib/metrics.js";
import { nudgeForCopies, nudgeForLabel } from "../extension/lib/nudges.js";
import { STRINGS } from "../extension/lib/strings.js";
import { detectLang, hasOwnDraft } from "../extension/lib/text.js";
import { toRecord } from "../extension/lib/bridge.js";
const require = createRequire(import.meta.url), { check } = require("./helpers.js"), L = require("../servers/sovereign-labels.js");
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

// ---------- one set of categories and rules everywhere ----------
const numbers = Object.values(CATEGORY_NUMBERS).sort((a, b) => a - b);
check("ten categories, numbered 41 to 50", CATEGORIES.length === 10 && numbers.every((n, i) => n === i + 41) && new Set(CATEGORIES).size === 10);
check("each of the 38 before is one of the ten now, once", Object.keys(L.BEFORE_10).length === 38 && Array.from({ length: 38 }, (_, i) => L.BY_NUMBER[i + 1]).every((c) => CATEGORIES.includes(c)) && L.categoryOf("teaching") === "explain_teach" && L.categoryOf("substitution") === null && L.categoryOf("constructor") === null);
check("plugin and browser have the same list", JSON.stringify(L.CATEGORIES) === JSON.stringify(CATEGORIES) && JSON.stringify(L.BY_NUMBER) === JSON.stringify(BY_NUMBER) && L.TAG_INSTRUCTION === TAG_INSTRUCTION);
const tagged = [...TAG_INSTRUCTION.matchAll(/^(\d+) /gm)].map((m) => Number(m[1]));
check("the browser's rules have every number once, in order", tagged.join() === numbers.join(), tagged.join());
check("they fit in ChatGPT's settings", TAG_INSTRUCTION.length <= 1500, TAG_INSTRUCTION.length);
const skill = read("../skills/sovereign-check/SKILL.md");
check("the skill has the full rules", skill.includes(L.RULES) && CATEGORIES.every((c) => L.RULES.includes(`\`${c}\``)));
const page = new RegExp(/const INSTRUCTION = \/(.*)\/;/.exec(read("../extension/content.js"))[1]);
check("the page script recognises the instruction", TAG_INSTRUCTION.replace(page, "") === "");
check("goals from before 2.0 are carried over", upgradeGoals(["substitution", "delegation"]).sort().join() === [...DEFAULT_GOALS].sort().join() && upgradeGoals(["explain_teach"]).join() === "explain_teach");

// ---------- numbers ----------
const T = new Date(2026, 5, 15, 15).getTime(), s = { ...DEFAULTS, installedAt: T - 30 * DAY };
const q = (category, more) => ({ ts: T - 3600e3, site: "claude", category, length: 10, lang: "en", firstResort: false, hasDraft: false, ...more });
const w = weeklyStats([q("write_create", { firstResort: true }), q("decide_plan"), q("find_learn"), q("explain_teach"), q(null), q("substitution")], [], s, T);
check("only labelled messages count in the mix and the score", w.total === 6 && w.labelled === 4 && w.relianceIndex === 50 && w.mix.explain_teach === 0.25 && w.firstResortRate === 0.5, JSON.stringify(w));
const none = weeklyStats([q(null)], [], s, T);
check("no labels: no score, not zero", none.relianceIndex === null && none.firstResortRate === null);
check("each AI's count, without old labels", JSON.stringify(aiLabelStats([q("explain_teach"), q(null), q("substitution"), q("explain_teach", { site: "gemini" })])) === JSON.stringify([{ site: "claude", messages: 2, labelled: 1 }, { site: "gemini", messages: 1, labelled: 1 }]));
const sum = pilotSummary([q("explain_teach", { ts: new Date(2026, 5, 15, 1).getTime() }), q("substitution", { ts: new Date(2026, 5, 15, 2).getTime() })], [], [], s, T);
check("research summary uses the local date and counts missing labels", Object.keys(sum.daily)[0] === "2026-06-15" && sum.daily["2026-06-15"].explain_teach === 1 && sum.daily["2026-06-15"].unlabelled === 1 && dayKey(new Date(2026, 0, 1, 0, 5)) === "2026-01-01");
check("a copy nobody followed up counts, even with no later message", weeklyStats([], [{ ts: T - 600000 }, { ts: T - 1000 }], s, T).unverifiedCopies === 1);

// ---------- nudges ----------
const ctx = (record, more = {}) => ({ record, settings: s, now: T, nudgesToday: [], lastNudge: null, ...more }), first = { firstResort: true };
check("work to keep: try first, only on a first message", nudgeForLabel(ctx(q("write_create", first)))?.kind === "try_first" && !nudgeForLabel(ctx(q("write_create"))));
check("decisions to keep: decide first", DECISIONS.every((c) => nudgeForLabel(ctx(q(c)))?.kind === "decide_first"));
check("no nudge for anything not chosen, or with an own draft", GOALS.filter((c) => !DEFAULT_GOALS.includes(c)).every((c) => !nudgeForLabel(ctx(q(c, first)))) && !nudgeForLabel(ctx(q("decide_plan", { hasDraft: true }))) && !nudgeForLabel(ctx(q("unclear", first))));
const quiet = [{ nudgesToday: [{}, {}] }, { lastNudge: { ts: T - 3600e3 } }, { settings: { ...s, paused: true } }, { settings: { ...s, nudgesEnabled: false } }, { settings: { ...s, installedAt: T - DAY } }, { settings: { ...s, snoozedUntil: { decide_plan: T + DAY } } }];
check("limits: daily, 2 hours, paused, off, first week, snoozed", quiet.every((m) => !nudgeForLabel(ctx(q("decide_plan"), m))));
check("three unchecked copies: check one claim", nudgeForCopies(ctx(q(null)), 3)?.kind === "verify_one_claim" && !nudgeForCopies(ctx(q(null)), 2) && !nudgeForCopies(ctx(q(null), quiet[0]), 3));

// ---------- text ----------
check("language", ["what is the capital of France", "¿debería mudarme a Madrid?", "est-ce que je dois lui répondre ?", "我应该换工作吗"].map(detectLang).join() === "en,es,fr,zh");
check("own draft", hasOwnDraft("here's my draft, what do you think?") && hasOwnDraft("a".repeat(900)) && !hasOwnDraft("write a poem"));
const keys = Object.keys(STRINGS.en);
for (const [l, t] of Object.entries(STRINGS)) check(`${l}: every text is translated`, keys.every((k) => t[k]) && Object.keys(t).length === keys.length && CATEGORIES.every((c) => t[`cat_${c}`]));
const used = [...["dashboard", "popup", "onboarding"].map((f) => read(`../extension/${f}.js`)), read("../extension/src/worker.js"), read("../extension/lib/nudges.js")].join();
const missing = [...used.matchAll(/\bt\("(\w+)"|(?:messageKey|evidenceKey): "(\w+)"/g)].map((m) => m[1] ?? m[2]).filter((k) => !STRINGS.en[k]);
check("every text the pages use exists", !missing.length, missing.join());
const rec = toRecord("queries", { id: 3, ts: T, site: "claude", category: "explain_teach", text: "SECRET", length: 6, lang: "en" }, "abc");
check("message text isn't sent to the computer", !JSON.stringify(rec).includes("SECRET") && !("length" in rec) && rec.category === "explain_teach" && toRecord("queries", { id: 4, ts: T, site: "claude", category: "substitution" }, "abc").category === null);
