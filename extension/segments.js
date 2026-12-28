// The detailed metrics on the AI sites (off unless the user turns them on in the weekly review). Loaded before content.js,
// which starts it. A segment runs from one sent message to the next. Text (replies, selections, pastes) is only measured
// here: what leaves this file is lengths, times, counts and yes/no values. lib/measures.js has the list and the checks.
"use strict";
globalThis.SovereignSegments = ({ promptSel, answerSel, userSel, isBox, boxAt, tag, messageId, chatOf, send, chatgpt = false }) => {
  const STOP = ['button[data-testid="stop-button"]', 'button[aria-label*="stop" i]', '[role="button"][aria-label*="stop" i]'].map((s) => `${s}:not([aria-label*="dictat" i], [aria-label*="record" i])`).join(", ");
  const AGAIN = '[aria-label*="regenerate" i], [data-testid*="regenerate" i], [aria-label*="try again" i], [aria-label*="retry" i]';
  const QUIET = 1500, IDLE = 120000, PAUSE = 2000, SESSION_GAP = 30 * 60000; // reply finished; nobody there; a gap that isn't typing
  const GONE = 3000; // the user's message has been off the page this long at another address: another chat
  const LATE = 10000; // without a Stop button to go by: a finished reply that changes after this was redrawn, not written further
  // Claude keeps its thinking and tool steps in the same block as the reply (seen 27 Dec 2026), with a hidden heading that
  // repeats the reply and the time it was sent. None of it is the reply.
  const STEPS = '[data-cds="TurnStatus"]', BESIDE = `${STEPS}, [data-cds="MessageActions"], [data-find-omitted]`;
  const all = () => [...document.querySelectorAll(answerSel)];
  // How long a part of the page is to a reader: without tags, buttons, icons (some sites write icons as words), what only
  // a screen reader or a printer gets ("ChatGPT said:"), and the title bar of a text that can be edited in the reply.
  const NEVER = "svg, style, script, template, noscript, [hidden], .katex-mathml, mjx-assistive-mml"; // a formula stands in the page twice
  const PARTS = 'button, [role="button"], mat-icon', UNSEEN = "[data-conversation-role], .sr-only, .visually-hidden, .cdk-visually-hidden", EDITABLE = '[contenteditable="true"]';
  // A code block: <pre>, or on ChatGPT's signed-in page (read from its own code, 28 Dec 2026) a box without any <pre> that
  // holds the title bar and the code. One inside another counts once.
  const CODE = "pre, [data-code-block]", NOT_CODE = `p, li, h1, h2, h3, h4, h5, h6, blockquote, table, ${EDITABLE}`;
  const outermost = (p) => !p.parentElement.closest(CODE), codesIn = (n) => [...n.querySelectorAll(CODE)].filter(outermost);
  // Characters as a person counts them: an emoji or an accented letter is one. The same in lib/measures.js and segments.js.
  const CLUSTERS = globalThis.Intl?.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  function chars(s) {
    let n = s.length;
    for (const [run] of s.matchAll(/.?[\p{M}\p{Cf}\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{10000}-\u{10ffff}]+/gsu)) n -= run.length - (CLUSTERS ? [...CLUSTERS.segment(run)].length : [...run].length);
    return n;
  }
  // ChatGPT makes names in a sentence into buttons that open a card about them ("Narendra Modi", seen 28 Dec 2026). They are
  // words of the reply: in a paragraph, a list or a heading, as big as the text around them and without a surface of their own.
  // Copy buttons and the small pills with a source are neither.
  const CLEAR = /^(transparent|rgba\(.*, 0\)|.*\/ 0\))$/;
  function isWord(x) {
    if (!chatgpt || !/[\p{L}\p{N}]/u.test(x.textContent)) return false;
    const block = x.parentElement?.closest("p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote");
    if (!block) return false;
    const c = getComputedStyle(x);
    return c.display.startsWith("inline") && CLEAR.test(c.backgroundColor) && parseFloat(c.fontSize) >= parseFloat(getComputedStyle(block).fontSize) * 0.95;
  }
  const isPart = (x) => x.matches(PARTS) && !isWord(x);
  // The text a reader sees in n, or in the part of n inside `range`. Line breaks in the page's code don't show.
  function visible(n, range = null, bars = [], beside = []) {
    const skip = new Set(beside); // everything in a block beside its text; a set, because a long reply can have hundreds of blocks
    for (const [block, core] of bars) for (let x = core; x !== block; x = x.parentNode) for (const y of x.parentNode.childNodes) if (y !== x) skip.add(y);
    const walk = document.createTreeWalker(n, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (x) => {
      if (skip.has(x)) return NodeFilter.FILTER_REJECT;
      if (x.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      if (x.matches(NEVER) || isPart(x) || x.matches(BESIDE) || (x.matches(UNSEEN) && x.textContent.trim().length < 60)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_SKIP;
    });
    let out = "";
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (range && !range.intersectsNode(t)) continue;
      let d = t.data;
      if (range) d = d.slice(t === range.startContainer ? range.startOffset : 0, t === range.endContainer ? range.endOffset : d.length);
      const pre = t.parentElement.closest('pre, [data-code-block-source], [contenteditable="true"]');
      if (pre) { let x = t; while (x !== pre && !x.nextSibling) x = x.parentNode; if (x === pre && !(range && t === range.endContainer && range.endOffset < t.length)) d = d.replace(/\s+$/, ""); } // the last line break of a code block doesn't show
      else d = /^\s*\n\s*$/.test(d) ? "" : d.replace(/\s*\n\s*/g, " ");
      out += d;
    }
    return out;
  }
  const plain = (n) => chars(visible(n).trim());
  const barsOf = (n) => [...n.querySelectorAll(EDITABLE)].filter((x) => !x.parentElement.closest(EDITABLE)).map((x) => [blockOf(x, n), x]).filter(([b, x]) => b !== x);
  // The name of the language above a code block isn't part of the reply either; the desktop apps don't have it.
  const labels = new WeakMap(); // code block -> { key, found }: worked out again only when something in or right around it changed
  function labelOf(p, n) {
    const code = p.querySelector("code, .cm-content") ?? p, size = plain(code);
    if (p.matches("[data-code-block]")) return code === p ? [] : [[p, code]]; // everything else in it is the bar, also a long file name
    const block = [blockOf(p, n), p].find((b) => b !== code && plain(b) > size && plain(b) - size <= 20 && ![...b.querySelectorAll(`p, li, h1, h2, h3, h4, h5, h6, blockquote, table, ${CODE}`)].some((x) => x !== p && !code.contains(x)));
    return block ? [[block, code]] : [];
  }
  function labelsOf(n) {
    return codesIn(n).flatMap((p) => {
      const own = p.textContent.length;
      let key = `${own} ${p.querySelectorAll("*").length}`;
      for (let x = p.parentElement; x && x !== n; x = x.parentElement) { if (x.childElementCount > 8) break; const l = x.textContent.length; if (l > own + 200) break; key += ` ${l} ${x.childElementCount}`; }
      const was = labels.get(p);
      if (was?.key === key && was.found.every(([b, code]) => b.contains(code))) return was.found;
      const found = labelOf(p, n);
      labels.set(p, { key, found });
      return found;
    });
  }
  // ChatGPT can put a card beside its words, such as a clock with the time and the town (seen 28 Dec 2026). It isn't what
  // the AI wrote, and Copy leaves it out. The page's names for it aren't known, so it goes by its looks: a box with its own
  // surface and round corners around a drawing. Boxes with code, tables, lists or a text to edit are the reply's own.
  const WORDS = "p, li, table, pre, blockquote, h1, h2, h3, h4, h5, h6, a, .katex, mjx-container", OWN = `${CODE}, table, ul, ol, blockquote, ${EDITABLE}`;
  function cardsOf(n, bars) {
    if (!chatgpt) return [];
    const found = new Set();
    for (const d of n.querySelectorAll("svg, canvas")) {
      const size = d.getBoundingClientRect();
      if (Math.min(size.width, size.height) < 48 || d.closest(PARTS) || d.closest(WORDS)) continue; // an icon, or a drawing in a sentence
      let card = null, round = null; // round: the last box with round corners, which may be just inside the one with the colour
      for (let x = d.parentElement; x && x !== n && !x.querySelector(OWN); x = x.parentElement) {
        const c = getComputedStyle(x), at = x.getBoundingClientRect();
        if (parseFloat(c.borderTopLeftRadius) >= 8) round = at;
        const surface = c.backgroundImage !== "none" || !CLEAR.test(c.backgroundColor) || (parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== "none");
        if (surface && round && at.width >= 120 && Math.abs(at.width - round.width) < 5 && Math.abs(at.height - round.height) < 5) card = x;
      }
      if (card) found.add(card);
    }
    return found.size && visible(n, null, bars, found).trim() ? [...found] : []; // a reply that is only a card is measured by it
  }
  const seen = (n, range) => { const bars = [...barsOf(n), ...labelsOf(n)]; return visible(n, range, bars, cardsOf(n, bars)).replace(tag, ""); };
  const lengthOf = (n) => chars(seen(n).trim()), lengthIn = (n, range) => chars(seen(n, range));
  // A code block with its bar (language, copy button), which some sites put outside the <pre>.
  function blockOf(pre, answer) {
    for (let p = pre; p && p !== answer; p = p.parentElement) if (within(p, PARTS).some(isPart)) return plain(p) - plain(pre) < 40 ? p : pre;
    return pre;
  }
  // The code block a copy button belongs to. Its bar comes before the code, with nothing else of the reply in between; the
  // button under a reply comes after it. That holds also when a site renames things or puts more words in the bar.
  function codeAt(from, answer) {
    const inside = from.closest(CODE);
    if (inside || !answer) return inside;
    const codes = codesIn(answer), near = codes.find((p) => blockOf(p, answer).contains(from));
    if (near || !answer.contains(from)) return near ?? null;
    const next = codes.find((p) => from.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!next) return null;
    const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING), own = from.closest(NOT_CODE);
    if (own && answer.contains(own) && !own.contains(next)) return null; // a button in a sentence, or of a text that can be edited
    const between = [...answer.querySelectorAll(NOT_CODE)].some((x) => after(from, x) && after(x, next) && !x.contains(next));
    return between ? null : next;
  }
  // Files added through a picker that isn't part of the page show only as a preview with a remove button.
  function hasPreview() {
    return [...document.querySelectorAll(promptSel)].filter(isBox).some((b) => (b.closest("form, fieldset, input-container") ?? b.parentElement)?.querySelector('button[aria-label^="remove" i], uploader-file-preview'));
  }
  const inBox = (e) => !!boxAt(e.target), holdsBox = (n) => (n.matches(promptSel) && isBox(n)) || [...n.querySelectorAll(promptSel)].some(isBox);
  const boxText = (e) => { const b = boxAt(e.target); return !b ? "" : (b.value ?? b.textContent ?? "").trim(); };
  let arrived = 0, draft, seg = null, lastAct = Date.now(), away = false, timer = null, was = Date.now();
  const newDraft = () => { draft = { first: 0, awayS: 0, emptyS: 0, emptyAt: 0, caret: null, chars: 0, typing: 0, lastKey: 0, moved: false, pastes: [], attached: false }; };
  newDraft();
  function mostWithin(times, ms) { let most = 0; for (let i = 0, j = 0; j < times.length; j++) { while (times[j] - times[i] > ms) i++; most = Math.max(most, j - i + 1); } return most; }

  // How much of a pasted fragment is still in the sent message: 1 - (word edit distance to the closest part) / words.
  function retention(fragment, sent) {
    const words = (s, n) => (s.match(/\p{Script=Han}|[^\s\p{Script=Han}]+/gu) ?? []).slice(0, n), a = words(fragment, 1500), b = words(sent, 3000);
    if (!a.length) return null;
    let row = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return 1 - Math.min(...row) / a.length;
  }

  // ---------- the reply ----------
  const stopping = () => !!document.querySelector(`${STOP}, [data-cds="AssistantMessage"][data-is-streaming="true"]`);
  const within = (n, sel) => [...n.querySelectorAll(sel)].filter((x) => !x.closest(BESIDE)); // in the reply itself
  // ChatGPT draws only the part of a long chat that is near the window. While this reply isn't drawn, the last one on the
  // page can be an older one.
  const TURN = "[data-turn-key]", flat = (s) => s.replace(/\s+/g, " ").trim();
  function otherTurn(n) {
    const turn = n.closest(TURN);
    if (!turn || !seg.turn || !document.querySelector("[data-user-message-bubble]") || seg.node.isConnected || turn.dataset.turnKey === seg.turn || messageId(n) === seg.nodeId) return false;
    return !flat(turn.querySelector("[data-user-message-bubble]")?.textContent ?? "").startsWith(seg.head);
  }
  function newest() {
    const known = all(), n = known.at(-1);
    if (n && !seg.before.has(n) && !seg.before.has(messageId(n))) return seg.node && otherTurn(n) ? null : n;
    // Not found by the site's own markers: perhaps the site has changed. What follows the user's message is the reply.
    if (!seg.mine?.isConnected) seg.mine = sameText(seg.head).find((e) => !seg.same.has(e)) ?? null;
    return seg.mine && Date.now() - seg.ts > (known.length ? 20000 : 3000) && !stopping() ? after(seg.mine) : null;
  }
  const ELSEWHERE = 'nav, aside, header, footer, a, button, script, style, dialog, [role="dialog"], [role="navigation"], [data-sovereign], [aria-hidden="true"]';
  function sameText(head) { // the parts of the page that start with this text, as a sent message does
    const found = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    if (head) for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const text = flat(t.data), e = t.parentElement;
      if ((head.length < 60 ? text === head : text.startsWith(head)) && e && !e.closest(`${promptSel}, ${ELSEWHERE}`)) found.push(e);
    }
    return found;
  }
  // Is a sent message on the page? A new chat's address can change more than once while its first reply comes in.
  const headOf = (text) => flat(text.trim().split("\n")[0]).slice(0, 60).trim();
  const sees = (head) => !!head && ([...document.querySelectorAll(userSel)].some((n) => flat(n.textContent).startsWith(head)) || sameText(head).length > 0);
  function after(mine) { // the longest text between the message and the message box, as near to the message as possible
    for (let p = mine; p.parentElement && p !== document.body; p = p.parentElement) {
      let best = null, most = 0;
      for (let x = p.nextElementSibling; x && !holdsBox(x); x = x.nextElementSibling) {
        const length = x.matches(ELSEWHERE) ? 0 : lengthOf(x);
        if (length > most) { best = x; most = length; }
      }
      if (best || holdsBox(p.parentElement)) return best;
    }
    return null;
  }
  const inReply = (e) => e.closest(answerSel) ?? (seg?.node?.contains(e) ? seg.node : null);
  function look() { // called soon after the page changes, and every second
    if (!seg || seg.closed) return;
    const chat = chatOf();
    if (seg.chat && chat !== seg.chat) {
      if (sees(seg.head)) seg.chat = chat; // the same chat under its lasting address
      else if (!seg.lost) { report(); seg.lost = Date.now(); return; } // perhaps only being drawn again
      else { if (Date.now() - seg.lost > GONE) seg.closed = true; return; } // another chat is open now
    }
    seg.lost = 0;
    seg.chat ??= chat;
    const n = newest(), now = Date.now();
    if (!n) return;
    if (dirty || n !== sized.node || now - sized.at > 5000) { sized = { node: n, at: now, length: lengthOf(n) }; dirty = false; } // hiding a part of the page isn't a change the observer sees
    const length = sized.length, again = n !== seg.node, writing = stopping();
    if (writing) seg.ran = true;
    if (seg.escAt) { if (!writing) { seg.stopped = true; if (seg.act === seg.escAt) seg.act = 0; seg.escAt = 0; } else if (now - seg.escAt > 1500) seg.escAt = 0; }
    if (writing && seg.finished && now - seg.end > LATE && seg.from < seg.end) seg.from = now; // written anew, by a button we don't know
    if (again) { noteTops(n); seg.nodeId = messageId(n); seg.turn = n.closest(TURN)?.dataset.turnKey; }
    if ((again || length !== seg.length) && seg.finished && (seg.ran || now - seg.end > LATE) && seg.from < seg.end && !writing) { seg.node = n; seg.length = length; report(); }
    else if (again || length !== seg.length) {
      seg.node = n; seg.length = length;
      if (length) seg.start ??= seg.changedAt || now; // an empty reply on the page can't be read yet
      seg.end = seg.changedAt || now; seg.act = 0; seg.finished = false;
      if (seg.readAt < seg.end) seg.readAt = 0; // it went on after that
      if (seg.anew) { seg.parts = []; seg.anew = false; } // copies were of the reply before Retry
    } else if (!seg.finished && now - seg.end >= QUIET && !writing) { seg.finished = true; atEnd(); report(); }
  }
  let dirty = true, sized = { node: null, at: 0, length: 0 }; // changed since the reply was last measured?
  const observer = new MutationObserver((changes) => {
    dirty = true;
    if (!seg || seg.closed) return;
    if (!seg.node?.isConnected || changes.some((c) => seg.node.contains(c.target))) seg.changedAt = Date.now();
    seg.soon ??= setTimeout(() => { if (seg) { seg.soon = null; look(); } }, 200);
  });
  function modality(n) {
    const code = within(n, CODE).length > 0, kinds = new Set(code ? ["code"] : []);
    const whole = (x) => chars(visible(x, null, barsOf(x)).replace(tag, "").trim());
    let prose = whole(n);
    for (const p of within(n, CODE)) if (outermost(p)) prose -= whole(blockOf(p, n));
    if (prose > 0) kinds.add("text");
    if (within(n, "img").some((i) => Math.max(i.naturalWidth, i.clientWidth) >= 128)) kinds.add("image");
    if (within(n, "video").length) kinds.add("video");
    if (within(n, 'a[download], a[href^="sandbox:"], a[href^="blob:"]').length) kinds.add("file");
    return kinds.size > 1 ? "mixed" : [...kinds][0];
  }
  const outside = (a) => /^https?:$/.test(a.protocol) && a.host !== location.host;
  function atEnd() { if (!away && !document.hidden && seg?.node?.isConnected && seg.finished && seg.node.getBoundingClientRect().bottom <= innerHeight + 8) seg.toEnd = true; }
  const readUntilNow = () => { if (seg?.start && !seg.readAt) { seg.readAt = Date.now(); seg.readS = Math.max(0, (seg.readAt - seg.start) / 1000 - seg.readAway); } };

  // Parts of the reply that were copied, as [from, to]. The same words copied twice count once.
  function covered(parts) { let end = 0, sum = 0; for (const [a, b] of [...parts].sort((x, y) => x[0] - y[0])) { sum += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); } return sum; }
  function report() {
    if (!seg || seg.closed) return;
    const now = Date.now(), n = seg.node, out = {
      last_ts: Math.max(seg.used, seg.end ?? 0), visible_s: seg.visible, tab_switch_per_ten: mostWithin(seg.switches, 10000),
      copy_per_ten: mostWithin(seg.clips, 10000), copy_per_sixty: mostWithin(seg.clips, 60000), regenerate_count: seg.again,
      ...(seg.stopped ? { generation_stopped: true } : {}), // also when it was stopped before the first word
    };
    if (n) Object.assign(out, {
      ai_text_length: seg.length, generation_time: (seg.end - seg.from) / 1000, response_end: seg.end, output_modality: modality(n), generation_stopped: seg.stopped,
      link_present: within(n, "a[href]").some(outside), link_opened: seg.link, scrolled_to_end: seg.toEnd, copy_length: seg.copied, copied_here: covered(seg.parts), is_code_block_copy: seg.code,
      jump_size: seg.jump, scroll_per_minute: seg.scrolls / (Math.max(10000, now - seg.ts) / 60000),
      ...(seg.link ? { tab_time_spent: seg.linkS } : {}), ...(seg.act ? { latency_to_first_action: seg.act - seg.end } : {}), ...(seg.readAt ? { read_s: seg.readS } : {}),
    });
    send({ type: "segment", key: seg.key, page: out });
  }

  // ---------- what the user does ----------
  let gesture = null; // the scroll in progress: { el, top, at }
  // Where each scrolling part last rested. The browser may scroll before it reports the wheel, so reading it then is too late.
  const tops = new WeakMap();
  const noteTops = (n) => { for (let p = n.parentElement; p; p = p.parentElement) if (!tops.has(p)) tops.set(p, p.scrollTop); };
  // Until when this message was in use. Coming back to an old tab hours later isn't the same session going on.
  const used = (now) => { if (seg && now - Math.max(seg.used, seg.end ?? 0) <= SESSION_GAP) seg.used = Math.max(seg.used, now); };
  function onAct(e) {
    if (!e.isTrusted) return;
    const now = lastAct = Date.now();
    used(now);
    if (seg?.node && !seg.act && !/^(Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn)$/.test(e.key ?? "")) seg.act = now; // Cmd alone does nothing yet
    if (e.key === "Escape" && e.type === "keydown" && seg && !seg.finished && stopping()) seg.escAt = now;
    if (e.type === "pointerdown" && draft.first) mayMove(e);
    if (seg && (e.type === "wheel" || e.type === "touchstart" || e.type === "pointerdown" || (e.type === "keydown" && !inBox(e) && /^(Arrow|Page|Home|End| )/.test(e.key)))) seg.scrollIntent = now;
  }
  function onScroll(e) {
    const el = e.target === document ? document.scrollingElement : e.target, now = Date.now();
    if (!(el instanceof Element)) return;
    if (!seg?.node?.isConnected) { tops.set(el, el.scrollTop); return; } // before the reply: sites scroll to a new message by themselves
    if (!el.contains(seg.node)) return;
    const going = gesture?.el === el && now - gesture.at < 250;
    if (!going && now - (seg.scrollIntent ?? 0) < 500) { gesture = { el, top: tops.get(el) ?? el.scrollTop }; seg.scrolls++; }
    else if (!going) { tops.set(el, el.scrollTop); atEnd(); return; } // the page scrolled by itself
    gesture.at = lastAct = now; used(now);
    tops.set(el, el.scrollTop);
    seg.jump = Math.max(seg.jump, Math.abs(el.scrollTop - gesture.top));
    atEnd();
  }
  const begin = (e) => {
    settle(boxAt(e.target));
    const now = Date.now();
    draft.first ||= now;
    if (draft.emptyAt) { draft.emptyS += (now - draft.emptyAt) / 1000; draft.emptyAt = 0; }
    readUntilNow();
  };
  function caretOf(b) {
    if ("selectionStart" in b) return b.selectionEnd;
    const s = document.getSelection();
    if (!s.focusNode || !b.contains(s.focusNode)) return null;
    const r = document.createRange();
    r.setStart(b, 0); r.setEnd(s.focusNode, s.focusOffset);
    return r.toString().length;
  }
  function onInput(e) {
    const b = boxAt(e.target);
    if (!b) return;
    for (const p of draft.pastes) if (!p.shown) p.look();
    if (e.isTrusted && !draft.first && boxText(e)) begin(e); // dictated: no keys
    if (e.isTrusted && seg?.node && !seg.act) seg.act = Date.now();
    if (!boxText(e) && draft.first) { draft.emptyAt ||= Date.now(); draft.moved = false; } // an empty box: nothing is being written
  }
  // Going back to edit: the cursor was put elsewhere (arrow keys, a click) and then something was written there.
  function mayMove(e) {
    const b = boxAt(e.target);
    if (b && boxText(e)) draft.caret ??= caretOf(b) ?? (b.value ?? b.textContent ?? "").length;
  }
  function settle(b) {
    if (b && draft.caret !== null && (caretOf(b) ?? draft.caret) !== draft.caret) draft.moved = true;
    draft.caret = null;
  }
  // The box is empty again, or everything in it is about to be replaced: what was pasted before isn't part of this message.
  // A paste that never showed in the box (some sites turn a long one into a file) stays.
  function startsOver(e) {
    const b = boxAt(e.target), text = boxText(e);
    const all = !!text && ("selectionStart" in b ? b.value.slice(b.selectionStart, b.selectionEnd) : String(document.getSelection())).trim().length >= text.length;
    if (!text || all) draft.pastes = draft.pastes.filter((p) => !p.shown);
  }
  function onKey(e) {
    if (!e.isTrusted || !inBox(e)) return;
    if (draft.pastes.length && e.key.length === 1 && !e.ctrlKey && !e.metaKey) startsOver(e);
    if (/^(Arrow|Home|End)/.test(e.key) && !e.isComposing && boxText(e)) mayMove(e);
    if (e.isComposing || e.ctrlKey || e.metaKey || (e.key.length !== 1 && e.key !== "Backspace")) return;
    begin(e);
    typed(e.key.length === 1 ? 1 : 0);
  }
  function typed(chars) {
    const now = Date.now();
    // The first key after a pause starts the clock: neither it nor the pause counts, or short texts would seem fast.
    if (draft.lastKey && now - draft.lastKey < PAUSE) { draft.typing += (now - draft.lastKey) / 1000; draft.chars += chars; }
    draft.lastKey = now;
  }
  const onCompose = (e) => { if (!e.isTrusted || !inBox(e)) return; begin(e); typed(e.type === "compositionend" ? chars(e.data ?? "") : 0); };
  function onPaste(e) {
    if (!inBox(e)) return;
    if (e.clipboardData?.files.length) draft.attached = true;
    const pasted = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    begin(e);
    if (pasted) {
      startsOver(e);
      const target = e.target, had = boxText(e).length, head = flat(pasted).slice(0, 20), paste = { text: pasted, shown: false };
      paste.look = () => { const t = boxText({ target }); paste.shown ||= flat(t).includes(head) || t.length - had >= pasted.length / 2; }; // if not, the site made a file of it
      draft.pastes.push(paste);
      setTimeout(paste.look, 200);
    }
  }
  const onFile = (e) => { if (e.type === "drop" ? e.dataTransfer?.files.length : e.target instanceof HTMLInputElement && e.target.type === "file" && e.target.files.length) draft.attached = true; };
  // Part of the reply this segment is about, not an older one.
  function ofThis(e) { const r = inReply(e); return !!r && !!seg.node && (r.contains(seg.node) || seg.node.contains(r)); }
  function onClick(e) {
    if (!(e.target instanceof Element) || !e.isTrusted) return;
    if (e.target.closest('button[aria-label^="remove" i], button[aria-label^="delete" i]')?.closest("form, fieldset, input-container")?.querySelector(promptSel)) draft.attached = false; // hasPreview() sees any that stay
    if (!seg || seg.closed || e.button === 2) return;
    const a = e.target.closest("a[href]"), item = e.target.closest('button, [role="button"], [role="menuitem"]');
    if (a && outside(a) && !a.closest(BESIDE) && ofThis(a)) { seg.link = true; seg.linkAt = Date.now(); }
    else if (item?.matches('[aria-label="redo" i]') && item.closest(answerSel)) { seg.again++; seg.anew = true; seg.from = seg.redoAt = Date.now(); } // Gemini; it may open a menu with "Try again"
    else if (item?.matches('[role="menuitem"]') && Date.now() - (seg.redoAt ?? 0) < 10000) seg.from = Date.now();
    else if (item && (item.matches(AGAIN) || (item.matches('[role="menuitem"]') && /^(try again|regenerate|retry)\b/i.test(item.textContent.trim())))) { seg.again++; seg.anew = true; seg.from = seg.redoAt = Date.now(); } // ChatGPT's Retry opens a menu too
    else if (item?.matches(STOP) && !seg.finished) { seg.stopped = true; seg.act = 0; } // it ends the reply; what's done after it is the first action
  }

  const listeners = [
    ...["keydown", "pointerdown", "wheel", "touchstart", "copy"].map((n) => [n, onAct]), ["scroll", onScroll], ["keydown", onKey], ["compositionstart", onCompose], ["compositionend", onCompose],
    ["paste", onPaste], ["change", onFile], ["drop", onFile], ["input", onInput], ["click", onClick], ["auxclick", onClick],
  ];
  function here(shown = true) { // the time since the last look, if someone was here
    const now = Date.now();
    if (shown && seg && !seg.closed && !away && now - lastAct < IDLE) { seg.visible += Math.min(5, (now - was) / 1000); used(now); }
    was = now;
  }
  const save = () => { here(!document.hidden); look(); report(); };
  let on = false;
  function use(want) {
    if (want === on) return;
    on = want;
    for (const [name, fn] of listeners) document[on ? "addEventListener" : "removeEventListener"](name, fn, { capture: true, passive: true });
    window[on ? "addEventListener" : "removeEventListener"]("pagehide", save);
    if (on) {
      arrived = performance.now() < 15000 ? performance.timeOrigin + (performance.getEntriesByType("navigation")[0]?.domInteractive ?? 0) : Date.now(); // the page could be used from here
      observer.observe(document.body, { childList: true, characterData: true, subtree: true });
      was = Date.now();
      timer = setInterval(() => { here(!document.hidden); look(); }, 1000);
    } else { observer.disconnect(); clearInterval(timer); clearTimeout(seg?.soon); seg = null; newDraft(); }
  }

  return {
    use, inReply, stopping, inSteps: (e) => !!e.closest(STEPS), words: (n) => visible(n).trim(), sees: (text) => sees(headOf(text)),
    // A message was sent: finishes the segment before it and starts the next one. Returns what the worker needs.
    sent(text, ts) {
      if (!on) return null;
      here(); look(); readUntilNow(); report();
      clearTimeout(seg?.soon);
      const d = draft, key = crypto.randomUUID(), before = all(), first = d.first || ts;
      for (const p of d.pastes) { p.shown ||= flat(text).includes(flat(p.text).slice(0, 20)); p.kept = p.shown ? retention(p.text, text) ?? 1 : 1; p.size = chars(p.text); }
      const pastes = d.pastes.filter((p) => p.kept > 0.0999), pasted = pastes.reduce((n, p) => n + p.size, 0); // less: it was taken out again
      if (seg?.lost) { arrived = Math.max(arrived, seg.lost); seg.closed = true; } // another chat is open
      const page = {
        followup_flag: before.length > 0 || (!!seg?.node && !seg.closed), has_attachment: d.attached || hasPreview(), typing_cursor: d.moved, typed_chars: d.chars, typing_s: d.typing,
        edit_time: Math.max(0, (ts - first) / 1000 - d.awayS - d.emptyS), paste_length: pastes.at(-1)?.size ?? 0, pasted_length: pasted,
      };
      const ready = Math.max(seg && !seg.closed ? seg.end ?? seg.ts : 0, arrived); // the reply was done, or the user came (back) to the page
      if (d.first) page.idle_before_prompt = Math.max(0, first - ready);
      if (pasted) page.pasted_retention = pastes.reduce((sum, p) => sum + p.kept * p.size, 0) / pasted;
      lastAct = ts;
      seg = {
        key, ts, used: ts, from: ts, chat: chatOf(), before: new Set(before.flatMap((n) => [n, messageId(n)])), node: null, length: 0, act: 0, visible: 0, switches: [], clips: [], again: 0, stopped: false,
        head: headOf(text), lost: 0, mine: null, same: null, ran: false, link: false, linkAt: 0, linkS: 0, toEnd: false, copied: 0, parts: [], readAt: 0, readAway: 0, escAt: 0, code: false, jump: 0, scrolls: 0,
      };
      seg.same = new Set(sameText(seg.head));
      newDraft();
      return { key, page };
    },
    selected(range) { // the replies (or parts of them) in a selection
      const known = all().filter((n, i, l) => !l.some((x) => x !== n && n.contains(x)));
      if (seg?.node && !known.some((n) => n.contains(seg.node) || seg.node.contains(n))) known.push(seg.node);
      return known.filter((n) => range.intersectsNode(n) && visible(n, range).trim());
    },
    copied(from, range) { // from: the copy button, or null; range: what was selected
      if (!on || !seg || seg.closed) return;
      look(); readUntilNow();
      const take = (answer, length, start) => { // start: a range from the reply's beginning to where the copy begins
        seg.copied += length;
        if (seg.node && (answer.contains(seg.node) || seg.node.contains(answer))) { const at = start ? lengthIn(answer, start) : 0; seg.parts.push([at, at + length]); }
      };
      const until = (n, node, offset) => { const r = document.createRange(); r.selectNodeContents(n); r.setEnd(node, offset); return r; };
      if (range) {
        let length = 0, code = 0;
        for (const n of this.selected(range)) {
          const l = lengthIn(n, range);
          length += l;
          for (const p of codesIn(n)) if (range.intersectsNode(p)) code += lengthIn(p, range);
          take(n, l, n.contains(range.startContainer) ? until(n, range.startContainer, range.startOffset) : null);
        }
        if (code > 0 && code >= length * 0.9) seg.code = true;
      } else {
        const near = inReply(from) ?? all().filter((n) => n.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1) ?? seg.node;
        const answer = near && ([...near.querySelectorAll(answerSel)].at(-1) ?? near); // a turn also holds a heading and buttons; its reply is inside
        const pre = codeAt(from, answer);
        const own = !pre && [...(answer?.querySelectorAll(EDITABLE) ?? [])].find((x) => blockOf(x, answer).contains(from)); // the copy button of a text that can be edited in the reply
        const part = pre ? pre.querySelector("code") ?? pre : own || answer;
        if (part) take(answer, lengthOf(part), part === answer ? null : until(answer, part, 0));
        if (pre) seg.code = true;
      }
      seg.clips.push(Date.now());
    },
    left(count = true, still = false) { // still: they never really came back
      here(); away = true; draft.lastKey = 0;
      if (!on || !seg) return;
      if (count) seg.switches.push(Date.now());
      if (still && seg.linkGone) seg.linkAt = Date.now(); // the opened link goes on being read
      save();
    },
    stayed() { if (on && seg?.switches.length) { seg.switches.pop(); save(); } }, // the last leaving wasn't one
    returned(seconds) {
      const now = Date.now();
      here(); away = false; lastAct = now; used(now);
      if (!draft.first) arrived = now; // coming back in the middle of writing isn't a new start
      if (!on) return;
      if (draft.first && !draft.emptyAt) draft.awayS += seconds;
      if (seg?.start && !seg.readAt) seg.readAway += Math.min(seconds, (now - seg.start) / 1000);
      atEnd();
      if (seg?.linkAt && Date.now() - seconds * 1000 - seg.linkAt < 3000) { seg.linkS += seconds; seg.linkAt = 0; seg.linkGone = true; }
      else if (seg) seg.linkGone = false;
    },
  };
};
