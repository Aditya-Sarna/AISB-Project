// The card for joining the pilot study, on the weekly review and the welcome page.
import { el } from "./ui.js";
let problem = null;
export function studyCard(t, pilot, draw) {
  const say = async (m) => { const r = await chrome.runtime.sendMessage(m); problem = r?.ok ? null : r?.error || "error"; draw(); };
  const known = { unreachable: "study_offline", no_server: "study_none" };
  if (pilot.token) return el("div", { class: "card", role: "status", "data-key": "study" },
    el("p", {}, t("study_in", pilot.participant)),
    el("p", { class: "muted" }, pilot.error ? t(known[pilot.error] ?? "study_problem", pilot.error) : pilot.lastSync ? t("study_sent", new Date(pilot.lastSync).toLocaleString()) : t("study_waiting")),
    el("button", { "data-key": "study-leave", onclick: () => { if (confirm(t("study_leave_sure"))) say({ type: "pilotLeave" }); } }, t("study_leave")));
  return el("form", { class: "card", "data-key": "study", onsubmit: (e) => { e.preventDefault(); say({ type: "pilotJoin", code: new FormData(e.target).get("code") }); } },
    el("p", {}, t("study_help")),
    el("label", {}, t("study_code"), " ", el("input", { type: "text", name: "code", id: "study-code", "data-key": "study-code", required: true, autocomplete: "off", spellcheck: "false", placeholder: "SOV-XXXX-XXXX-XXXX" })), " ",
    el("button", { class: "primary", id: "study-join" }, t("study_join")),
    (problem || pilot.error) && el("p", { role: "alert" }, t(known[problem ?? pilot.error] ?? "study_problem", problem ?? pilot.error)));
}
