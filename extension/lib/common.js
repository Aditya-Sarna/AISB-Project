// Default settings, the AI sites and date helpers. The categories are in activities.js.
import { BEFORE_2, BEFORE_10, DEFAULT_GOALS, KEEP_GROUPS } from "./activities.js";
export const LANGS = ["en", "es", "fr", "zh"];
export const LANG_NAMES = { en: "English", es: "Español", fr: "Français", zh: "中文" };
export const DAY = 24 * 3600 * 1000;
export const FOLLOW_UP_MS = 3 * 60 * 1000;

export const DEFAULTS = {
  onboarded: false,
  installedAt: 0,
  uiLang: "auto",
  goals: DEFAULT_GOALS,
  nudgesEnabled: true,
  maxNudgesPerDay: 2,
  baselineDays: 7,
  keepText: false,
  trackCopies: true,
  trackActivity: true,
  researchMetrics: false, // the detailed list in measures.js
  aiProblem: null, // { site, reason }: why the last message got no label from its AI
  guide: null, // { site, ts }: somebody is setting this AI up now, so its site shows the steps
  pastedInChat: {}, // { site: time }: the instruction was sent as a message, where it only works for that chat
  setupCode: null,
  snoozedUntil: {},
  disabledSites: [],
  paused: false,
};

// Where each site keeps the instructions it follows in every chat (looked up 22 Dec 2026; the menus change often).
export const AI_SITES = {
  chatgpt: { name: "ChatGPT", where: "Settings → Personalization → Custom instructions → ChatGPT", open: "https://chatgpt.com/#settings/Personalization" },
  // The owner's account has the tab Your Claude (seen 23 Dec 2026); Claude's help page says Account in the older layout.
  claude: { name: "Claude", where: "Settings → Your Claude → Instructions (no Your Claude tab? Account → Instructions for Claude)", open: "https://claude.ai/settings" },
  gemini: { name: "Gemini", where: "Settings → Personal Intelligence → Instructions for Gemini → Add", open: "https://gemini.google.com/saved-info" },
};
// Goals saved before 2.0 used five other labels. Each stands for a few of today's categories.
// A category from before 3.1 is one of today's ten now.
export const nowIs = (c) => (c && Object.hasOwn(BEFORE_10, c) ? BEFORE_10[c] : c);
export const upgradeGoals = (list) => [...new Set(list.flatMap((g) => (Object.hasOwn(BEFORE_2, g) ? KEEP_GROUPS[BEFORE_2[g]] : [nowIs(g)])))];

// pilot.json, written by the build. In the pilot (recordAll) participants have agreed to everything in writing, so there is
// nothing to choose: all of it is recorded, and there are no nudges, whatever was saved before.
let editionFile = null;
export const PILOT_SETTINGS = { nudgesEnabled: false, keepText: true, researchMetrics: true, trackCopies: true, trackActivity: true, disabledSites: [] };
export async function pilotConfig() {
  if (!globalThis.chrome?.runtime?.getURL) return { server: "", recordAll: false, nudges: true };
  editionFile ??= fetch(chrome.runtime.getURL("pilot.json")).then((r) => r.json()).catch(() => { editionFile = null; throw new Error("pilot.json could not be read"); });
  return editionFile; // no guess: a pilot must not go on with the settings of the public version
}

export const SITE = "https://sovereign-ai-habits.vercel.app";
export function startOfDay(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
// n calendar days before t. Uses the calendar, not 24-hour steps, so clock changes don't shift it.
export function daysBefore(t, n) { const d = new Date(startOfDay(t)); d.setDate(d.getDate() - n); return d.getTime(); }
// The date where the user is. (toISOString would give the UTC date, a day early east of Greenwich.)
export function dayKey(t) {
  const d = new Date(t), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// The baseline: the first days after install, when Sovereign only watches.
export function periods(settings, now = Date.now()) {
  const end = settings.installedAt + settings.baselineDays * DAY;
  return { inBaseline: now < end, baseline: [settings.installedAt, end], current: [now - 7 * DAY, now] };
}
