// The researchers' pages and the sign-up page. Plain HTML without any script; every value is escaped by html``.
"use strict";
const { CATEGORIES, CATEGORY_NAMES, CATEGORY_NUMBERS, TASK_NAMES } = require("../servers/sovereign-labels");
const { appLabel } = require("../servers/sovereign-metrics");
const { deriveRows, NUDGE_METRICS, toCsv } = require("../servers/sovereign-measures");
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join("") : v == null || v === false ? "" : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
const html = (s, ...v) => new Safe(s.reduce((a, t, i) => a + esc(v[i - 1]) + t));

const STYLE = `:root{color-scheme:light dark;--ink:#1d2a26;--soft:#5b6b65;--line:#d8dfdb;--bg:#f7f9f8;--card:#fff;--main:#1f6f57;--bad:#a4342a}
@media(prefers-color-scheme:dark){:root{--ink:#e6eeea;--soft:#9db0a8;--line:#33413b;--bg:#141a18;--card:#1c2522;--main:#6cc7a7;--bad:#f0978d}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:1080px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:1.6rem;margin:.2em 0 .6em}h2{font-size:1.15rem;margin:2em 0 .6em}a{color:var(--main)}.soft{color:var(--soft)}.bad{color:var(--bad)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.card,form.box{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}.card b{display:block;font-size:1.5rem;font-variant-numeric:tabular-nums}
.wide{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:10px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px 12px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child td{border-bottom:0}th{font-size:.85rem;color:var(--soft);font-weight:600}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.prompt{white-space:pre-wrap;overflow-wrap:anywhere;max-width:560px;max-height:12em;overflow:auto}meter{width:120px;height:12px}
label{display:block;margin:0 0 12px}input[type=text],input[type=email],input[type=password]{display:block;width:100%;max-width:420px;padding:9px;font:inherit;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:inherit}
button,.button{display:inline-block;font:inherit;padding:8px 14px;border:1px solid var(--main);border-radius:7px;background:var(--main);color:var(--card);text-decoration:none;cursor:pointer}button.plain,.button.plain{background:transparent;color:var(--main)}button.danger{background:transparent;border-color:var(--bad);color:var(--bad)}:focus-visible{outline:3px solid var(--main);outline-offset:2px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.row form{margin:0}code.big{font-size:1.4rem;letter-spacing:.04em;user-select:all}nav{display:flex;gap:16px;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:12px;margin-bottom:20px}`;
const page = (title, body, admin = false) => "<!doctype html>" + html`<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title} · Sovereign study</title><link rel="stylesheet" href="/style.css"></head><body><main>${admin && html`<nav><a href="/admin">All participants</a><form method="post" action="/admin/logout"><button class="plain">Sign out</button></form></nav>`}<h1>${title}</h1>${body}</main></body></html>`;

const clock = (zone) => { let f; try { f = new Intl.DateTimeFormat("en-CA", { timeZone: zone || "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); } catch { return clock(null); } return (t) => f.format(t).replace(", ", " "); };
const zoneOf = (devices) => devices.findLast((d) => d.zone)?.zone ?? null;
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null), show = (v, unit = "") => (v == null ? "–" : `${v.toLocaleString("en")}${unit}`);

// One person, all platforms together. null means it wasn't measured or there's nothing to divide by; never zero.
function totals(db, id) {
  const v = db.messages(id), devices = db.devices(id), at = clock(zoneOf(devices)), day = (t) => at(t).slice(0, 10);
  const apps = {}, categories = {}, tasks = {}, days = {};
  for (const m of v.messages) {
    const a = (apps[appLabel(m)] ??= { messages: 0, labelled: 0, prompts: 0, last: 0 });
    a.messages++; a.labelled += m.category ? 1 : 0; a.prompts += m.prompt ? 1 : 0; a.last = Math.max(a.last, m.ts);
    if (m.category) categories[m.category] = (categories[m.category] || 0) + 1;
    tasks[m.task] = (tasks[m.task] || 0) + 1;
    (days[day(m.ts)] ??= {})[appLabel(m)] = (days[day(m.ts)][appLabel(m)] || 0) + 1;
  }
  const labelled = v.messages.filter((m) => m.category).length, asks = v.messages.filter((m) => m.category && !m.followUp);
  return {
    apps, categories, tasks, days, devices, at, v,
    messages: v.messages.length, labelled, prompts: v.messages.filter((m) => m.prompt).length, activeDays: Object.keys(days).length,
    copies: v.copies.length ? v.copies.reduce((n, c) => n + (c.count || 1), 0) : null, minutes: v.appTime.length ? Math.round(v.appTime.reduce((n, a) => n + a.seconds, 0) / 60) : null,
    ownWork: pct(asks.filter((m) => m.ownAttempt || m.triedFirst).length, asks.length), last: v.messages.at(-1)?.ts ?? null,
  };
}
const back = (error) => error && html`<p class="bad" role="alert">${error}</p>`;
const pages = {
  login: (error) => page("Researcher sign-in", html`${back(error)}<form class="box" method="post" action="/admin/login"><label>Study password<input type="password" name="key" required autocomplete="current-password"></label><button>Sign in</button></form>`),
  signup: (error) => page("Join the study", html`<p>For people who have signed the participant agreement. You'll get a personal code to enter in Sovereign on your computer and in your browser.</p>${back(error)}<form class="box" method="post" action="/signup"><label>Your name<input type="text" name="name" required maxlength="100" autocomplete="name"></label><label>Email<input type="email" name="email" required maxlength="200" autocomplete="email"></label><label>Study key, from the researchers<input type="password" name="key" required autocomplete="off"></label><label><input type="checkbox" name="agreed" value="yes" required> I've signed the agreement. I know that my messages to AI apps are recorded in full.</label><button>Get my code</button></form>`),
  code: ({ id, code }, admin) => page(admin ? `Code for ${id}` : "You're in", html`<p><code class="big">${code}</code></p><p>${admin ? "Send this to the participant." : "Keep this code."} It's shown only once.</p><h2>What to do with it</h2><ol><li><b>On the computer:</b> run the Sovereign installer. It asks for the code.</li><li><b>In the browser:</b> open Sovereign's weekly review and enter the same code under “The study”.</li></ol><p class="soft">Use the same code on every computer and browser. That's what brings the data together.</p>`, admin),
  message: (title, text, admin) => page(title, html`<p>${text}</p>`, admin),
  people(db) {
    const list = db.people().map((p) => ({ p, t: totals(db, p.id) }));
    return page("Participants", html`<div class="row"><a class="button" href="/admin/export/messages.csv">All messages (CSV)</a><a class="button plain" href="/admin/export/metrics.csv">All detailed metrics (CSV)</a><a class="button plain" href="/admin/log">Access log</a></div>
<h2>${list.length} ${list.length === 1 ? "person" : "people"}</h2><div class="wide"><table><thead><tr><th>Participant</th><th>Name</th><th class="n">Messages</th><th class="n">Labelled</th><th>Platforms</th><th class="n">Days active</th><th>Last message</th></tr></thead><tbody>${list.map(({ p, t }) => html`<tr><td><a href="/admin/p/${p.id}">${p.id}</a>${!p.active && html` <span class="bad">stopped</span>`}</td><td>${p.name}</td><td class="n">${show(t.messages)}</td><td class="n">${show(pct(t.labelled, t.messages), "%")}</td><td>${Object.keys(t.apps).join(", ") || "–"}</td><td class="n">${t.activeDays}</td><td>${t.last ? t.at(t.last) : "–"}</td></tr>`)}</tbody></table></div>
<h2>Add someone</h2><form class="box" method="post" action="/admin/add"><label>Name<input type="text" name="name" required maxlength="100"></label><label>Email (optional)<input type="email" name="email" maxlength="200"></label><button>Make a code</button></form>`, true);
  },
  person(db, p, n) {
    const t = totals(db, p.id), SIZE = 50, last = Math.max(1, Math.ceil(t.v.messages.length / SIZE)), at = Math.min(Math.max(1, n || 1), last), some = t.v.messages.toReversed().slice((at - 1) * SIZE, at * SIZE);
    const names = Object.keys(t.apps), top = Math.max(1, ...Object.values(t.categories));
    const post = (action, label, cls = "plain") => html`<form method="post" action="/admin/p/${p.id}/${action}"><button class="${cls}">${label}</button></form>`;
    return page(`${p.id}${p.name ? ` · ${p.name}` : ""}`, html`<p class="soft">${p.email} ${!p.active && html`<span class="bad">No longer sending data.</span>`}</p>
<div class="cards">${[["Messages", show(t.messages)], ["Labelled", show(pct(t.labelled, t.messages), "%")], ["Prompts saved", show(t.prompts)], ["Days active", t.activeDays], ["Tried first or had a draft", show(t.ownWork, "%")], ["Copies", show(t.copies)], ["Minutes in AI apps", show(t.minutes)]].map(([k, v]) => html`<div class="card"><b>${v}</b><span class="soft">${k}</span></div>`)}</div>
<h2>By platform</h2><div class="wide"><table><thead><tr><th>Platform</th><th class="n">Messages</th><th class="n">Labelled</th><th class="n">Prompts saved</th><th>Last message</th></tr></thead><tbody>${names.map((a) => html`<tr><td>${a}</td><td class="n">${show(t.apps[a].messages)}</td><td class="n">${show(pct(t.apps[a].labelled, t.apps[a].messages), "%")}</td><td class="n">${show(t.apps[a].prompts)}</td><td>${t.at(t.apps[a].last)}</td></tr>`)}</tbody></table></div>
<h2>What they ask for</h2><div class="wide"><table><thead><tr><th>Category</th><th class="n">Messages</th><th class="n">Share</th><th></th></tr></thead><tbody>${Object.entries(t.categories).sort((a, b) => b[1] - a[1]).map(([c, k]) => html`<tr><td>${CATEGORY_NUMBERS[c]}. ${CATEGORY_NAMES[c]}</td><td class="n">${k}</td><td class="n">${pct(k, t.labelled)}%</td><td><meter min="0" max="${top}" value="${k}">${k}</meter></td></tr>`)}</tbody></table></div>
<h2>Day by day</h2><div class="wide"><table><thead><tr><th>Day</th>${names.map((a) => html`<th class="n">${a}</th>`)}<th class="n">Total</th></tr></thead><tbody>${Object.entries(t.days).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, by]) => html`<tr><td>${d}</td>${names.map((a) => html`<td class="n">${by[a] ?? 0}</td>`)}<td class="n">${Object.values(by).reduce((x, y) => x + y, 0)}</td></tr>`)}</tbody></table></div>
<h2>Messages</h2><p class="soft">Newest first. Times are the participant's own (${zoneOf(t.devices) ?? "UTC"}).</p><div class="wide"><table><thead><tr><th>Time</th><th>Platform</th><th>Category</th><th>Prompt</th></tr></thead><tbody>${some.map((m) => html`<tr><td>${t.at(m.ts)}</td><td>${appLabel(m)}</td><td>${m.category ? `${CATEGORY_NUMBERS[m.category]}. ${CATEGORY_NAMES[m.category]}` : html`<span class="soft">no label</span>`}${m.followUp && html`<br><span class="soft">follow-up</span>`}</td><td><div class="prompt" tabindex="0">${m.prompt ?? html`<span class="soft">not saved</span>`}</div></td></tr>`)}</tbody></table></div>
<p class="row">${at > 1 && html`<a href="?page=${at - 1}">Newer</a>`}<span class="soft">Page ${at} of ${last}</span>${at < last && html`<a href="?page=${at + 1}">Older</a>`}</p>
<h2>Devices</h2><div class="wide"><table><thead><tr><th>Kind</th><th>System</th><th>Joined</th><th>Last sent</th></tr></thead><tbody>${t.devices.map((d) => html`<tr><td>${d.kind}</td><td>${d.platform ?? "–"}</td><td>${t.at(d.created)}</td><td>${d.seen ? t.at(d.seen) : "nothing yet"}</td></tr>`)}</tbody></table></div>
<h2>Manage</h2><div class="row"><a class="button" href="/admin/export/messages.csv?p=${p.id}">Messages (CSV)</a><a class="button plain" href="/admin/export/metrics.csv?p=${p.id}">Detailed metrics (CSV)</a>${post("code", "New code")}${p.active ? post("stop", "Stop collecting") : post("start", "Allow again")}<a class="button plain" href="/admin/p/${p.id}/erase">Erase…</a></div>`, true);
  },
  erase: (p) => page(`Erase ${p.id}?`, html`<p>This deletes ${p.id} and everything they sent. It can't be undone. Daily backups still hold it for up to a week.</p><div class="row"><form method="post" action="/admin/p/${p.id}/erase"><button class="danger">Erase everything</button></form><a href="/admin/p/${p.id}">Keep it</a></div>`, true),
  log: (db) => page("Access log", html`<div class="wide"><table><thead><tr><th>Time (UTC)</th><th>What</th><th>Participant</th></tr></thead><tbody>${db.log().map((l) => html`<tr><td>${clock(null)(l.ts)}</td><td>${l.what}</td><td>${l.participant}</td></tr>`)}</tbody></table></div>`, true),
};

// Quoted where needed; a leading =, +, - or @ is defused so a spreadsheet can't run it as a formula.
const cell = (v) => { if (v == null) return ""; let s = String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
const COLUMNS = ["participant", "time_utc", "local_time", "platform", "source", "site", "category_number", "category", "task", "follow_up", "own_attempt", "tried_first", "first_message", "clicks", "switches", "away_seconds", "typing_seconds", "pastes", "gap_seconds", "prompt"];
function* messagesCsv(db, ids) {
  yield COLUMNS.join(",") + "\n";
  for (const id of ids) {
    const at = clock(zoneOf(db.devices(id)));
    for (const m of db.messages(id).messages) { const s = m.signals ?? {}; yield [id, new Date(m.ts).toISOString(), at(m.ts), appLabel(m), m.source, m.site, CATEGORY_NUMBERS[m.category], CATEGORY_NAMES[m.category], TASK_NAMES[m.task] ?? m.task, m.followUp ?? false, m.ownAttempt, m.triedFirst, m.firstResort, s.clicks, s.switches, s.away, s.typing, s.pastes, s.gap, m.prompt].map(cell).join(",") + "\n"; }
  }
}
function* metricsCsv(db, ids) {
  let head = false;
  for (const id of ids) {
    const [first, ...lines] = toCsv(Object.fromEntries(Object.entries(db.segments(id)).map(([s, r]) => [s, deriveRows(r)])), NUDGE_METRICS).trimEnd().split("\n");
    if (!head) { head = true; yield `participant,${first}\n`; }
    for (const l of lines) if (l) yield `${id},${l}\n`;
  }
}
module.exports = { STYLE, pages, totals, messagesCsv, metricsCsv, CATEGORIES };
