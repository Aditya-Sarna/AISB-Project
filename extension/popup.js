import { DAY, periods, startOfDay } from "./lib/common.js";
import { Store } from "./lib/db.js";
import { weeklyStats } from "./lib/metrics.js";
import { el, pickLang, render, text } from "./lib/ui.js";
const db = new Store(), root = document.getElementById("app");

async function draw() {
  const s = await db.settings(), lang = pickLang(s.uiLang), t = (k, ...a) => text(lang, k, ...a), now = Date.now();
  document.documentElement.lang = lang;
  const today = (await db.since("queries", startOfDay(now))).length;
  const week = weeklyStats(await db.since("queries", now - 7 * DAY), [], s, now), p = periods(s, now);
  render(root,
    el("div", { class: "brandline" }, el("strong", {}, "Sovereign"), s.paused && el("span", { class: "badge" }, t("popup_paused"))),
    el("div", { class: "stat" }, el("div", { class: "n" }, String(today)), el("div", { class: "l" }, `${t("popup_today")}: ${t("popup_queries")}`)),
    el("div", { class: "stat", style: "margin-top:8px" }, el("div", { class: "n" }, String(week.relianceIndex), el("span", { class: "of" }, "/100")), el("div", { class: "l" }, t("popup_index"))),
    p.inBaseline && el("p", { class: "muted" }, t("popup_baseline", new Date(p.baseline[1]).toLocaleDateString(lang))),
    el("div", { class: "actions" },
      el("button", { class: "primary", onclick: () => chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") }) }, t("popup_open")),
      el("button", { "data-key": "pause", onclick: async () => { await db.saveSettings({ paused: !s.paused }); draw(); } }, t(s.paused ? "popup_resume" : "popup_pause"))),
  );
}
draw();
