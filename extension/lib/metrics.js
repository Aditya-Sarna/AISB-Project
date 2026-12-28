// The numbers on the popup and dashboard, and the research summary export.
import { CATEGORIES } from "./activities.js";
import { AI_SITES, dayKey, daysBefore, FOLLOW_UP_MS, LANGS, periods } from "./common.js";

export function weeklyStats(queries, copies, settings, now = Date.now()) {
  const total = queries.length, labelled = queries.filter((q) => CATEGORIES.includes(q.category)).length;
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, queries.filter((q) => q.category === c).length]));
  const mix = Object.fromEntries(CATEGORIES.map((c) => [c, labelled ? counts[c] / labelled : 0]));
  const kept = queries.filter((q) => settings.goals.includes(q.category));
  const lengths = queries.map((q) => q.length).sort((a, b) => a - b);
  const goalDays = new Set(queries.filter((q) => settings.goals.includes(q.category)).map((q) => dayKey(q.ts)));
  let streak = 0;
  while (streak < 60 && goalDays.has(dayKey(daysBefore(now, streak)))) streak++;
  return {
    total, labelled, mix, counts,
    firstResortRate: kept.length ? kept.filter((q) => q.firstResort && !q.hasDraft).length / kept.length : null,
    draftShare: total ? queries.filter((q) => q.hasDraft).length / total : 0,
    medianLength: lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0,
    unverifiedCopies: copies.filter((c) => c.followedUp === false || (c.followedUp === undefined && now - c.ts > FOLLOW_UP_MS)).length,
    highRiskStreakDays: streak,
    relianceIndex: labelled ? Math.round((100 * kept.length) / labelled) : null, // the share of labelled messages in what you want to keep doing
  };
}

// How many of its messages each AI labelled. Messages from before 2.0, with the old labels, are left out.
export function aiLabelStats(queries) {
  return Object.keys(AI_SITES).flatMap((site) => {
    const from = queries.filter((q) => q.site === site && (q.category === null || CATEGORIES.includes(q.category)));
    return from.length ? [{ site, messages: from.length, labelled: from.filter((q) => q.category).length }] : [];
  });
}

// Numbers only: no message text, no exact times. For sharing with a study.
export function pilotSummary(queries, copies, nudges, settings, now = Date.now()) {
  const daily = {};
  for (const q of queries) {
    const d = (daily[dayKey(q.ts)] ??= Object.fromEntries(["unlabelled", ...CATEGORIES, "firstResort", "withDraft"].map((k) => [k, 0])));
    d[CATEGORIES.includes(q.category) ? q.category : "unlabelled"]++;
    if (q.firstResort) d.firstResort++;
    if (q.hasDraft) d.withDraft++;
  }
  const end = periods(settings, now).baseline[1];
  const phase = (inBaseline) => {
    const pick = (r) => (r.ts < end) === inBaseline;
    return weeklyStats(queries.filter(pick), copies.filter(pick), settings, now);
  };
  const rated = queries.filter((q) => q.agree !== undefined && CATEGORIES.includes(q.category));
  const agreement = (list) => ({ rated: list.length, agree: list.filter((q) => q.agree).length });
  const answered = (list, r) => list.filter((n) => n.response === r).length;
  return {
    schema: "sovereign-pilot-summary/4", // 4: ten categories; 3: the 38 work activities (before: five other labels); 2: days are local dates (1 used UTC dates)
    generatedAt: new Date(now).toISOString(),
    goals: settings.goals,
    settings: { maxNudgesPerDay: settings.maxNudgesPerDay, baselineDays: settings.baselineDays },
    languages: Object.fromEntries(LANGS.map((l) => [l, queries.filter((q) => q.lang === l).length])),
    daily,
    baseline: phase(true),
    intervention: phase(false),
    nudges: Object.fromEntries(["try_first", "decide_first", "verify_one_claim"].map((kind) => {
      const list = nudges.filter((n) => n.kind === kind);
      return [kind, { shown: list.length, accepted: answered(list, "accepted"), dismissed: answered(list, "dismissed"), snoozed: answered(list, "snoozed_category"), disabled: answered(list, "disabled") }];
    })),
    labelAgreement: { ...agreement(rated), byCategory: Object.fromEntries(CATEGORIES.map((c) => [c, agreement(rated.filter((q) => q.category === c))])) },
  };
}
