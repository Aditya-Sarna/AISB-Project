// Turns the raw records into the numbers people see. Used by the plugins' weekly review and by the command-line
// report, so both always agree.
"use strict";
const store = require("./sovereign-store");
const { CATEGORIES, CATEGORY_NAMES, TASK_NAMES, SOURCE_NAMES, SITE_NAMES } = require("./sovereign-labels");
const DAY = store.DAY;
// A copy counts as followed up if a request is logged within this time after it (same rule as the browser extension).
const FOLLOW_UP_MS = Number(process.env.SOVEREIGN_FOLLOW_UP_MS || 3 * 60 * 1000);

const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
// n calendar days before t. Uses the calendar, not 24-hour steps, so clock changes don't shift it.
const daysBefore = (t, n) => { const d = new Date(startOfDay(t)); d.setDate(d.getDate() - n); return d.getTime(); };
const baselineEnd = (cfg) => cfg.installedAt + cfg.settings.baselineDays * DAY;
const appLabel = (r) => (r.site ? `${SITE_NAMES[r.site] || r.site} (browser)` : SOURCE_NAMES[r.source] || r.source);

// Folds the raw records into requests, nudges (with their latest response), app time and copies.
function view(since) {
  const requests = [], nudges = [], byId = Object.create(null), appTime = [], copies = [], responses = [];
  for (const r of store.readAll(since)) {
    if (r.type === "request" && CATEGORIES.includes(r.category)) requests.push(r);
    else if (r.type === "nudge") { const n = { ...r, response: null }; nudges.push(n); byId[r.id] = n; }
    else if (r.type === "nudge_response") responses.push(r);
    else if (r.type === "app_time" && typeof r.seconds === "number") appTime.push(r);
    else if (r.type === "copy") copies.push(r);
  }
  for (const r of responses) if (byId[r.id]) byId[r.id].response = r.response;
  return { requests, nudges, byId, appTime, copies };
}

// Share of requests in the categories the user wants to keep doing; other hand-offs count a quarter.
function handoff(ev, goals) {
  if (!ev.length) return null;
  const goalHits = ev.filter((e) => goals.includes(e.category)).length;
  const other = ev.filter((e) => !goals.includes(e.category) && e.category !== "learning").length;
  return Math.round(100 * Math.min(1, (goalHits + 0.25 * other) / ev.length));
}

// ---------- the combined score ----------
// Three habits, each 0-100, added up with fixed weights. A part with nothing to measure is left out and the others
// are scaled up. The weights are a judgement, not research: the score is for comparing you with yourself.
const WEIGHTS = { handedOver: 60, straightToAI: 25, uncheckedCopies: 15 };
const isHandOver = (e) => e.category === "substitution" || e.category === "delegation";
// Signs that someone worked on it before asking: their own attempt, saying so, or being elsewhere for half a minute
// or more in the half hour since their last request (reading, trying it, looking it up).
function workedFirst(e) {
  const s = e.signals;
  return !!(e.ownAttempt || e.triedFirst || (s && s.switches > 0 && s.away >= 30 && s.gap <= 1800));
}
function reliance(ev, goals, copies) {
  const asks = ev.filter(isHandOver);
  const parts = {
    handedOver: handoff(ev, goals),
    straightToAI: asks.length ? Math.round((100 * asks.filter((e) => !workedFirst(e)).length) / asks.length) : null,
    uncheckedCopies: ev.length && copies.total ? Math.round((100 * copies.without_follow_up) / copies.total) : null,
  };
  const used = Object.keys(WEIGHTS).filter((k) => parts[k] !== null), sum = used.reduce((a, k) => a + WEIGHTS[k], 0);
  return { score: parts.handedOver === null ? null : Math.round(used.reduce((a, k) => a + WEIGHTS[k] * parts[k], 0) / sum), parts, weights: WEIGHTS };
}
const median = (list) => { const s = list.filter((x) => x !== undefined).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
function behaviour(ev) {
  const seen = ev.filter((e) => e.signals), get = (k) => seen.map((e) => e.signals[k]);
  const total = (k) => get(k).reduce((a, x) => a + (x || 0), 0);
  return {
    requests: seen.length, clicks: total("clicks"), switches: total("switches"), pastes: total("pastes"),
    typing_seconds_median: median(get("typing")), seconds_since_last_request_median: median(get("gap")),
    looked_elsewhere_first: seen.filter((e) => e.signals.switches > 0).length,
  };
}
function countCopies(v, from, now) {
  const copies = { total: 0, without_follow_up: 0, by_app: {} };
  for (const c of v.copies) {
    if (c.ts < from || c.ts > now) continue;
    const k = c.count || 1, name = c.site ? appLabel(c) : c.app;
    copies.total += k;
    copies.by_app[name] = (copies.by_app[name] || 0) + k;
    // In the browser the follow-up has to be on the same site; a desktop copy can be followed up anywhere.
    const followed = v.requests.some((r) => r.ts > c.ts && r.ts <= c.ts + FOLLOW_UP_MS && (!c.site || r.site === c.site));
    if (!followed && now - c.ts >= FOLLOW_UP_MS) copies.without_follow_up += k;
  }
  return copies;
}

// options: from, now, pending (unwritten app seconds), appTimeSupported, copiesSupported
function compute(cfg, { from, now = Date.now(), pending = {} }) {
  const v = view(Math.min(from, now - store.RETENTION_DAYS * DAY));
  const goals = cfg.settings.goals;
  const excluded = new Set(cfg.settings.excludedTasks);
  const isCounted = (e) => !excluded.has(e.task || "other");
  const all = v.requests.filter((e) => e.ts >= from && e.ts <= now);
  const ev = all.filter(isCounted); // requests on tasks the user is happy to hand over don't count
  const total = ev.length;

  const byTask = {};
  for (const e of all) { const t = TASK_NAMES[e.task] || TASK_NAMES.other; byTask[t] = (byTask[t] || 0) + 1; }
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const e of ev) counts[e.category]++;

  const byApp = {};
  for (const name of [...new Set(ev.map(appLabel))].sort()) {
    const se = ev.filter((e) => appLabel(e) === name);
    byApp[name] = { requests: se.length, handoff_score: handoff(se, goals), ...(se.some((e) => e.signals) ? { behaviour: behaviour(se) } : {}) };
  }

  const seconds = {};
  for (const r of v.appTime) if (r.day >= store.dayKey(from)) seconds[r.app] = (seconds[r.app] || 0) + r.seconds;
  for (const [a, s] of Object.entries(pending)) seconds[a] = (seconds[a] || 0) + s;

  // days in a row, ending today, with requests in the categories the user wants to keep doing
  const goalDays = new Set(v.requests.filter((x) => isCounted(x) && goals.includes(x.category)).map((x) => store.dayKey(x.ts)));
  let streak = 0;
  while (streak < store.RETENTION_DAYS && goalDays.has(store.dayKey(daysBefore(now, streak)))) streak++;

  const copies = countCopies(v, from, now);
  const before = from - (now - from), earlier = v.requests.filter((e) => e.ts >= before && e.ts < from && isCounted(e));

  const daily = [];
  for (let t = startOfDay(from); t <= now; t = daysBefore(t, -1)) {
    const day = store.dayKey(t), de = ev.filter((e) => store.dayKey(e.ts) === day);
    daily.push({ day, requests: de.length, handoff_score: handoff(de, goals), ...Object.fromEntries(CATEGORIES.map((c) => [c, de.filter((e) => e.category === c).length])) });
  }

  const work = ev.filter((e) => e.category === "substitution");
  const nudges = v.nudges.filter((n) => n.ts >= from && n.ts <= now);
  return {
    total, notCounted: all.length - total, byTask, counts, byApp, daily, streak, copies,
    mix: Object.fromEntries(CATEGORIES.map((c) => [CATEGORY_NAMES[c], total ? Math.round((100 * counts[c]) / total) : 0])),
    score: handoff(ev, goals),
    reliance: reliance(ev, goals, copies),
    previous: reliance(earlier, goals, countCopies(v, before, from - 1)).score, // the same length of time just before
    behaviour: behaviour(ev),
    minutes: Object.fromEntries(Object.entries(seconds).map(([a, s]) => [a, Math.round(s / 60)])),
    ownAttempt: work.length ? Math.round((100 * work.filter((e) => e.ownAttempt).length) / work.length) : null,
    triedFirst: total ? Math.round((100 * ev.filter((e) => e.triedFirst).length) / total) : null,
    nudgesShown: nudges.length,
    nudgesAccepted: nudges.filter((n) => n.response === "accepted").length,
  };
}

// Everything the report page on the website shows: labels, counts and scores, nothing else.
function report(days) {
  const now = Date.now(), cfg = store.readSettings(), s = cfg.settings, m = compute(cfg, { from: daysBefore(now, days - 1), now });
  return {
    schema: "sovereign-report/1", generatedAt: new Date(now).toISOString(), days, goals: s.goals, notCounted: m.notCounted, requests: m.total,
    score: m.reliance.score, parts: m.reliance.parts, weights: m.reliance.weights, previous: m.previous,
    counts: m.counts, tasks: m.byTask, daily: m.daily.map(({ handoff_score, ...d }) => d), behaviour: m.behaviour,
    copies: { total: m.copies.total, without_follow_up: m.copies.without_follow_up }, nudges: { shown: m.nudgesShown, accepted: m.nudgesAccepted },
    apps: [...new Set([...Object.keys(m.byApp), ...Object.keys(m.minutes), ...Object.keys(m.copies.by_app)])].map((name) => ({
      name, requests: m.byApp[name]?.requests ?? 0, handedOver: m.byApp[name]?.handoff_score ?? null, minutes: m.minutes[name] ?? null, copies: m.copies.by_app[name] ?? 0,
      clicks: m.byApp[name]?.behaviour?.clicks ?? null, switches: m.byApp[name]?.behaviour?.switches ?? null,
    })).sort((a, b) => b.requests - a.requests),
  };
}

module.exports = { report, reliance, behaviour, workedFirst, FOLLOW_UP_MS, startOfDay, daysBefore, baselineEnd, appLabel, view, handoff, compute };
