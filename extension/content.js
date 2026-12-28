// Runs on the AI sites. Notices when a message is sent and when an answer is copied, and shows nudges.
// Message text goes only to this extension's own service worker, on this device. Copied text is never read.
"use strict";
(() => {
  const PROMPT = ["textarea", '[contenteditable="true"]', '[role="textbox"]'];
  const SEND = ['button[type="submit"]', 'button[aria-label*="send" i]', 'button[data-testid*="send" i]'];
  // The "copy answer" buttons don't fire a copy event, so their clicks are counted too.
  const COPY_BUTTON = 'button[data-testid*="copy" i], button[aria-label*="copy" i], [role="button"][aria-label*="copy" i]';
  const USER_MESSAGE = '[data-message-author-role="user"], [data-message-role="user"], [data-turn="user"], [data-testid="user-message"], [data-user-message-bubble], user-query, [data-content="user-message"]';
  // ChatGPT's signed-in page as rebuilt in 2026 (read from its own code, 23 Dec 2026). The second is for a reply without the first.
  const CHATGPT_2026 = ["[data-chatgpt-assistant-response]:not([hidden])", '[data-turn-key] [data-markdown-text-style="assistant-message"]:not([data-chatgpt-assistant-response] *)'];
  const SITES = [
    { id: "chatgpt", hosts: ["chatgpt.com", "chat.openai.com"], prompt: ["#prompt-textarea", ...PROMPT], send: ['button[data-testid="send-button"]', ...SEND], answer: ['[data-message-author-role="assistant"]', '[data-message-role="assistant"]', '[data-turn="assistant"]', ...CHATGPT_2026] },
    { id: "claude", hosts: ["claude.ai"], prompt: ['div.ProseMirror[contenteditable="true"]', ...PROMPT], send: ['button[aria-label*="send message" i]', ...SEND], answer: [".font-claude-message", "[data-is-streaming]"] },
    { id: "gemini", hosts: ["gemini.google.com"], prompt: ['rich-textarea [contenteditable="true"]', ".ql-editor", ...PROMPT], send: ["button.send-button", ...SEND], answer: ["model-response", "message-content"] },
  ];

  const site = SITES.find((s) => s.hosts.some((h) => location.hostname === h || location.hostname.endsWith("." + h)));
  if (!site) return;

  // After the extension is updated or removed, this old copy keeps running in open tabs but can't reach it.
  // The browser stops the extension's worker now and then, also in the middle of saving: then it's asked again, marked as
  // such, so nothing is stored twice. A newer account of the same segment replaces the one that failed.
  const AGAIN_AFTER = [300, 1000, 3000, 10000], ANSWER_WITHIN = 5000, newest = new Map();
  async function send(message) {
    if (message.type === "segment") newest.set(message.key, message);
    for (let tries = 0; ; tries++) {
      if (!chrome.runtime?.id) { stop(); return null; }
      // A worker that is stopped may never answer, or leave nothing (undefined; our own "nothing to say" is null).
      let reply, late;
      try { reply = await Promise.race([chrome.runtime.sendMessage(tries ? { ...message, again: true } : message), new Promise((r) => { late = setTimeout(r, ANSWER_WITHIN); })]); } catch {}
      clearTimeout(late);
      if (reply !== undefined && !reply?.error) { if (newest.get(message.key) === message) newest.delete(message.key); return reply; }
      if (tries === AGAIN_AFTER.length) return null;
      await new Promise((r) => setTimeout(r, AGAIN_AFTER[tries]));
      if (message.type === "segment" && newest.get(message.key) !== message) return null;
    }
  }
  const useMetrics = (reply) => { if (typeof reply?.metrics === "boolean") segments.use(reply.metrics); }; // no answer doesn't mean "off"

  // ---------- what happens between messages ----------
  // Counts and seconds only: clicks on this page, times it was left (another tab or app), seconds away, seconds spent
  // typing, pastes into the message box. Never which keys, what was clicked, or where you went.
  let did, since = Date.now(), leftAt = 0, lastKey = 0;
  // While the user is leaving, the browser can say for a moment that they're back (4 to 144 ms seen, 27 Dec 2026). That is
  // one time away, not two, and nobody goes and comes back that fast. Sovereign's own popup and report don't count.
  const FLICKER = 250, BLINK = 100; // away for less than the first, or back for less than the second, isn't real
  let backAt = 0, blinked = false, counted = false, fresh = false, ours = false; // counted: this time away; fresh: by its newest leaving
  const reset = () => { did = { clicks: 0, switches: 0, away: 0, typing: 0, pastes: 0 }; };
  reset();
  const uncount = () => { if (counted) { counted = false; did.switches = Math.max(0, did.switches - 1); segments.stayed(); } };
  const onAway = (e) => {
    if (leftAt || e?.target instanceof Element) return;
    leftAt = Date.now();
    const still = leftAt - backAt < (blinked ? FLICKER : BLINK); // still leaving, or still in Sovereign
    if (!still) ours = counted = false;
    fresh = !ours && !counted;
    if (fresh) { counted = true; did.switches++; }
    segments.left(fresh, still);
  };
  const onBack = (e) => {
    if (!leftAt || e?.target instanceof Element || (e && document.hidden)) return;
    const now = Date.now(), s = (now - leftAt) / 1000;
    did.away += s; leftAt = 0; backAt = now; blinked = s * 1000 < FLICKER;
    segments.returned(s);
    if (blinked && fresh) uncount();
  };
  const onOurs = (m) => { if (m?.type === "ours" && leftAt) { ours = true; uncount(); } }; // the popup says it was opened
  chrome.runtime.onMessage.addListener(onOurs);
  const onVisibility = () => (document.hidden ? onAway() : onBack());
  const onAnyClick = (e) => { if (e.isTrusted) did.clicks++; };
  const onPaste = (e) => { if (boxAt(e.target)) did.pastes++; };
  function onTyping(e) {
    if (!e.isTrusted || !boxAt(e.target)) return;
    const now = Date.now();
    if (now - lastKey < 3000) did.typing += (now - lastKey) / 1000; // a longer pause isn't typing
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
  const read = (n) => (!n ? "" : n instanceof HTMLTextAreaElement || n instanceof HTMLInputElement ? n.value : lines(n));
  // The text of an editor, one line for each paragraph. innerText puts an empty line between paragraphs, which nobody typed.
  const LINE = /^(P|DIV|LI|UL|OL|PRE|BLOCKQUOTE|H[1-6])$/;
  function lines(root) {
    const out = [];
    let line = "", open = false;
    const flush = () => { out.push(line); line = ""; open = false; };
    (function walk(n) {
      for (const c of n.childNodes) {
        if (c.nodeType === Node.TEXT_NODE) { if (c.data) { line += c.data; open = true; } }
        else if (c.nodeName === "BR") { if (c !== n.lastChild) flush(); } // the last one only holds the line open
        else if (LINE.test(c.nodeName)) { if (open) flush(); walk(c); if (open || ![...c.children].some((x) => LINE.test(x.nodeName))) flush(); }
        else if (c.nodeType === Node.ELEMENT_NODE) walk(c);
      }
    })(root);
    if (open) flush();
    return out.join("\n").replace(/\u00a0/g, " ").replace(/[\u200b\ufeff]/g, "");
  }
  // Settings, feedback and sign-in windows also have text boxes and buttons. What's typed there is not a message.
  const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  // Neither are a reply's own boxes: ChatGPT puts a text it rewrote into the reply as an editable "writing block", with a
  // Send button if it's an email. The same goes for a document open beside the chat (canvas), where the site's own message
  // box is known.
  const OWN = site.prompt[0];
  function isBox(n) {
    if (n.closest(DIALOG) || n.closest(answerSel)) return false;
    return !n.isContentEditable || !!n.closest(OWN) || !!n.querySelector(OWN) || ![...document.querySelectorAll(OWN)].some((o) => !o.closest(answerSel));
  }
  function boxAt(target) { const box = target instanceof Element ? target.closest(promptSel) : null; return box && isBox(box) ? box : null; }
  function promptBox(target) {
    const box = boxAt(target);
    if (box) return box;
    return target.isContentEditable && !target.closest(promptSel) && isBox(target) ? target : null;
  }
  const NAMED_SEND = site.send.filter((s) => s !== SEND[0]).join(",");
  function sentBox(target) { // the message box whose Send button this is
    const b = target.closest(sendSel);
    if (!b || target.closest(promptSel) || b.closest(DIALOG) || b.closest(answerSel)) return null;
    const boxes = [...document.querySelectorAll(promptSel)].filter((n) => read(n).trim() && isBox(n));
    let box = null; // the one nearest to the button: another may be open for changing an earlier message
    for (let p = b.parentElement; p && !box; p = p.parentElement) { const near = boxes.filter((n) => p.contains(n)); box = near.find((n) => n.matches(OWN)) ?? near[0] ?? null; }
    return box && (b.matches(NAMED_SEND) || b.closest("form") === box.closest("form")) ? box : null; // a nameless button only in the box's own form
  }
  const INSTRUCTION = /End every reply with one (?:line|code)[\s\S]*change your answer\.?/; // sent as a message by mistake: not a request
  let last = { text: "", ts: 0 }, chatStart = Date.now(), sentInChat = 0, url = location.href;
  // While the AI is writing, sites ignore Enter, and with a menu open (/ or @) it picks an item. Then it was sent only if
  // the box empties.
  function maybeSent(box) {
    const raw = read(box), ts = Date.now();
    if (!segments.stopping() && box.getAttribute("aria-expanded") !== "true" && !box.getAttribute("aria-activedescendant")) return onSent(raw);
    const wait = setInterval(() => {
      const gone = !box.isConnected || !read(box).trim();
      if (gone || Date.now() - ts > 1500) clearInterval(wait);
      if (gone) onSent(raw, ts);
    }, 40);
  }
  async function onSent(raw, ts = Date.now()) {
    const text = raw.replace(INSTRUCTION, "").trim();
    if (INSTRUCTION.test(raw)) send({ type: "labelCheck", site: site.id, reason: "in_chat" });
    if (!text || (text === last.text && ts - last.ts < 1500)) return; // Enter and the button can both fire
    last = { text, ts };
    const firstResort = sentInChat++ === 0 && ts - chatStart < 60000;
    const signals = takeSignals(ts), mine = startTag(text), segment = segments.sent(text, ts); // signals first: it ends any time away
    const reply = await send({ type: "prompt", site: site.id, text, ts, firstResort, signals, segment });
    useMetrics(reply);
    if (reply?.nudge) showNudge(reply.nudge);
    mine.id = reply?.id;
    mine.segment = segment?.key;
    if (reply) useTags(!!reply.id);
  }
  function onKeydown(e) {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.isComposing) return;
    const box = e.target instanceof Element ? promptBox(e.target) : null;
    if (box) maybeSent(box);
  }

  // ---------- the AI's own label ----------
  // With the user's custom instruction, the AI ends each reply with a tag such as [sov:43]: the number of the category of
  // the message it answers. Only the number is taken from the reply; nothing else is kept or sent. Letters are the codes
  // from before 2.0: still hidden, but no longer a label.
  const TAG = /\[\s*sov\s*:\s*(\d{1,2}|[a-z]+)\s*\]/gi, TAG_WAIT = 20 * 60 * 1000, CHECK_AFTER = 45 * 1000;
  // If the site's page changes and its replies can't be recognised, a line that holds nothing but a tag still counts.
  function tagLines() {
    const found = new Set(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const line = t.data.includes("sov") && t.parentElement?.closest("p, li, div, pre, blockquote");
      if (line && !line.closest(`${promptSel}, ${USER_MESSAGE}`) && line.textContent.trim().replace(TAG, "") === "") found.add(line);
    }
    return [...found];
  }
  const answers = () => { const known = [...document.querySelectorAll(answerSel)]; return known.length ? known : tagLines(); };
  const messageId = (n) => n.getAttribute("data-message-id") ?? n.getAttribute("data-chatgpt-search-unit-key") ?? (n.id || n);
  // Sites that don't number their replies may draw an old one again as a new element, so its text is compared too.
  const marks = (n) => { const id = messageId(n); return id === n ? [n, n.textContent.trim()] : [n, id]; };
  const HIGHLIGHTS = globalThis.Highlight && globalThis.CSS?.highlights;
  let waiting = null, tagObserver = null, tagTimer = null;
  // A new chat can have no address, or a temporary one (WEB:… or local-chatgpt:… in ChatGPT), until the site has saved it.
  const chatOf = () => { const id = /\/(?:c|chats?|app|s)\/([^/?#]+)\/?$/.exec(location.pathname)?.[1]; return !id || /^((WEB|local-chatgpt)(:|%3A)|new$)/i.test(id) ? null : id; };
  const segments = SovereignSegments({ promptSel, answerSel, userSel: USER_MESSAGE, isBox, boxAt, tag: TAG, messageId, chatOf, send, chatgpt: site.id === "chatgpt" });
  send({ type: "segmentMode" }).then(useMetrics);
  function startTag(text) {
    const mine = waiting = { id: null, text, ts: Date.now(), chat: chatOf(), before: new Set(answers().flatMap(marks)) };
    // Says why there's no label yet, as a word and two counts, so the weekly review can explain it.
    setTimeout(() => {
      if (waiting !== mine || !reading) return;
      const all = document.querySelectorAll(answerSel).length;
      send({ type: "labelCheck", site: site.id, reason: !all && !tagLines().length ? "no_replies" : "no_tag", replies: all });
    }, CHECK_AFTER);
    return mine;
  }
  function rangeIn(n, start, length) { // the part of the page that shows these characters of a reply
    const at = (offset, first) => {
      const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) { if (offset < t.length || (!first && offset === t.length)) return [t, offset]; offset -= t.length; }
      return null;
    };
    const from = at(start, true), to = at(start + length, false);
    if (!from || !to) return null;
    const r = document.createRange();
    r.setStart(...from);
    r.setEnd(...to);
    return r;
  }
  // Tags are hidden wherever they are on the page, in old replies too and also while Sovereign is paused.
  const SHOWN_TAG = /\[\s*sov\s*:[^\]\n]{0,20}\]/gi, HALF_TAG = /\[(s(o(v[^\]\n]{0,20})?)?)?\s*$/i, BLOCK = "p, li, pre, blockquote, td, h1, h2, h3, h4, h5, h6, div, article, section";
  function tagRanges(block) {
    if (block.isContentEditable || block.closest(`${promptSel}, ${USER_MESSAGE}`)) return [];
    const text = block.textContent, half = HALF_TAG.exec(text.slice(-60));
    const found = [...text.matchAll(SHOWN_TAG)].map((m) => [m.index, m[0].length]);
    if (half) found.push([Math.max(0, text.length - 60) + half.index, half[0].length]);
    return found.map(([at, length]) => rangeIn(block, at, length)).filter(Boolean);
  }
  function blocksWith(root, test) { // the blocks whose text may hold a tag
    const found = new Set(), walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = root.nodeType === Node.TEXT_NODE ? root : walk.nextNode(); t; t = walk.nextNode()) {
      const block = test(t.data) && t.parentElement?.closest(BLOCK);
      if (block) found.add(block);
    }
    return found;
  }
  // Runs before the browser draws a change, so the tag never shows, not even half-written while the reply comes in.
  function hideAtOnce(changes) {
    if (!HIGHLIGHTS) return;
    const blocks = new Set();
    for (const c of changes) for (const n of c.type === "characterData" ? [c.target] : c.addedNodes) if (n.isConnected) for (const b of blocksWith(n, (x) => /[[\]:]|so|ov/i.test(x))) blocks.add(b);
    const ranges = [...blocks].flatMap(tagRanges);
    if (!ranges.length) return;
    if (!HIGHLIGHTS.has("sovereign-tag")) HIGHLIGHTS.set("sovereign-tag", new Highlight());
    for (const r of ranges) HIGHLIGHTS.get("sovereign-tag").add(r);
  }
  function hideAll() {
    const last = [...document.querySelectorAll(answerSel)].at(-1);
    const ranges = [...new Set([...blocksWith(document.body, (x) => /sov/i.test(x)), ...(last ? blocksWith(last, (x) => /\[/.test(x)) : [])])].flatMap(tagRanges);
    HIGHLIGHTS?.set("sovereign-tag", new Highlight(...ranges));
  }
  function readTags() {
    tagTimer = null;
    hideAll();
    if (!reading) return;
    let newest = null;
    const all = answers();
    for (const n of all) {
      if (!n.contains(all.at(-1)) || n.textContent.search(TAG) < 0) continue;
      const text = segments.words(n), tag = [...text.matchAll(TAG)].at(-1);
      if (!tag || text.length - tag.index > 80) continue; // only at the end: elsewhere it's part of the answer
      if (Number(tag[1])) newest = { node: n, number: Number(tag[1]) };
    }
    if (!waiting?.id) return;
    waiting.chat ??= chatOf(); // a new chat gets its address after the first message
    if (waiting.chat !== chatOf()) {
      if (segments.sees(waiting.text)) waiting.chat = chatOf(); // the same chat under its lasting address
      else { if (Date.now() - (waiting.lost ??= Date.now()) > 3000) waiting = null; else setTimeout(tagsSoon, 1000); return; } // another chat, or this one being drawn again
    }
    waiting.lost = undefined;
    if (Date.now() - waiting.ts > TAG_WAIT) { waiting = null; return; }
    if (!newest || marks(newest.node).some((x) => waiting.before.has(x))) return;
    send({ type: "label", site: site.id, id: waiting.id, number: newest.number, segment: waiting.segment }).then((r) => { if (r?.nudge) showNudge(r.nudge); });
    waiting = null;
  }
  const tagsSoon = () => { tagTimer ??= setTimeout(readTags, 300); };
  let reading = false; // hiding goes on when reading is off
  function useTags(on) {
    reading = on;
    tagsSoon();
  }
  function watchTags(on) {
    if (on && !tagObserver) {
      tagObserver = new MutationObserver((changes) => { hideAtOnce(changes); tagsSoon(); });
      tagObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
    } else if (!on && tagObserver) {
      tagObserver.disconnect();
      tagObserver = null;
      HIGHLIGHTS?.delete("sovereign-tag");
    }
    if (on) tagsSoon();
  }
  watchTags(true);
  send({ type: "labelMode", site: site.id }).then((r) => useTags(!!r?.labels));

  // ---------- copied answers ----------
  let lastCopy = 0;
  function onCopied(from, range) {
    const ts = Date.now();
    if (ts - lastCopy < 500) return; // a button may also fire a copy event
    lastCopy = ts;
    segments.copied(from, range);
    send({ type: "copy", site: site.id, ts });
  }
  function onCopyEvent(e) {
    const s = document.getSelection(), range = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null;
    if (range && !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) && segments.selected(range).length) onCopied(null, range);
  }
  function onClick(e) {
    if (!(e.target instanceof Element)) return;
    const box = sentBox(e.target);
    if (box) maybeSent(box);
    else if (e.target.closest(COPY_BUTTON) && !segments.inSteps(e.target) && !ofMine(e.target)) onCopied(e.target.closest(COPY_BUTTON), null);
  }
  function ofMine(button) { // a button of the user's own message, which may stand after it instead of in it
    if (segments.inReply(button)) return false;
    if (button.closest(USER_MESSAGE)) return true;
    return !![...document.querySelectorAll(`${USER_MESSAGE}, ${answerSel}`)].filter((n) => n.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)?.matches(USER_MESSAGE);
  }

  // A new chat (or a switch to another one) changes the address without loading a page.
  const watcher = setInterval(() => {
    if (location.href === url) return;
    url = location.href;
    if (Date.now() - last.ts > 5000) { chatStart = Date.now(); sentInChat = 0; } // not just the address a new chat gets
  }, 1000);

  const activity = [[document, "click", onAnyClick], [document, "paste", onPaste], [document, "keydown", onTyping], [document, "visibilitychange", onVisibility], [window, "blur", onAway], [window, "focus", onBack]];
  // Counted first, so the click on Send belongs to the message it sends.
  for (const [target, name, fn] of activity) target.addEventListener(name, fn, true);
  document.addEventListener("keydown", onKeydown, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("copy", onCopyEvent, true);
  function stop() {
    for (const [target, name, fn] of activity) target.removeEventListener(name, fn, true);
    clearInterval(watcher);
    segments.use(false);
    watchTags(false);
    document.removeEventListener("keydown", onKeydown, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("copy", onCopyEvent, true);
  }

  // ---------- nudges ----------
  const CSS = `
:host { all: initial; }
.card { position: fixed; right: 24px; bottom: 96px; z-index: 2147483647; box-sizing: border-box; width: 350px; max-width: calc(100vw - 48px);
  font: 14px/1.5 "Plex Mono", "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace; letter-spacing: -.01em; color: #111; background: #fbf7ee;
  border: 2px solid #111; border-radius: 18px; padding: 16px 18px; box-shadow: 6px 6px 0 #f592e2; }
.title { display: inline-block; font-weight: 600; font-size: 12px; background: #e3ac3c; border: 2px solid #111; border-radius: 999px; padding: 1px 9px; margin-bottom: 10px; }
.msg { margin: 0 0 8px; }
.why { font-size: 12.5px; color: #5a564d; margin: 0 0 12px; }
.row { display: flex; flex-wrap: wrap; gap: 9px; margin-bottom: 12px; }
button { font: inherit; font-size: 13px; font-weight: 600; border-radius: 999px; border: 2px solid #111; background: #fff; color: inherit; padding: 5px 13px; cursor: pointer; box-shadow: 3px 3px 0 #0373cb; }
button:hover { background: #f592e2; }
button:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #0373cb; }
button.primary { background: #111; color: #fff; box-shadow: 3px 3px 0 #f592e2; }
button.primary:hover { background: #0373cb; }
button.link { background: none; border: 0; box-shadow: none; padding: 0; text-decoration: underline; font-size: 12.5px; font-weight: 400; color: #5a564d; }
button:focus-visible { outline: 3px solid #0373cb; outline-offset: 2px; }`;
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

  // ---------- setting up ----------
  // The steps, next to the site's own settings. Clicks on the card must not reach the site, or its settings window closes.
  function showGuide(g) {
    if (!g?.steps) return;
    const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    const host = document.createElement("div");
    host.setAttribute("data-sovereign", "guide");
    for (const name of ["pointerdown", "mousedown", "click", "focusin"]) host.addEventListener(name, (e) => { e.stopPropagation(); if (name === "mousedown") e.preventDefault(); });
    const card = make("div", "card", ""), list = make("ol", "msg", ""), row = make("div", "row", "");
    card.setAttribute("role", "status");
    card.lang = g.lang;
    list.append(...g.steps.map((s) => make("li", "", s)));
    const copy = make("button", "primary", g.copy), done = make("button", "", g.done);
    copy.type = done.type = "button";
    copy.addEventListener("click", async () => { await navigator.clipboard.writeText(g.instruction); copy.textContent = g.copied; });
    done.addEventListener("click", () => { host.remove(); send({ type: "guide", site: site.id, done: true }); });
    row.append(copy, done);
    card.append(make("div", "title", g.title), list, row);
    host.attachShadow({ mode: "closed" }).append(make("style", "", `${CSS}\nol { padding-left: 22px; } li { margin: 0 0 6px; } .row { margin: 0; }`), card);
    document.documentElement.append(host);
  }
  send({ type: "guide", site: site.id }).then(showGuide);
})();
