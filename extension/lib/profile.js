// Applies the answers from the website's setup survey. Same code format as servers/sovereign-profile.js; the tests
// check that both read every code the same way.
import { GOALS, KEEP_GROUPS } from "./activities.js";
const KEEP = ["making", "deciding", "finding", "people"]; // question 5
const LIMITS = [6, 4, 127, 127, 15, 4, 3, 4, 3]; // the largest number each question can have
const ANY = new Set([2, 3, 4]); // "pick any" questions can be 0

export function settingsFrom(code) {
  const m = /^SV1((?:-\d{1,3})+)$/.exec(String(code).trim().toUpperCase());
  const n = m ? m[1].slice(1).split("-").map(Number) : [];
  if (n.length !== LIMITS.length || n.some((x, i) => x > LIMITS[i] || (x === 0 && !ANY.has(i)))) return null;
  const keep = KEEP.filter((_, i) => n[4] & (1 << i)).flatMap((k) => KEEP_GROUPS[k]);
  return {
    setupCode: m[0], onboarded: true, goals: GOALS.filter((g) => keep.includes(g)), snoozedUntil: {},
    nudgesEnabled: n[7] !== 4, ...(n[7] !== 4 ? { maxNudgesPerDay: n[8] } : {}),
  };
}
