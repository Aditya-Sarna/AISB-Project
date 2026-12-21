// Runs on the AI sites. Notices when a message is sent and when an answer is copied, and shows nudges.
// Message text goes only to this extension's own service worker, on this device. Copied text is never read.
"use strict";
(() => {
  const PROMPT = ["textarea", '[contenteditable="true"]', '[role="textbox"]'];
  const SEND = ['button[type="submit"]', 'button[aria-label*="send" i]', 'button[data-testid*="send" i]'];
  // The "copy answer" buttons don't fire a copy event, so their clicks are counted too.
  const COPY_BUTTON = 'button[data-testid*="copy" i], button[aria-label*="copy" i], [role="button"][aria-label*="copy" i]';
  const USER_MESSAGE = '[data-message-author-role="user"], [data-turn="user"], [data-testid="user-message"], user-query, [data-content="user-message"]';
  const SITES = [
    { id: "chatgpt", hosts: ["chatgpt.com", "chat.openai.com"], prompt: ["#prompt-textarea", ...PROMPT], send: ['button[data-testid="send-button"]', ...SEND], answer: ['[data-message-author-role="assistant"]'] },
    { id: "claude", hosts: ["claude.ai"], prompt: ['div.ProseMirror[contenteditable="true"]', ...PROMPT], send: ['button[aria-label*="send message" i]', ...SEND], answer: [".font-claude-message", "[data-is-streaming]"] },
    { id: "gemini", hosts: ["gemini.google.com"], prompt: ['rich-textarea [contenteditable="true"]', ".ql-editor", ...PROMPT], send: ["button.send-button", ...SEND], answer: ["model-response", "message-content"] },
    { id: "copilot", hosts: ["copilot.microsoft.com"], prompt: ["textarea#userInput", ...PROMPT], send: ['button[aria-label*="submit" i]', ...SEND], answer: ['[data-content="ai-message"]'] },
    { id: "lechat", hosts: ["chat.mistral.ai"], prompt: PROMPT, send: SEND, answer: ['[data-message-author-role="assistant"]', ".prose"] },
    { id: "deepseek", hosts: ["chat.deepseek.com"], prompt: ["textarea#chat-input", ...PROMPT], send: ['div[role="button"][aria-disabled="false"]', ...SEND], answer: [".ds-markdown"] },
  ];

  const site = SITES.find((s) => s.hosts.some((h) => location.hostname === h || location.hostname.endsWith("." + h)));
  if (!site) return;

  // After the extension is updated or removed, this old copy keeps running in open tabs but can't reach it.
  async function send(message) {
    if (!chrome.runtime?.id) { stop(); return null; }
    try { return await chrome.runtime.sendMessage(message); } catch { return null; }
  }

  // ---------- what happens between messages ----------
  // Counts and seconds only: clicks on this page, times it was left (another tab or app), seconds away, seconds spent
  // typing, pastes into the message box. Never which keys, what was clicked, or where you went.
  let did, since = Date.now(), leftAt = 0, lastKey = 0;
  const reset = () => { did = { clicks: 0, switches: 0, away: 0, typing: 0, pastes: 0 }; };
  reset();
  const onAway = (e) => { if (!leftAt && !(e?.target instanceof Element)) { leftAt = Date.now(); did.switches++; } };
  const onBack = (e) => { if (leftAt && !(e?.target instanceof Element) && !(e && document.hidden)) { did.away += (Date.now() - leftAt) / 1000; leftAt = 0; } };
  const onVisibility = () => (document.hidden ? onAway() : onBack());
  const onAnyClick = (e) => { if (e.isTrusted) did.clicks++; };
  const onPaste = (e) => { if (e.target instanceof Element && e.target.closest(promptSel)) did.pastes++; };
  function onTyping(e) {
    if (!e.isTrusted || !(e.target instanceof Element) || !e.target.closest(promptSel)) return;
    const now = Date.now();
    did.typing += Math.min(3000, now - lastKey) / 1000; // a longer pause isn't typing
    lastKey = now;
  }
  function takeSignals(now) {
    onBack();
    const out = { ...did, gap: (now - since) / 1000 };
    reset();
    since = now;
    return out;
  }

  // ---------- sent messages ----------
  const promptSel = site.prompt.join(","), sendSel = site.send.join(","), answerSel = site.answer.join(",");
  const read = (n) => (!n ? "" : n instanceof HTMLTextAreaElement || n instanceof HTMLInputElement ? n.value : n.innerText ?? n.textContent ?? "");
  function promptBox(target) {
    if (target instanceof Element) {
      const box = target.closest(promptSel);
      if (box) return box;
      if (target.isContentEditable) return target;
    }
    return [...document.querySelectorAll(promptSel)].find((n) => read(n).trim()) ?? null;
  }
  let last = { text: "", ts: 0 }, chatStart = Date.now(), sentInChat = 0, url = location.href;
  async function onSent(raw) {
    const text = raw.trim(), ts = Date.now();
    if (!text || (text === last.text && ts - last.ts < 1500)) return; // Enter and the button can both fire
    last = { text, ts };
    const firstResort = sentInChat++ === 0 && ts - chatStart < 60000;
    const reply = await send({ type: "prompt", site: site.id, text, ts, firstResort, signals: takeSignals(ts) });
    if (reply?.nudge) showNudge(reply.nudge);
  }
  function onKeydown(e) {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.isComposing) return;
    const box = promptBox(e.target);
    if (box?.contains(e.target)) onSent(read(box));
  }

  // ---------- copied answers ----------
  let lastCopy = 0;
  function onCopied() {
    const ts = Date.now();
    if (ts - lastCopy < 500) return; // a button may also fire a copy event
    lastCopy = ts;
    send({ type: "copy", site: site.id, ts });
  }
  function onCopyEvent() {
    const n = document.getSelection()?.anchorNode;
    if ((n instanceof Element ? n : n?.parentElement)?.closest(answerSel)) onCopied();
  }
  function onClick(e) {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest(sendSel) && !e.target.closest(promptSel)) onSent(read(promptBox(null)));
    else if (e.target.closest(COPY_BUTTON) && !e.target.closest(USER_MESSAGE)) onCopied();
  }

  // A new chat (or a switch to another one) changes the address without loading a page.
  const watcher = setInterval(() => {
    if (location.href === url) return;
    url = location.href;
    if (Date.now() - last.ts > 5000) { chatStart = Date.now(); sentInChat = 0; } // not just the address a new chat gets
  }, 1000);

  document.addEventListener("keydown", onKeydown, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("copy", onCopyEvent, true);
  const activity = [[document, "click", onAnyClick], [document, "paste", onPaste], [document, "keydown", onTyping], [document, "visibilitychange", onVisibility], [window, "blur", onAway], [window, "focus", onBack]];
  for (const [target, name, fn] of activity) target.addEventListener(name, fn, true);
  function stop() {
    for (const [target, name, fn] of activity) target.removeEventListener(name, fn, true);
    clearInterval(watcher);
    document.removeEventListener("keydown", onKeydown, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("copy", onCopyEvent, true);
  }

  // ---------- nudges ----------
  const CSS = `
:host { all: initial; }
.card { position: fixed; right: 20px; bottom: 96px; z-index: 2147483647; box-sizing: border-box; width: 340px; max-width: calc(100vw - 40px);
  font: 14px/1.45 "Helvetica Neue", Helvetica, Arial, system-ui, sans-serif; color: #0a0a0a; background: #fff;
  border: 1px solid #e0e0e0; border-radius: 16px; padding: 14px 16px; box-shadow: 0 6px 24px rgba(0,0,0,.12); }
.title { font-weight: 600; font-size: 12px; color: #5d5d5d; margin-bottom: 4px; }
.msg { margin: 0 0 8px; }
.why { font-size: 12px; color: #5d5d5d; margin: 0 0 8px; }
.row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
button { font: inherit; font-size: 13px; border-radius: 999px; border: 0; background: #f1f1f1; color: inherit; padding: 5px 12px; cursor: pointer; }
button:hover { background: #e4e4e4; }
button.primary { background: #0a0a0a; color: #fff; }
button.link { background: none; padding: 0; text-decoration: underline; font-size: 12px; color: #5d5d5d; }
button:focus-visible { outline: 2px solid #0a0a0a; outline-offset: 2px; }`;
  function showNudge(n) {
    const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    const host = document.createElement("div");
    host.setAttribute("data-sovereign", "toast");
    const root = host.attachShadow({ mode: "closed" });
    const card = make("div", "card", "");
    card.setAttribute("role", "status");
    card.lang = n.lang;
    let closed = false;
    function close(response) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      host.remove();
      document.removeEventListener("keydown", onEscape, true);
      send({ type: "nudgeResponse", nudgeId: n.id, response, category: n.category });
    }
    const onEscape = (e) => { if (e.key === "Escape") close("dismissed"); };
    const button = (label, cls, onClick) => { const b = make("button", cls, label); b.type = "button"; b.addEventListener("click", onClick); return b; };
    const why = make("p", "why", n.why);
    why.hidden = true;
    const row = make("div", "row", "");
    row.append(
      button(n.labels.btn_try, "primary", () => close("accepted")),
      button(n.labels.btn_not_now, "", () => close("dismissed")),
      ...(n.category ? [button(n.labels.btn_not_this, "", () => close("snoozed_category"))] : []),
      button(n.labels.btn_off, "", () => close("disabled")),
    );
    const whyButton = button(n.labels.toast_why, "link", () => { why.hidden = !why.hidden; whyButton.setAttribute("aria-expanded", String(!why.hidden)); });
    whyButton.setAttribute("aria-expanded", "false");
    card.append(make("div", "title", n.labels.toast_title), make("p", "msg", n.message), row, whyButton, why);
    root.append(make("style", "", CSS), card);
    document.documentElement.append(host);
    document.addEventListener("keydown", onEscape, true);
    const timer = setTimeout(() => close("dismissed"), 45000);
  }
})();
