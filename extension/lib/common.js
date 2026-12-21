// Vocabulary, default settings and date helpers.
export const CATEGORIES = ["lookup", "learning", "substitution", "delegation", "emotional"];
export const GOALS = ["substitution", "delegation", "emotional", "lookup"];
export const LANGS = ["en", "es", "fr", "zh"];
export const LANG_NAMES = { en: "English", es: "Español", fr: "Français", zh: "中文" };
export const DAY = 24 * 3600 * 1000;
export const FOLLOW_UP_MS = 3 * 60 * 1000;

export const DEFAULTS = {
  onboarded: false,
  installedAt: 0,
  uiLang: "auto",
  goals: ["substitution", "delegation"],
  nudgesEnabled: true,
  maxNudgesPerDay: 2,
  baselineDays: 7,
  keepText: false,
  emotionalFeatures: false,
  trackCopies: true,
  trackActivity: true,
  setupCode: null,
  snoozedUntil: {},
  disabledSites: [],
  paused: false,
};

export const SITE = "https://sovereign-ai-habits.vercel.app";
export function startOfDay(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
// n calendar days before t. Uses the calendar, not 24-hour steps, so clock changes don't shift it.
export function daysBefore(t, n) { const d = new Date(startOfDay(t)); d.setDate(d.getDate() - n); return d.getTime(); }
// The date where the user is. (toISOString would give the UTC date, a day early east of Greenwich.)
export function dayKey(t) {
  const d = new Date(t), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const isLateNight = (t) => { const h = new Date(t).getHours(); return h >= 23 || h < 5; };

// The baseline: the first days after install, when Sovereign only watches.
export function periods(settings, now = Date.now()) {
  const end = settings.installedAt + settings.baselineDays * DAY;
  return { inBaseline: now < end, baseline: [settings.installedAt, end], current: [now - 7 * DAY, now] };
}
