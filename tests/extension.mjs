// The extension's logic, compared with the original 1.0.0 build wherever behaviour should be the same.
import fs from "node:fs";
import { createRequire } from "node:module";
import { Classifier } from "../extension/lib/classifier.js";
import { CATEGORIES, DAY, DEFAULTS, dayKey } from "../extension/lib/common.js";
import { pilotSummary, weeklyStats } from "../extension/lib/metrics.js";
import { pickNudge } from "../extension/lib/nudges.js";
import { STRINGS } from "../extension/lib/strings.js";
import { toRecord } from "../extension/lib/bridge.js";
const { check } = createRequire(import.meta.url)("./helpers.js");
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const cut = (src, end, names) => new Function(src.slice(src.indexOf("(()=>{") + 6, src.indexOf(end)) + `;return {${names}};`)();
const oldBg = cut(read("fixtures/extension-1.0.0/background.js"), "var I={onboarded", "f,A,q");
const oldDash = cut(read("fixtures/extension-1.0.0/dashboard.js"), "var N={onboarded", "k,P");

const model = JSON.parse(read("../extension/model.json")), now = new Classifier(model), before = new oldBg.f(model);
const samples = ["write my essay about the french revolution", "should i quit my job?", "what is the capital of France", "I feel so lonely tonight", "give me hints, not the answer", "here's my draft, what do you think?", "¿debería mudarme a Madrid?", "Explícame cómo funciona la fotosíntesis", "écris une lettre de motivation pour moi", "est-ce que je dois lui répondre ?", "帮我写一篇关于历史的文章", "我应该换工作吗", "别直接给我答案，给点提示", "fix this", "ok", "🙂", "a".repeat(900), "don’t give me the solution"];
let same = 0;
for (const a of samples) for (const b of ["", ...samples.slice(0, 8)]) {
  const t = `${a} ${b}`.trim(), x = now.classify(t), y = before.classify(t);
  if (x.category === y.category && Math.abs(x.confidence - y.confidence) < 1e-9 && x.lang === y.lang && x.hasDraft === y.hasDraft) same++; else console.log("differs:", t.slice(0, 60), x, y);
}
check("classifier gives the same labels as 1.0.0", same === samples.length * 9, `${same}`);

// random but repeatable
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)];
const T = new Date(2026, 5, 15, 15).getTime();
const query = () => ({ ts: T - rnd() * 7 * DAY, category: pick(CATEGORIES), length: Math.floor(rnd() * 500), lang: pick(["en", "fr"]), firstResort: rnd() < 0.5, hasDraft: rnd() < 0.3 });
let stats = 0, nudges = 0, shown = 0;
for (let i = 0; i < 300; i++) {
  const s = { ...DEFAULTS, installedAt: T - pick([3, 30]) * DAY, goals: pick([["substitution", "delegation"], [], ["emotional", "lookup"]]), emotionalFeatures: rnd() < 0.5, snoozedUntil: rnd() < 0.2 ? { substitution: T + DAY } : {}, paused: rnd() < 0.05 };
  const q = Array.from({ length: Math.floor(rnd() * 40) }, query), c = [{ ts: T - DAY, followedUp: false }, { ts: T - DAY, followedUp: true }];
  if (JSON.stringify(weeklyStats(q, c, s, T)) === JSON.stringify(oldDash.k(q, c, s, T))) stats++;
  const ts = pick([T, new Date(2026, 5, 15, 23, 30).getTime()]), copies = pick([0, 0, 4]);
  const ctx = { record: { ...query(), ts }, recent: q, nudgesToday: pick([[], [{}], [{}, {}]]), lastNudge: pick([null, { ts: ts - 3600e3 }, { ts: ts - 3 * 3600e3 }]), settings: s, now: ts };
  const a = pickNudge(ctx, copies), b = oldBg.A(ctx) ?? oldBg.q(copies, ctx);
  if (a) shown++;
  if (JSON.stringify(a) === JSON.stringify(b)) nudges++;
}
check("weekly numbers match 1.0.0", stats === 300, `${stats}/300`);
check("nudge decisions match 1.0.0", nudges === 300 && shown > 20, `${nudges}/300, ${shown} shown`);

const s = { ...DEFAULTS, installedAt: T - 30 * DAY };
check("research summary uses the local date", Object.keys(pilotSummary([{ ...query(), ts: new Date(2026, 5, 15, 1).getTime() }], [], [], s, T).daily)[0] === "2026-06-15" && dayKey(new Date(2026, 0, 1, 0, 5)) === "2026-01-01");
check("a copy nobody followed up counts, even with no later message", weeklyStats([], [{ ts: T - 600000 }, { ts: T - 1000 }], s, T).unverifiedCopies === 1);
const keys = Object.keys(STRINGS.en);
for (const [l, t] of Object.entries(STRINGS)) check(`${l}: every text is translated`, keys.every((k) => t[k]) && Object.keys(t).length === keys.length);
const rec = toRecord("queries", { id: 3, ts: T, site: "claude", category: "lookup", text: "SECRET", length: 6, lang: "en" }, "abc");
check("message text isn't sent to the computer", !JSON.stringify(rec).includes("SECRET") && !("length" in rec));
