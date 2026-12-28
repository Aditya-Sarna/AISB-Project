// The survey codes: the website, the apps and the extension must read every code the same way.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { check, ROOT } = require("./helpers"), P = require("../servers/sovereign-profile"), fs = require("fs"), path = require("path");
globalThis.chrome ??= { runtime: {}, i18n: { getMessage: (k) => k }, storage: {} };
const { settingsFrom } = await import("../extension/lib/profile.js");
const any = (l) => l[Math.floor(Math.random() * l.length)], skill = fs.readFileSync(path.join(ROOT, "skills", "sovereign-check", "SKILL.md"), "utf8");
let same = 0, agree = 0, stable = 0, lost = [];
const N = 3000;
for (let n = 0; n < N; n++) {
  const p = {};
  for (const q of P.QUESTIONS) { const ids = q.options.map(([x]) => x); p[q.id] = q.many ? ids.filter(() => Math.random() < 0.5) : any(ids); }
  const clean = P.checkProfile(p), code = P.encode(clean), back = P.decode(code);
  same += JSON.stringify(back) === JSON.stringify(clean);
  const a = P.toSettings(back), b = settingsFrom(code);
  const goals = (g) => (Array.isArray(g) ? [...g] : Object.keys(g).filter((k) => g[k])).sort().join();
  const ok = b && goals(a.goals) === goals(b.goals) && a.nudgesEnabled === b.nudgesEnabled && (!a.nudgesEnabled || a.maxNudgesPerDay === b.maxNudgesPerDay);
  agree += !!ok; if (!ok && !lost.length) lost = [code, a, b];
  const once = P.personalise(skill, back); stable += P.personalise(once, back) === once && once.startsWith("---\n") && !once.includes("Not set up yet");
}
check("codes keep every answer", same === N, same);
check("apps and extension read codes the same way", agree === N, JSON.stringify([agree, lost]));
check("skill can be personalised again and again", stable === N, stable);
check("answers saved before 2.0 still count", P.checkProfile({ ...P.DEFAULTS, keep: ["substitution", "lookup"] }).keep.join() === "making,finding");
check("bad codes refused by both", ["", "SV1-", "SV1-9-9-9-9-9-9-9-9-9", "SV1-1-1-1", "SV2-1-1-1-1-1-1-1-1-1", "SV1-1-1-1-1-1-1-1-1-1; rm -rf ~", "<script>", null, 5].every((c) => !P.decode(c) && !settingsFrom(c)));
check("the text has no leftover blanks", !/undefined|\bnull\b|NaN|\[object|\{\{/.test(P.profileText(P.checkProfile({ ...P.DEFAULTS, uses: [], handOver: [], keep: [] }))));
