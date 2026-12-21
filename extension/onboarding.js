import { LANG_NAMES, LANGS, SITE } from "./lib/common.js";
import { Store } from "./lib/db.js";
import { el, pickLang, render, text } from "./lib/ui.js";
const db = new Store(), root = document.getElementById("app");

// Setup itself is one survey on the website, shared by every app. This page only says what Sovereign does.
async function draw() {
  const s = await db.settings(), lang = pickLang(s.uiLang), t = (k) => text(lang, k);
  document.documentElement.lang = lang;
  const start = async () => {
    await db.saveSettings({ onboarded: true, uiLang: lang, installedAt: s.installedAt || Date.now() });
    location.href = "dashboard.html";
  };
  render(root,
    el("h1", {}, t("onb_title")),
    el("label", { class: "row" }, t("onb_language"), " ",
      el("select", { "data-key": "lang", onchange: async (e) => { await db.saveSettings({ uiLang: e.target.value }); draw(); } },
        LANGS.map((l) => el("option", { value: l, selected: lang === l }, LANG_NAMES[l])))),
    el("p", {}, t("onb_intro")),
    el("div", { class: "card" }, t("onb_privacy")),
    el("div", { class: "card banner" }, t(s.setupCode ? "onb_setup_done" : "onb_setup")),
    el("p", {}, t("onb_baseline")),
    el("p", { class: "muted" }, t("sites")),
    el("div", { class: "buttons" },
      !s.setupCode && el("a", { class: "button primary", id: "survey", href: `${SITE}/setup`, target: "_blank", rel: "noopener" }, t("btn_survey")),
      el("button", { class: s.setupCode ? "primary" : "", id: "start", onclick: start }, t("onb_start"))),
  );
}
draw();
document.addEventListener("visibilitychange", () => { if (!document.hidden) draw(); });
