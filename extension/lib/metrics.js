// The numbers on the popup and dashboard, and the research summary export.
import { CATEGORIES, dayKey, daysBefore, FOLLOW_UP_MS, isLateNight, LANGS, periods } from "./common.js";

// How much each category adds to the hand-off score.
function weight(category, s) {
  if (s.goals.includes(category)) return 1;
  if (category === "emotional" && !s.emotionalFeatures) return 0;
  return category === "substitution" || category === "delegation" ? 0.25 : 0;
}
export function weeklyStats(queries, copies, settings, now = Date.now()) {
  const total = queries.length;
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, queries.filter((q) => q.category === c).length]));
  const mix = Object.fromEntries(CATEGORIES.map((c) => [c, total ? counts[c] / total : 0]));
  const work = queries.filter((q) => q.category === "substitution");
  const lengths = queries.map((q) => q.length).sort((a, b) => a - b);
  const goalDays = new Set(queries.filter((q) => settings.goals.includes(q.category)).map((q) => dayKey(q.ts)));
  let streak = 0;
  while (streak < 60 && goalDays.has(dayKey(daysBefore(now, streak)))) streak++;
  const parts = CATEGORIES.map((c) => ({ category: c, weight: weight(c, settings), share: mix[c] })).filter((p) => p.weight > 0);
  return {
    total, mix, counts,
    firstResortRate: work.length ? work.filter((q) => q.firstResort).length / work.length : 0,
    draftShare: total ? queries.filter((q) => q.hasDraft).length / total : 0,
    medianLength: lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0,
    lateNightEmotional: queries.filter((q) => q.category === "emotional" && isLateNight(q.ts)).length,
    unverifiedCopies: copies.filter((c) => c.followedUp === false || (c.followedUp === undefined && now - c.ts > FOLLOW_UP_MS)).length,
    highRiskStreakDays: streak,
    relianceIndex: Math.round(100 * parts.reduce((sum, p) => sum + p.weight * p.share, 0)),
    relianceParts: parts,
  };
}

// Numbers only: no message text, no exact times. For sharing with a study.
export function pilotSummary(queries, copies, nudges, settings, now = Date.now()) {
  const daily = {};
  for (const q of queries) {
    const d = (daily[dayKey(q.ts)] ??= Object.fromEntries([...CATEGORIES, "firstResort", "withDraft"].map((k) => [k, 0])));
    d[q.category]++;
    if (q.firstResort) d.firstResort++;
    if (q.hasDraft) d.withDraft++;
  }
  const end = periods(settings, now).baseline[1];
  const phase = (inBaseline) => {
    const pick = (r) => (r.ts < end) === inBaseline;
    const { relianceParts, ...stats } = weeklyStats(queries.filter(pick), copies.filter(pick), settings, now);
    return stats;
  };
  const rated = queries.filter((q) => q.agree !== undefined);
  const agreement = (list) => ({ rated: list.length, agree: list.filter((q) => q.agree).length });
  const answered = (list, r) => list.filter((n) => n.response === r).length;
  return {
    schema: "sovereign-pilot-summary/2", // 2: days are local dates (1 used UTC dates)
    generatedAt: new Date(now).toISOString(),
    goals: settings.goals,
    settings: { maxNudgesPerDay: settings.maxNudgesPerDay, baselineDays: settings.baselineDays, emotionalFeatures: settings.emotionalFeatures },
    languages: Object.fromEntries(LANGS.map((l) => [l, queries.filter((q) => q.lang === l).length])),
    daily,
    baseline: phase(true),
    intervention: phase(false),
    nudges: Object.fromEntries(["outline_first", "decide_first", "verify_one_claim", "signpost"].map((kind) => {
      const list = nudges.filter((n) => n.kind === kind);
      return [kind, { shown: list.length, accepted: answered(list, "accepted"), dismissed: answered(list, "dismissed"), snoozed: answered(list, "snoozed_category"), disabled: answered(list, "disabled") }];
    })),
    labelAgreement: { ...agreement(rated), byCategory: Object.fromEntries(CATEGORIES.map((c) => [c, agreement(rated.filter((q) => q.category === c))])) },
  };
}
