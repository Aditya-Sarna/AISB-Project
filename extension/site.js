// Runs only on Sovereign's own setup and report pages. Nothing happens until you click a button there: "Use in this
// browser" on /setup, or "Show my report" on /report. The report is then drawn inside that page; it isn't uploaded.
"use strict";
document.documentElement.dataset.sovereignExtension = chrome.runtime.getManifest().version;
document.dispatchEvent(new Event("sovereign-extension"));
document.addEventListener("click", async (e) => {
  const button = e.isTrusted && e.target instanceof Element && e.target.closest("[data-sovereign-ask]");
  if (!button) return;
  const ask = button.dataset.sovereignAsk;
  const message = ask === "report" ? { type: "siteReport", days: Number(button.dataset.days) } : ask === "setup" ? { type: "siteSetup", code: button.dataset.code } : null;
  if (!message) return;
  let reply;
  try { reply = await chrome.runtime.sendMessage(message); } catch { reply = null; }
  window.postMessage({ sovereign: ask, reply: reply ?? { ok: false, error: "reload" } }, location.origin);
}, true);
