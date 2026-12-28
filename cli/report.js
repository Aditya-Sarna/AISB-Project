// The combined report as one self-contained HTML page (no scripts, no network), in the style of the extension.
"use strict";
const { CATEGORIES, CATEGORY_NAMES, CATEGORY_NUMBERS } = require("../servers/sovereign-labels");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (v, unit = "") => (v == null ? "–" : `${v}${unit}`);
// Ten shades can't be told apart, so the chart joins some categories; the table below it has every one.
const SHADES = ["#0a0a0a", "#4d4d4d", "#8c8c8c", "#b5b5b5", "#d9d9d9"];
const PARTS = [["Find out, explain", "find_learn", "explain_teach"], ["Write, create, persuade", "write_create", "persuade_sell"], ["Analyse, decide, plan", "analyse_check", "decide_plan"], ["Code and computers", "code_computers"], ["People and paperwork", "messages_people", "admin_physical"], ["Unclear or no label", "unclear", "unlabelled"]].map(([name, ...of], i) => ({ name, of, shade: SHADES[i] ?? "#ffffff" }));

function dailyChart(daily) {
  const W = 920, H = 200, top = 16, max = Math.max(1, ...daily.map((d) => d.requests)), step = W / daily.length;
  const width = Math.min(48, step * 0.7), every = Math.ceil(daily.length / 10);
  const cols = daily.map((d, i) => {
    const x = i * step + (step - width) / 2;
    let y = top + H;
    const parts = PARTS.map((g) => ({ ...g, count: g.of.reduce((a, c) => a + (d[c] || 0), 0) })).filter((g) => g.count).map((g) => { const h = (g.count / max) * H; y -= h; return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${h.toFixed(1)}" fill="${g.shade}" stroke="${g.shade === "#ffffff" ? "#8c8c8c" : "#fff"}"><title>${esc(d.day)}: ${esc(g.name)} ${g.count}</title></rect>`; }).join("");
    const mid = (x + width / 2).toFixed(1);
    return parts + (d.requests ? `<text x="${mid}" y="${(y - 4).toFixed(1)}" text-anchor="middle">${d.requests}</text>` : "") +
      (i % every === 0 ? `<text class="muted" x="${mid}" y="${top + H + 18}" text-anchor="middle">${esc(d.day.slice(8))}/${esc(d.day.slice(5, 7))}</text>` : "");
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H + top + 24}" role="img" aria-label="Requests per day"><line x1="0" x2="${W}" y1="${top + H}" y2="${top + H}" stroke="#0a0a0a"/>${cols}</svg>
<div class="legend">${PARTS.map((g) => `<span><i style="background:${g.shade};outline:1px solid #8c8c8c"></i>${esc(g.name)}</span>`).join("")}</div>`;
}
const table = (head, rows) => (rows.length ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p class="muted">Nothing recorded.</p>`);
const byCount = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);

module.exports = function html({ m, cfg, days, now }) {
  const apps = new Set([...Object.keys(m.byApp), ...Object.keys(m.minutes), ...Object.keys(m.copies.by_app)]);
  const stats = [[n(m.reliance.score), "Reliance score, all apps"], [n(m.score), "Asked for what you want to keep doing"], [n(m.reliance.parts.straightToAI), "Straight to AI, without working on it first"], [m.total, "Requests"], [n(m.behaviour.switches), "Times you left the app between requests"], [n(m.behaviour.clicks), "Clicks between requests"], [n(m.ownAttempt, "%"), "of those included your own attempt"], [m.copies.without_follow_up, "Copies without a follow-up"], [m.streak, "Days in a row handing over what you want to keep"]];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Sovereign report</title><style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#0a0a0a;font:15px/1.5 "Inter","Helvetica Neue",Helvetica,Arial,system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:960px;margin:0 auto;padding:24px 20px 64px}h1{font-size:clamp(30px,7vw,64px);letter-spacing:-.045em;line-height:.95;margin:8px 0 12px}
h2{font-size:20px;margin:36px 0 12px;padding-top:10px;border-top:1px solid}.muted{color:#5d5d5d;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px 24px;margin-top:24px}.grid b{display:block;font-size:36px;letter-spacing:-.03em;line-height:1.2}.grid div{border-top:1px solid;padding-top:8px}
svg{width:100%;height:auto;display:block}svg text{font:12px Helvetica,Arial,sans-serif;fill:#0a0a0a}svg .muted{fill:#5d5d5d}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:#5d5d5d;margin-top:8px}.legend i{display:inline-block;width:10px;height:10px;margin-right:6px}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px 12px 8px 0;border-bottom:1px solid #d0d0d0}th{font-size:13px;font-weight:500;color:#5d5d5d}td:not(:first-child),th:not(:first-child){text-align:right}
</style></head><body><main><h1>All your AI apps</h1>
<p class="muted">Last ${days} days, up to ${esc(new Date(now).toLocaleString())}. Made on this computer from labels only; ${cfg.settings.promptText ? "no message text is included" : "your messages are never stored"}.</p>
<div class="grid">${stats.map(([v, l]) => `<div><b>${esc(v)}</b><span class="muted">${esc(l)}</span></div>`).join("")}</div>
<p class="muted">Reliance score: asking for what you want to keep doing yourself (60%), straight to AI (25%) and copies without a follow-up (15%). The weights are a judgement, not research; use it to compare yourself over time. What you want to keep: ${esc(cfg.settings.goals.map((g) => CATEGORY_NAMES[g]).join(", ") || "nothing chosen")}. Lower means you're doing more yourself.${m.notCounted ? ` ${m.notCounted} more requests were on tasks you're happy to hand to AI, so they aren't counted.` : ""}${m.unlabelled ? ` ${m.unlabelled} requests have no label, so they count in the total but not in the score.` : ""}</p>
<h2>Requests per day</h2>${m.total ? dailyChart(m.daily) : `<p class="muted">Nothing recorded.</p>`}
<h2>By app</h2><div class="scroll">${table(["App", "Requests", "Share you want to keep", "Minutes", "Copies"], [...apps].sort((a, b) => (m.byApp[b]?.requests || 0) - (m.byApp[a]?.requests || 0)).map((a) => [a, m.byApp[a]?.requests ?? 0, n(m.byApp[a]?.handoff_score), n(m.minutes[a]), m.copies.by_app[a] ?? 0]))}</div>
<h2>What you asked for</h2><div class="scroll">${table(["Kind of request", "Requests", "Share"], CATEGORIES.map((c) => [`${CATEGORY_NUMBERS[c]}. ${CATEGORY_NAMES[c]}`, m.counts[c], `${m.mix[CATEGORY_NAMES[c]] ?? 0}%`]).sort((a, b) => b[1] - a[1]))}</div>
<h2>What it was about</h2><div class="scroll">${table(["Task", "Requests"], byCount(m.byTask))}</div>
<p class="muted">Browser requests have no task label, so they show as “Other”. Nudges shown: ${m.nudgesShown}; taken up: ${m.nudgesAccepted}.</p>
</main></body></html>`;
};
