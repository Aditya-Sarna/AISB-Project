// The pilot's one page: the study code, the instruction to paste, what has been recorded, and the data. Nothing to choose, no
// score, no suggestions. Labels aren't shown, because seeing them could change what people do next;
// their file holds only numbers, without saying what they stand for (owner's decision, 24 Dec 2026).
import { CATEGORY_NUMBERS, TAG_INSTRUCTION } from "./activities.js";
import { AI_SITES, pilotConfig } from "./common.js";
import { dataPdf } from "./pdf.js";
import { studyCard } from "./study.js";
import { el, pickLang, render, save, text } from "./ui.js";

// The opening screen: the website's animation, played once over the whole window, with the name in the centre. Then it goes
// away and only the page is left (owner's decision, 24 Dec 2026). A click, a key or scrolling ends it early. It stays outside
// #app, which is redrawn after every change, and it doesn't start again until the page is opened again.
let opened = false;
function opening(root) {
  if (opened) return;
  opened = true;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const film = !still && el("video", { src: "media/opening.mp4", preload: "auto", disablepictureinpicture: "" });
  const box = el("section", { id: "opening", class: "opening" },
    el("div", { class: "reel", "aria-hidden": "true" }, el("img", { src: "media/opening-first.webp", alt: "" }), film || null, el("img", { class: "last", src: "media/opening-last.webp", alt: "" })),
    el("div", { class: "mega", role: "img", "aria-label": "Sovereign" }, [..."SOVEREIGN"].map((c, i) => el("span", { style: `animation-delay:${200 + i * 60}ms` }, c))));
  const EARLY = ["wheel", "touchstart", "click", "keydown"], page = document.documentElement;
  let leaving = false;
  const leave = () => {
    if (leaving) return;
    leaving = true;
    for (const e of EARLY) removeEventListener(e, leave);
    box.classList.add("leaving");
    page.classList.remove("filmed");
    root.inert = false;
    setTimeout(() => { film && film.pause(); box.remove(); }, still ? 0 : 700); // as long as the fade in ui.css
  };
  // The film stays on its own last frame; the last picture is only for when there is no film.
  const done = (e) => { if (!box.classList.contains("done")) { box.classList.add("go", "done"); if (e?.type !== "ended") box.classList.add("no-film"); setTimeout(leave, 800); } };
  root.before(box);
  root.inert = true; // nothing behind the film can be reached by keyboard
  page.classList.add("filmed");
  for (const e of EARLY) addEventListener(e, leave, { passive: true });
  if (!film) return done();
  film.muted = film.playsInline = true;
  film.addEventListener("playing", () => box.classList.add("go"), { once: true }); // the letters come in with the film, not while it loads
  film.addEventListener("ended", done);
  film.addEventListener("error", done);
  const play = () => { film.play().catch(done); setTimeout(() => { if (!film.currentTime) done(); }, 8000); }; // a film that never starts must not cover the page
  if (document.hidden) document.addEventListener("visibilitychange", play, { once: true }); else play(); // Chrome won't play it in a hidden tab
}

// Every message, oldest first: its label's number (empty when the AI gave none) and its words. As in the study server's
// tables, words that a spreadsheet would run as a formula get an apostrophe in front.
export function labelsCsv(queries) {
  const cell = (s) => { const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; };
  const lines = [...queries].sort((a, b) => a.ts - b.ts).map((q) => `${CATEGORY_NUMBERS[q.category] ?? ""},${cell(q.text ?? "")}`);
  return `\uFEFF${["number,prompt", ...lines].join("\r\n")}\r\n`; // the mark at the start makes Excel read every script correctly
}

export async function drawPilot(db, root, draw) {
  const s = await db.settings(), lang = pickLang(s.uiLang), t = (k, ...a) => text(lang, k, ...a);
  document.documentElement.lang = lang;
  document.title = t("pilot_title");
  opening(root);
  const pilot = await db.pilot(), study = await pilotConfig(), queries = await db.since("queries"), copies = await db.since("copies"), segments = await db.segments();
  const stat = (n, label) => el("div", { class: "card stat" }, el("div", { class: "n" }, String(n)), el("div", { class: "l" }, t(label)));
  render(root,
    el("div", { class: "brand" }, "Sovereign"),
    el("h1", {}, t("pilot_title")),
    el("div", { id: "hello" }, el("p", {}, t("pilot_hello")), el("p", {}, t("pilot_ethics")), study.contact ? el("p", {}, t("pilot_contact", study.contact)) : null),
    study.server || pilot.token ? studyCard(t, pilot, draw) : null,

    el("h2", { id: "ai" }, t("pilot_step")),
    el("p", {}, t("pilot_once")),
    el("div", { class: "card score", id: "instruction" },
      el("textarea", { readonly: true, rows: "10", "data-key": "ai-instruction", "aria-label": t("btn_copy_instruction"), onfocus: (e) => e.target.select() }, TAG_INSTRUCTION),
      el("p", {}, el("button", { class: "primary", "data-key": "ai-copy", onclick: async (e) => { const b = e.currentTarget; await navigator.clipboard.writeText(TAG_INSTRUCTION); b.textContent = t("btn_copied"); } }, t("btn_copy_instruction")))),
    el("div", { class: "grid", id: "ai-setup" }, Object.entries(AI_SITES).map(([site, a]) => {
      const mine = queries.filter((q) => q.site === site), last = mine.at(-1), chat = s.pastedInChat[site], problem = s.aiProblem?.site === site && s.aiProblem.reason;
      const works = !chat && !problem && mine.slice(-2).some((q) => q.labelledBy); // the newest may still be waiting for its reply
      return el("div", { class: "card", id: `setup-${site}` },
        el("h3", {}, a.name),
        last || chat || problem ? el("p", { class: "state" }, el("strong", {}, chat ? t("pilot_in_chat") : works ? t("pilot_works") : problem ? t(`ai_${problem}`, a.name) : t("pilot_no_label"))) : null,
        el("ol", { class: "muted" }, el("li", {}, t("guide_open", a.where)), el("li", {}, t("guide_paste")), el("li", {}, t("guide_save"))),
        el("p", {}, el("button", { class: works ? "" : "primary", "data-key": `setup-${site}`, onclick: async () => {
          await navigator.clipboard.writeText(TAG_INSTRUCTION);
          const { [site]: _, ...others } = s.pastedInChat;
          await db.saveSettings({ guide: { site, ts: Date.now() }, pastedInChat: others, ...(problem ? { aiProblem: null } : {}) });
          await chrome.tabs.create({ url: a.open });
          draw();
        } }, t("pilot_open_settings"))));
    })),

    el("h2", {}, t("pilot_so_far")),
    el("div", { class: "grid", id: "recorded" }, stat(queries.length, "pilot_messages"), stat(copies.length, "pilot_copies"), stat(segments.length, "pilot_segments")),

    el("h2", {}, t("dash_data")),
    el("div", { class: "card buttons" },
      el("button", { class: "primary", "data-key": "export", onclick: async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        b.textContent = t("pdf_busy");
        try { save("sovereign-pilot.pdf", await dataPdf(db, t, lang)); } finally { b.disabled = false; b.textContent = t("pdf_button"); }
      } }, t("pdf_button")),
      el("button", { "data-key": "labels", onclick: async () => save("sovereign-labels.csv", new Blob([labelsCsv(await db.since("queries"))], { type: "text/csv" })) }, t("labels_button")),
      el("button", { class: "danger", "data-key": "delete", onclick: async () => {
        if (!confirm(t("confirm_delete"))) return;
        await db.deleteAll();
        if (pilot.token) { await db.savePilot({ ...pilot, sent: {}, joinedAt: Date.now() }); await db.saveBridge({ installId: crypto.randomUUID().replaceAll("-", "").slice(0, 16) }); }
        await db.saveSettings({ installedAt: Date.now(), onboarded: true });
        draw();
      } }, t("btn_delete"))),
  );
}
