import { CATEGORIES, GOALS, TAG_INSTRUCTION } from "./lib/activities.js";
import { drawPilot } from "./lib/pilot-page.js";
import { studyCard } from "./lib/study.js";
import { AI_SITES, LANG_NAMES, LANGS, periods, pilotConfig, SITE } from "./lib/common.js";
import { Store } from "./lib/db.js";
import { aiLabelStats, pilotSummary, weeklyStats } from "./lib/metrics.js";
import { deriveRows, mergeLexicons, parseLexicon, toCsv } from "./lib/measures.js";
import { download, el, percent, pickLang, render, svg, text } from "./lib/ui.js";
const db = new Store(), root = document.getElementById("app");
let connectFailed = false, lexiconProblem = false;

// Only the categories that occur, the most frequent first.
function mixChart(t, mix, baseline) {
  const rows = CATEGORIES.filter((c) => mix[c] || baseline?.[c]).sort((a, b) => mix[b] - mix[a] || (baseline?.[b] ?? 0) - (baseline?.[a] ?? 0));
  const most = Math.max(...rows.flatMap((c) => [mix[c], baseline?.[c] ?? 0])), long = (x) => Math.max(1, (x / most) * 560);
  const bars = rows.flatMap((c, i) => {
    const y = 14 + i * 54;
    return [
      svg("text", { x: 0, y }, t(`cat_${c}`)),
      svg("rect", { x: 0, y: y + 6, width: long(mix[c]), height: 14, fill: "var(--accent)" }),
      svg("text", { x: long(mix[c]) + 6, y: y + 18 }, percent(mix[c])),
      ...(baseline ? [
        svg("rect", { x: 0, y: y + 23, width: long(baseline[c]), height: 8, fill: "var(--accent2)" }),
        svg("text", { x: long(baseline[c]) + 6, y: y + 31, class: "muted" }, percent(baseline[c])),
      ] : []),
    ];
  });
  const label = `${t("dash_mix")}: ${rows.map((c) => `${t(`cat_${c}`)} ${percent(mix[c])}`).join(", ")}`;
  return svg("svg", { viewBox: `0 0 640 ${rows.length * 54 + 10}`, role: "img", "aria-label": label, width: "100%" }, bars);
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
  if ((await pilotConfig()).recordAll) return drawPilot(db, root, draw);
  const s = await db.settings(), link = await db.bridge(), lang = pickLang(s.uiLang), t = (k, ...a) => text(lang, k, ...a), now = Date.now();
  document.documentElement.lang = lang;
  document.title = `Sovereign · ${t("dash_title")}`;
  const queries = await db.since("queries"), copies = await db.since("copies"), p = periods(s, now);
  const within = (rows, [from, to]) => rows.filter((r) => r.ts >= from && r.ts < to);
  const thisWeek = [p.current[0], Infinity];
  const week = weeklyStats(within(queries, thisWeek), within(copies, thisWeek), s, now);
  const first = within(queries, p.baseline);
  const start = first.length && !p.inBaseline ? weeklyStats(first, within(copies, p.baseline), s, now) : null, base = start?.labelled ? start : null;

  const save = async (change) => { await db.saveSettings(change); if (change.keepText === false) await db.purgeText(true); draw(); };
  const toggle = (key, label) => el("label", { class: "row" },
    el("input", { type: "checkbox", "data-key": key, checked: !!s[key], onchange: (e) => save({ [key]: e.target.checked }) }), t(label));
  const stat = (n, label, title = "") => el("div", { class: "card stat", title }, el("div", { class: "n" }, n), el("div", { class: "l" }, t(label)));
  const rate = (id, agree) => async () => { await db.update("queries", id, { agree }); draw(); };
  const ai = aiLabelStats(within(queries, thisWeek));
  const pilot = await db.pilot(), study = await pilotConfig();
  const segments = s.researchMetrics ? await db.segments() : [], languages = Object.keys(await db.lexicons());
  const toReview = s.keepText ? within(queries, thisWeek).filter((q) => q.text && CATEGORIES.includes(q.category) && q.agree === undefined).slice(-10).reverse() : [];

  render(root,
    el("div", { class: "topbar" }, el("div", { class: "brand" }, "Sovereign"),
      el("select", { "aria-label": t("onb_language"), "data-key": "lang", onchange: (e) => save({ uiLang: e.target.value }) },
        ["auto", ...LANGS].map((l) => el("option", { value: l, selected: s.uiLang === l }, LANG_NAMES[l] ?? "Auto")))),
    el("h1", {}, t("dash_title")),
    el("p", { class: "muted" }, t(pilot.token ? "study_privacy" : link.connected ? "dash_privacy_bridge" : "dash_privacy")),
    p.inBaseline && el("div", { class: "card banner" }, t("popup_baseline", new Date(p.baseline[1]).toLocaleDateString(lang))),
    week.total === 0 && el("div", { class: "card" }, t("dash_empty")),
    week.labelled < week.total && el("div", { class: "card banner", id: "unlabelled" }, t("dash_unlabelled", String(week.total - week.labelled), String(week.total)), " ", el("a", { href: "#ai" }, t("ai_jump"))),

    el("div", { class: "card score" },
      el("div", { class: "muted" }, t("dash_index")),
      el("div", { class: "big" }, String(week.relianceIndex ?? "–"), base && el("span", { class: "muted compare" }, `${t("dash_baseline")}: ${base.relianceIndex}`)),
      el("p", { class: "muted" }, t("dash_index_help"))),
    el("h2", {}, t("dash_mix")),
    week.labelled > 0 && el("div", { class: "card chart" }, mixChart(t, week.mix, base?.mix),
      el("div", { class: "legend" },
        el("span", {}, el("span", { class: "sw", style: "background:var(--accent)" }), t("dash_this_week"), ` (${week.labelled})`),
        base && el("span", {}, el("span", { class: "sw", style: "background:var(--accent2)" }), t("dash_baseline"), ` (${base.labelled})`))),
    el("div", { class: "grid" },
      stat(week.firstResortRate === null ? "–" : percent(week.firstResortRate), "dash_first_resort", t("dash_first_resort_help")),
      stat(percent(week.draftShare), "dash_drafts"),
      stat(String(week.unverifiedCopies), "dash_unverified"),
      stat(String(week.highRiskStreakDays), "dash_streak")),

    el("h2", {}, t("dash_goals")),
    el("p", {}, el("a", { href: `${SITE}/setup`, target: "_blank", rel: "noopener" }, t("btn_survey"))),
    el("div", { class: "card" }, el("p", { class: "muted" }, t("dash_goals_help")),
      GOALS.map((c) => el("label", { class: "row" },
        el("input", { type: "checkbox", "data-key": `goal-${c}`, checked: s.goals.includes(c), onchange: (e) => save({ goals: GOALS.filter((x) => (x === c ? e.target.checked : s.goals.includes(x))) }) }), t(`cat_${c}`)))),

    el("h2", {}, t("dash_settings")),
    el("div", { class: "card" },
      toggle("nudgesEnabled", "set_nudges"),
      el("label", { class: "row" }, t("set_max"), " ",
        el("select", { "data-key": "max", onchange: (e) => save({ maxNudgesPerDay: Number(e.target.value) }) },
          [1, 2, 3].map((n) => el("option", { value: String(n), selected: s.maxNudgesPerDay === n }, String(n))))),
      toggle("keepText", "set_keep_text"), toggle("trackCopies", "set_copies"), toggle("trackActivity", "set_activity")),

    el("h2", {}, t("dash_metrics")),
    el("div", { class: "card" }, el("p", { class: "muted" }, t("dash_metrics_help")), toggle("researchMetrics", "set_metrics"),
      s.researchMetrics && [
        el("p", { id: "metric-count" }, t("metrics_count", String(segments.length))),
        el("p", {}, el("button", { "data-key": "metrics-csv", onclick: async () => download("sovereign-metrics.csv", toCsv({ chrome: deriveRows(await db.segments()) }), "text/csv") }, t("btn_metrics"))),
        el("p", { class: "muted" }, t("metrics_words")),
        el("p", {}, el("input", { type: "file", accept: ".txt,.tsv,.json", "data-key": "lexicon", "aria-label": t("metrics_words"), onchange: async (e) => {
          try { await db.saveLexicons(mergeLexicons(await db.lexicons(), parseLexicon(await e.target.files[0].text()))); lexiconProblem = false; } catch { lexiconProblem = true; }
          draw();
        } })),
        el("p", { id: "lexicon-state" }, lexiconProblem ? t("metrics_words_bad") : t("metrics_words_now", languages.join(", ") || "–"))]),

    el("h2", { id: "ai" }, t("dash_ai")),
    el("div", { class: "card" }, el("p", { class: "muted" }, t("dash_ai_help")),
        el("p", {}, t("ai_paste")),
        el("ul", { id: "ai-where" }, Object.values(AI_SITES).map((a) => el("li", {}, el("strong", {}, a.name), ": ", a.where))),
        el("textarea", { readonly: true, rows: "9", "data-key": "ai-instruction", "aria-label": t("ai_paste"), onfocus: (e) => e.target.select() }, TAG_INSTRUCTION),
        el("p", {}, el("button", { "data-key": "ai-copy", onclick: async (e) => { const b = e.currentTarget; await navigator.clipboard.writeText(TAG_INSTRUCTION); b.textContent = t("btn_copied"); } }, t("btn_copy_instruction"))),
        el("div", { id: "ai-stats" }, ai.length ? [el("p", {}, t("ai_since")), el("ul", {}, ai.map((a) => el("li", {}, t("ai_stats", AI_SITES[a.site].name, String(a.labelled), String(a.messages)))))] : el("p", {}, t("ai_none"))),
        AI_SITES[s.aiProblem?.site] && el("p", { id: "ai-problem" }, el("strong", {}, t(`ai_${s.aiProblem.reason}`, AI_SITES[s.aiProblem.site].name))),
        el("p", { class: "muted" }, t("ai_off_note"))),

    s.keepText && [el("h2", {}, t("dash_check")), el("div", { class: "card" }, el("p", { class: "muted" }, t("dash_check_help")),
      toReview.map((q) => el("div", { class: "review" }, el("q", {}, q.text), el("span", { class: "muted" }, t(`cat_${q.category}`), " "),
        el("button", { onclick: rate(q.id, true) }, t("btn_agree")), " ", el("button", { onclick: rate(q.id, false) }, t("btn_disagree")))))],

    study.server || pilot.token ? [el("h2", { id: "study" }, t("dash_study")), studyCard(t, pilot, draw)] : null,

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
        if (pilot.token) { await db.savePilot({ ...pilot, sent: {}, joinedAt: Date.now() }); await db.saveBridge({ installId: crypto.randomUUID().replaceAll("-", "").slice(0, 16) }); }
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
