import { CATEGORIES, GOALS, LANG_NAMES, LANGS, periods, SITE } from "./lib/common.js";
import { Store } from "./lib/db.js";
import { pilotSummary, weeklyStats } from "./lib/metrics.js";
import { download, el, percent, pickLang, render, svg, text } from "./lib/ui.js";
const db = new Store(), root = document.getElementById("app");
let connectFailed = false;

function mixChart(t, mix, baseline) {
  const bars = CATEGORIES.flatMap((c, i) => {
    const y = 8 + i * 38;
    return [
      svg("text", { x: 0, y: y + 12 }, t(`cat_${c}`)),
      svg("rect", { x: 190, y, width: Math.max(1, mix[c] * 390), height: 14, rx: 1, fill: "var(--accent)" }),
      svg("text", { x: 196 + mix[c] * 390, y: y + 12 }, percent(mix[c])),
      ...(baseline ? [
        svg("rect", { x: 190, y: y + 17, width: Math.max(1, baseline[c] * 390), height: 8, rx: 1, fill: "var(--accent2)" }),
        svg("text", { x: 196 + baseline[c] * 390, y: y + 25, class: "muted" }, percent(baseline[c])),
      ] : []),
    ];
  });
  const label = `${t("dash_mix")}: ${CATEGORIES.map((c) => `${t(`cat_${c}`)} ${percent(mix[c])}`).join(", ")}`;
  return svg("svg", { viewBox: `0 0 640 ${CATEGORIES.length * 38 + 10}`, role: "img", "aria-label": label, width: "100%" }, bars);
}

async function toggleBridge(connected) {
  if (connected) {
    await chrome.runtime.sendMessage({ type: "bridgeDisconnect" });
    await chrome.permissions.remove({ permissions: ["nativeMessaging"] }).catch(() => {});
  } else {
    // Chrome asks the user; it must be the first thing the click does.
    if (!(await chrome.permissions.request({ permissions: ["nativeMessaging"] }))) return;
    connectFailed = !(await chrome.runtime.sendMessage({ type: "bridgeConnect" }))?.ok;
  }
  draw();
}

async function draw() {
  const s = await db.settings(), link = await db.bridge(), lang = pickLang(s.uiLang), t = (k, ...a) => text(lang, k, ...a), now = Date.now();
  document.documentElement.lang = lang;
  document.title = `Sovereign · ${t("dash_title")}`;
  const queries = await db.since("queries"), copies = await db.since("copies"), p = periods(s, now);
  const within = (rows, [from, to]) => rows.filter((r) => r.ts >= from && r.ts < to);
  const thisWeek = [p.current[0], Infinity];
  const week = weeklyStats(within(queries, thisWeek), within(copies, thisWeek), s, now);
  const first = within(queries, p.baseline);
  const base = first.length && !p.inBaseline ? weeklyStats(first, within(copies, p.baseline), s, now) : null;

  const save = async (change) => { await db.saveSettings(change); if (change.keepText === false) await db.purgeText(true); draw(); };
  const toggle = (key, label) => el("label", { class: "row" },
    el("input", { type: "checkbox", "data-key": key, checked: !!s[key], onchange: (e) => save({ [key]: e.target.checked }) }), t(label));
  const stat = (n, label, title = "") => el("div", { class: "card stat", title }, el("div", { class: "n" }, n), el("div", { class: "l" }, t(label)));
  const rate = (id, agree) => async () => { await db.update("queries", id, { agree }); draw(); };
  const toReview = s.keepText ? within(queries, thisWeek).filter((q) => q.text && q.agree === undefined).slice(-10).reverse() : [];

  render(root,
    el("div", { class: "topbar" }, el("h1", {}, t("dash_title")),
      el("select", { "aria-label": t("onb_language"), "data-key": "lang", onchange: (e) => save({ uiLang: e.target.value }) },
        ["auto", ...LANGS].map((l) => el("option", { value: l, selected: s.uiLang === l }, LANG_NAMES[l] ?? "Auto")))),
    el("p", { class: "muted" }, t(link.connected ? "dash_privacy_bridge" : "dash_privacy")),
    p.inBaseline && el("div", { class: "card banner" }, t("popup_baseline", new Date(p.baseline[1]).toLocaleDateString(lang))),
    week.total === 0 && el("div", { class: "card" }, t("dash_empty")),

    el("div", { class: "card" },
      el("div", { class: "muted" }, t("dash_index")),
      el("div", { class: "big" }, String(week.relianceIndex), base && el("span", { class: "muted compare" }, `${t("dash_baseline")}: ${base.relianceIndex}`)),
      el("p", { class: "muted" }, t("dash_index_help")),
      el("p", { class: "muted" }, week.relianceParts.map((x) => `${t(`cat_${x.category}`)} ${percent(x.share)}${x.weight < 1 ? " (×¼)" : ""}`).join(" · "))),
    el("h2", {}, t("dash_mix")),
    el("div", { class: "card" }, mixChart(t, week.mix, base?.mix),
      el("div", { class: "legend" },
        el("span", {}, el("span", { class: "sw", style: "background:var(--accent)" }), t("dash_this_week"), ` (${week.total})`),
        base && el("span", {}, el("span", { class: "sw", style: "background:var(--accent2)" }), t("dash_baseline"), ` (${base.total})`))),
    el("div", { class: "grid" },
      stat(percent(week.firstResortRate), "dash_first_resort", t("dash_first_resort_help")),
      stat(percent(week.draftShare), "dash_drafts"),
      stat(String(week.unverifiedCopies), "dash_unverified"),
      stat(String(week.highRiskStreakDays), "dash_streak")),

    el("h2", {}, t("dash_goals")),
    el("p", {}, el("a", { href: `${SITE}/setup`, target: "_blank", rel: "noopener" }, t("btn_survey"))),
    el("div", { class: "card" }, el("p", { class: "muted" }, t("dash_goals_help")),
      GOALS.map((g) => el("label", { class: "row" },
        el("input", { type: "checkbox", "data-key": `goal-${g}`, checked: s.goals.includes(g), onchange: (e) => save({ goals: GOALS.filter((x) => (x === g ? e.target.checked : s.goals.includes(x))) }) }),
        el("span", {}, el("strong", {}, t(`cat_${g}`)), el("br"), el("span", { class: "muted" }, t(`catdesc_${g}`)))))),

    el("h2", {}, t("dash_settings")),
    el("div", { class: "card" },
      toggle("nudgesEnabled", "set_nudges"),
      el("label", { class: "row" }, t("set_max"), " ",
        el("select", { "data-key": "max", onchange: (e) => save({ maxNudgesPerDay: Number(e.target.value) }) },
          [1, 2, 3].map((n) => el("option", { value: String(n), selected: s.maxNudgesPerDay === n }, String(n))))),
      toggle("keepText", "set_keep_text"), toggle("trackCopies", "set_copies"), toggle("trackActivity", "set_activity"), toggle("emotionalFeatures", "set_emotional")),

    s.keepText && [el("h2", {}, t("dash_check")), el("div", { class: "card" }, el("p", { class: "muted" }, t("dash_check_help")),
      toReview.map((q) => el("div", { class: "review" }, el("q", {}, q.text), el("span", { class: "muted" }, t(`cat_${q.category}`), " "),
        el("button", { onclick: rate(q.id, true) }, t("btn_agree")), " ", el("button", { onclick: rate(q.id, false) }, t("btn_disagree")))))],

    el("h2", {}, t("dash_bridge")),
    el("div", { class: "card", role: "status" },
      el("p", { class: "muted" }, t("dash_bridge_help")),
      link.connected && el("p", {}, link.error ? t("bridge_error", link.error) : t("bridge_on")),
      !link.connected && connectFailed && [el("p", {}, t("bridge_missing")), el("code", {}, `sovereign install browser --extension-id ${chrome.runtime.id}`)],
      el("button", { "data-key": "bridge", onclick: () => toggleBridge(link.connected) }, t(link.connected ? "btn_disconnect" : "btn_connect")),
      link.connected && [" ", el("a", { href: `${SITE}/report`, target: "_blank", rel: "noopener" }, t("btn_report"))]),

    el("h2", {}, t("dash_data")),
    el("div", { class: "card buttons" },
      el("button", { onclick: async () => download("sovereign-export.json", await db.exportAll()) }, t("btn_export")),
      el("button", { onclick: async () => download("sovereign-pilot-summary.json", pilotSummary(queries, copies, await db.since("nudges"), s)) }, t("btn_export_pilot")),
      el("button", { class: "danger", onclick: async () => {
        if (!confirm([t("confirm_delete"), link.connected && t("confirm_delete_bridge")].filter(Boolean).join("\n\n"))) return;
        await db.deleteAll();
        await db.saveSettings({ installedAt: Date.now(), onboarded: true, uiLang: s.uiLang });
        draw();
      } }, t("btn_delete"))),

    el("h2", {}, t("dash_support")),
    el("div", { class: "card" }, t("dash_support_text")),
    el("p", { class: "muted" }, t("sites")),
  );
}
draw();
document.addEventListener("visibilitychange", () => { if (!document.hidden) draw(); });
