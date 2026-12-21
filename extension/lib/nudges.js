// Decides whether a message gets a nudge. Pure functions: all state is passed in.
import { DAY, isLateNight, periods } from "./common.js";
const COOLDOWN = 2 * 3600 * 1000;

// ctx: { record, recent, nudgesToday, lastNudge, settings, now }
function blocked(ctx, category) {
  const s = ctx.settings;
  if (s.paused || !s.nudgesEnabled || periods(s, ctx.now).inBaseline) return true;
  if (ctx.nudgesToday.length >= s.maxNudgesPerDay) return true;
  if (ctx.lastNudge && ctx.now - ctx.lastNudge.ts < COOLDOWN) return true;
  return s.snoozedUntil[category] > ctx.now;
}
function forCategory(ctx) {
  const { record: r, settings: s } = ctx;
  if (blocked(ctx, r.category)) return null;
  const isGoal = s.goals.includes(r.category);
  if (r.category === "emotional" && s.emotionalFeatures) {
    return isLateNight(r.ts) ? { kind: "signpost", category: "emotional", messageKey: "nudge_signpost", evidenceKey: "why_signpost" } : null;
  }
  if (r.category === "substitution" && isGoal && r.firstResort && !r.hasDraft) {
    return { kind: "outline_first", category: r.category, messageKey: "nudge_outline_first", evidenceKey: "why_outline_first" };
  }
  if (r.category === "delegation") {
    const recent = ctx.recent.filter((q) => q.category === "delegation" && q.ts >= ctx.now - 3 * DAY).length;
    if (isGoal || recent >= 3) return { kind: "decide_first", category: r.category, messageKey: "nudge_decide_first", evidenceKey: "why_decide_first" };
  }
  return null;
}
function forCopies(ctx, unverifiedToday) {
  if (unverifiedToday < 3 || blocked(ctx, "lookup")) return null;
  return { kind: "verify_one_claim", category: null, messageKey: "nudge_verify", evidenceKey: "why_verify" };
}
export const pickNudge = (ctx, unverifiedToday) => forCategory(ctx) ?? forCopies(ctx, unverifiedToday);
