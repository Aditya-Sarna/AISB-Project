// Decides whether a message gets a nudge. Pure functions: all state is passed in.
import { DECISIONS } from "./activities.js";
import { periods } from "./common.js";
const COOLDOWN = 2 * 3600 * 1000;

// ctx: { record, nudgesToday, lastNudge, settings, now }
function blocked(ctx) {
  const s = ctx.settings;
  if (s.paused || !s.nudgesEnabled || periods(s, ctx.now).inBaseline) return true;
  if (ctx.nudgesToday.length >= s.maxNudgesPerDay) return true;
  return !!ctx.lastNudge && ctx.now - ctx.lastNudge.ts < COOLDOWN;
}
// Once the AI has labelled the message, so after its reply. Only for what the user wants to keep doing.
export function nudgeForLabel(ctx) {
  const { record: r, settings: s } = ctx;
  if (blocked(ctx) || !s.goals.includes(r.category) || s.snoozedUntil[r.category] > ctx.now || r.hasDraft) return null;
  if (DECISIONS.includes(r.category)) return { kind: "decide_first", category: r.category, messageKey: "nudge_decide_first", evidenceKey: "why_decide_first" };
  return r.firstResort ? { kind: "try_first", category: r.category, messageKey: "nudge_try_first", evidenceKey: "why_try_first" } : null;
}
// When a message is sent: earlier answers were copied without a follow-up. Needs no label.
export function nudgeForCopies(ctx, unverifiedToday) {
  return unverifiedToday < 3 || blocked(ctx) ? null : { kind: "verify_one_claim", category: null, messageKey: "nudge_verify", evidenceKey: "why_verify" };
}
