// How you used an AI desktop app, for the detailed metrics (macOS, only while they're on). The watcher in sovereign-mcp.js
// reports counts; recorder() turns them into short records, and addInput() matches those to messages by app and time.
// Records hold a kind, a time, the AI app's name and a count. Never which key, what was clicked, or which other app you went to.
// Everything typed or scrolled in the app counts, in any of its chats, so most results are estimates (see METRICS).
"use strict";
const { storedFields } = require("./sovereign-measures");
const TYPING_GAP = 2000, SCROLL_GAP = 750, SPAN = 60000, CLICK_TO_LINK = 3000; // ms. The watcher looks twice a second.
const LIMIT = 30 * 60 * 1000; // a message's own time ends here if nothing follows it
const BROWSERS = new Set(["safari", "google chrome", "arc", "firefox", "microsoft edge", "brave browser", "opera", "vivaldi", "chromium", "dia", "comet", "zen", "zen browser", "chatgpt atlas", "duckduckgo", "orion"]);

// write(record) saves one. line() takes what the watcher saw: { app, active, clicks, keys, keyAgo, scrolls, px, top }.
// "on" and "off" mark when somebody was watching; "on" has count 1 if copied text is read too.
function recorder(write) {
  let on = false, front = null, keys = null, scroll = null, lastClick = 0, lastLine = 0;
  const endKeys = () => { if (keys) write(keys); keys = null; }, endScroll = () => { if (scroll) write(scroll); scroll = null; };
  const endFront = (now) => { if (front && now > front.ts) write({ ...front, end: now }); front = null; };
  function line(m, isAI, now = Date.now(), text = false) {
    lastLine = now;
    if (!on) { on = true; write({ kind: "on", ts: now, app: "", count: text ? 1 : 0 }); }
    const app = String(m.app || ""), here = isAI && m.active !== false, was = front?.app;
    if (keys && (keys.app !== app || now - keys.end > TYPING_GAP)) endKeys();
    if (scroll && (scroll.app !== app || now - scroll.end > SCROLL_GAP)) endScroll();
    if (was && !isAI && BROWSERS.has(app.toLowerCase()) && (m.clicks > 0 || now - lastClick < CLICK_TO_LINK)) write({ kind: "link", ts: now, app: was });
    if (front && (!here || was !== app || now - front.ts >= SPAN)) endFront(now);
    if (here) front ??= { kind: "front", ts: now, app };
    if (!isAI) { lastClick = 0; return; }
    if (m.clicks > 0) { lastClick = now; write({ kind: "click", ts: now, app }); }
    if (m.keys > 0) {
      const at = now - Math.min(1000, Math.max(0, Number(m.keyAgo) * 1000 || 0));
      keys ??= { kind: "keys", ts: at, end: at, app, count: 0, lead: Math.min(Number(m.keys), 100) }; // lead: typed before the first look, so without a time
      keys.end = Math.max(keys.end, at); keys.count += Math.min(Number(m.keys), 100);
    }
    if (m.scrolls > 0) {
      scroll ??= { kind: "scroll", ts: now, end: now, app };
      scroll.end = now;
      if (Number.isFinite(m.px)) { // px: up is positive. jump: the furthest it got from where this movement began.
        const was = scroll.px ?? 0;
        scroll.jump = Math.max(scroll.jump ?? 0, Math.abs(was + (Number(m.top) || 0)), Math.abs(was + m.px));
        scroll.px = was + m.px;
      }
    }
  }
  // What is going on now and will only be written when it ends, so that an export made meanwhile has it too. The watcher speaks every 30 s at least.
  const going = (now = Date.now()) => [front && { ...front, end: Math.max(front.ts, Math.min(now, lastLine + 35000)) }, keys, scroll].filter(Boolean);
  return { line, going, stop(now = Date.now()) { endKeys(); endScroll(); endFront(now); lastClick = 0; if (on) { on = false; write({ kind: "off", ts: now, app: "" }); } } };
}

const KINDS = new Set(["on", "off", "front", "keys", "scroll", "click", "link", "copied", "draft"]);
const NUMBERS = ["px", "jump", "first", "typed", "typing_ms", "paste_last", "paste_total", "lead", "empty"], SHARES = ["share", "kept", "from"], FLAGS = ["code", "moved"];
function cleanInput(r) {
  if (!r || !KINDS.has(r.kind) || !Number.isFinite(r.ts) || typeof r.app !== "string") return null;
  return { kind: r.kind, ts: Math.round(r.ts), app: r.app, ...(Number.isFinite(r.end) ? { end: Math.round(r.end) } : {}), ...(Number.isFinite(r.count) ? { count: Math.round(r.count) } : {}),
    ...Object.fromEntries(NUMBERS.filter((k) => Number.isFinite(r[k])).map((k) => [k, Math.round(r[k])])),
    ...Object.fromEntries(SHARES.filter((k) => Number.isFinite(r[k])).map((k) => [k, Math.round(Math.max(0, Math.min(1, r[k])) * 1000) / 1000])),
    ...(Array.isArray(r.paste_at) ? { paste_at: r.paste_at.filter(Number.isFinite).slice(0, 100).map(Math.round) } : {}),
    ...Object.fromEntries(FLAGS.filter((k) => typeof r[k] === "boolean").map((k) => [k, r[k]])) };
}

// rows: one app's segments. input: that app's records. A row the watcher didn't see keeps its empty fields: empty means
// "not measured", never zero.
// The share of the reply that was copied. The same words copied twice count once; "from" says where a copy began.
function covered(taken) {
  let end = 0, sum = 0;
  for (const x of taken.filter((t) => t.from !== undefined).sort((a, b) => a.from - b.from)) { sum += Math.max(0, x.from + x.share - Math.max(x.from, end)); end = Math.max(end, x.from + x.share); }
  return Math.min(1, sum + taken.filter((t) => t.from === undefined).reduce((s, t) => s + t.share, 0));
}
function addInput(rows, input) {
  const of = (kind) => input.filter((r) => r.kind === kind).sort((a, b) => a.ts - b.ts);
  const spans = [];
  for (const { ts, end } of of("front")) { const last = spans.at(-1); if (last && ts - last.end < 1500) last.end = Math.max(last.end, end); else spans.push({ ts, end }); }
  const typed = of("keys"), scrolls = of("scroll"), clicks = of("click"), links = of("link");
  const copies = of("copied"), drafts = of("draft");
  // After an update the old server stops a few seconds after the new one has started, and its "off" would end the new one's watching.
  // A watcher always writes "on" first, so anything seen after an "off" without a new "on" means somebody was still watching.
  const acts = input.filter((r) => ["front", "keys", "scroll", "click", "link", "copied"].includes(r.kind)).map((r) => Math.max(r.ts, r.end ?? 0)).sort((a, b) => a - b);
  const shifts = input.filter((r) => r.kind === "on" || r.kind === "off").sort((a, b) => a.ts - b.ts)
    .filter((x, i, all) => { if (x.kind === "on") return true; const until = all.slice(i + 1).find((y) => y.kind === "on")?.ts ?? Infinity, at = acts.find((t) => t > x.ts + 1000); return !(at < until || until - x.ts < 1500); }); // or a gap as short as the ones the time in front bridges
  const state = (t) => shifts.findLast((x) => x.ts <= t), tookOver = (x) => x.kind === "on" && state(x.ts - 1)?.kind === "on" && spans.some((f) => f.ts < x.ts && f.end > x.ts); // a new server, while the old one was still watching
  const watched = (a, b) => state(a)?.kind === "on" && !shifts.some((x) => x.ts > a && x.ts <= b && !tookOver(x)); // all the way from a to b
  const inFront = (from, to) => spans.reduce((s, x) => s + Math.max(0, Math.min(to, x.end) - Math.max(from, x.ts)), 0);
  const sorted = [...rows].sort((a, b) => a.ts - b.ts);
  // Cursor is also an editor: keys pressed there aren't the message. Going to the message box takes a click, so the message
  // starts at the last click after which there are about as many keys as it has characters. With many more keys than that
  // (code), the last click before it was the one, and the rest was pasted.
  const writingFrom = (r, begin) => {
    const size = r.user_text_length, bursts = typed.filter((x) => x.ts > begin && x.ts <= r.ts);
    if (!size) return begin;
    let keys = 0, from = null;
    for (let i = bursts.length - 1; i >= 0; i--) {
      const more = keys + bursts[i].count;
      if (from !== null && more > size * 2 + 20) return from;
      keys = more;
      const click = clicks.findLast((c) => c.ts <= bursts[i].ts + 500 && c.ts > (bursts[i - 1]?.end ?? begin)); // the watcher looks twice a second
      if (click) { from = Math.min(click.ts, bursts[i].ts) - 1; if (keys >= size * 0.9) return from; }
    }
    return begin;
  };
  return sorted.map((r, i) => {
    const same = (x) => (x?.session_id === r.session_id ? x : null), before = same(sorted[i - 1]), next = same(sorted[i + 1]);
    const out = { ...r }, isCursor = r.site === "cursor", to = sorted[i + 1]?.ts ?? (r.response_end ?? r.ts) + LIMIT, begin = Math.max(sorted[i - 1]?.ts ?? 0, r.ts - LIMIT), start = isCursor ? writingFrom(r, begin) : begin;
    const within = (list, a, b) => list.filter((x) => x.ts > a && x.ts <= b), bursts0 = (a, b) => within(typed, a, b)[0]?.ts ?? a;

    // writing this message: from the message before it until it was sent
    if (inFront(start, r.ts) > 0) {
      const bursts = within(typed, start, r.ts), first = bursts[0]?.ts;
      out.typed_chars = bursts.reduce((s, x) => s + x.count - (x.lead ?? 0), 0);
      out.typing_s = bursts.reduce((s, x) => s + Math.min(x.end, r.ts) - x.ts, 0) / 1000;
      if (first) {
        out.edit_time = inFront(first, r.ts) / 1000;
        const ready = Math.max(before?.response_end ?? before?.ts ?? 0, spans.findLast((x) => x.ts <= first)?.ts ?? 0);
        if (ready && watched(ready, first)) out.idle_before_prompt = Math.max(0, first - ready);
        // a click followed by more typing. Arrow keys can't be seen from here, so without one it stays empty.
        if (within(clicks, first, r.ts).some((c) => bursts.some((b) => b.end > c.ts))) out.typing_cursor = true;
      } else if (watched(start, r.ts)) { // not one key: an answer that was clicked, or a dictated message
        out.edit_time = 0;
        // Pasting by mouse needs no key either. Where the message box is read, it would have been seen.
        if (!r.chat && (r.regenerate_count > 0 || drafts.some((x) => Math.abs(x.ts - r.ts) < 24 * 3600e3))) { out.typing_cursor = false; out.paste_length ??= 0; out.pasted_length ??= 0; }
      }
    }
    // Claude Code's message box, where there is one, knows better (hooks/draft.mjs)
    const d = r.chat ? undefined : drafts.filter((x) => Math.abs(x.ts - r.ts) < 5000 && !sorted.some((o) => o !== r && Math.abs(x.ts - o.ts) < Math.abs(x.ts - r.ts))).sort((a, b) => Math.abs(a.ts - r.ts) - Math.abs(b.ts - r.ts))[0];
    if (d) {
      out.typing_cursor = d.moved;
      out.typed_chars = d.typed; out.typing_s = d.typing_ms / 1000;
      const spent = inFront(d.first, r.ts);
      if (spent > 0 || !watched(d.first, r.ts)) out.edit_time = Math.max(0, (spent || Math.min(LIMIT, r.ts - d.first)) - (d.empty ?? 0)) / 1000; // nobody watching yet: from the first key until it was sent
      if (d.paste_total) { out.paste_length = d.paste_last; out.pasted_length = Math.max(d.paste_total, r.pasted_length ?? 0); out.pasted_retention = d.kept; } else { out.paste_length ??= 0; out.pasted_length ??= 0; }
    }

    // The first message of a new Claude Code session is typed before the session's process, and with it the reader of the message box, has started.
    const guess = isCursor ? true : r.chat ? !!r.words : r.site === "claude" && !d && r.followup_flag === false;
    // Cursor shares nothing about its message box either.
    // A Claude chat, Cursor, or such a first message: more words than keys means that the rest was pasted (or dictated). A few more can be the app completing a word.
    if (guess && r.user_text_length !== undefined && out.edit_time !== undefined && watched(bursts0(start, r.ts), r.ts)) {
      const extra = r.user_text_length - within(typed, start, r.ts).reduce((s, x) => s + x.count, 0), pasted = extra > Math.max(5, r.user_text_length / 10) ? extra : 0;
      const again = r.regenerate_count > 0 && !out.typed_chars; // the same message sent again: nothing was typed or pasted
      out.paste_length = Math.max(r.paste_length ?? 0, again ? 0 : pasted); out.pasted_length = Math.max(r.pasted_length ?? 0, again ? 0 : pasted);
    }
    if (r.chat && r.regenerate_count > 0 && out.typed_chars > 0) out.regenerate_count = 0; // the same words, but typed again
    // Estimates, as a chat's message box can't be read: no click before more typing means that the cursor stayed at the end (arrow keys
    // can't be seen), and then a pasted text was left as it was.
    if ((r.chat || guess) && out.edit_time !== undefined && watched(bursts0(start, r.ts), r.ts)) out.typing_cursor ??= false;
    if ((r.chat || guess) && out.pasted_length > 0 && out.typing_cursor === false) out.pasted_retention ??= 1;

    if (shifts.some((x) => x.ts > start && x.ts <= to && !tookOver(x))) out.unwatched = true; // the app was closed, or had just been opened

    if (!d && !r.chat && out.paste_length === undefined && out.edit_time > 0 && drafts.some((x) => Math.abs(x.ts - r.ts) < 24 * 3600e3)) out.unboxed = true; // typed somewhere else, such as in the box for editing an earlier message

    // after it was sent: until the next message
    const seen = inFront(r.ts, to);
    if (seen > 0) {
      out.visible_s = seen / 1000;
      // The session goes on until the app was last in front, also with a visit to another app in between, but not over a break.
      let here = r.last_ts ?? r.ts;
      for (const x of spans) if (x.end > here && x.ts < to && x.ts - here <= LIMIT) here = Math.min(to, x.end);
      out.last_ts = here;
      if (sorted[i + 1] && !next) out.visible_s = inFront(r.ts, here) / 1000; // after a break, writing the next message isn't part of this session
      const until = Math.min(to, spans.findLast((x) => x.ts < to).end);
      out.scroll_per_minute = within(scrolls, r.ts, to).length / (Math.max(10000, until - r.ts) / 60000);
    }
    const rolled = within(scrolls, r.ts, to).filter((x) => x.jump !== undefined);
    if (rolled.length) out.jump_size = Math.max(...rolled.map((x) => x.jump));
    else if (seen > 0 && watched(r.ts, r.response_end ?? r.ts) && !within(scrolls, r.ts, to).length) out.jump_size = 0;
    if (r.response_end && inFront(r.response_end, to) > 0) {
      // A guess: the chat is at its end when a message is sent and follows the reply, so what counts is whether scrolling
      // up was undone. Pixels above the end, never below zero.
      const blind = within(scrolls, r.ts, to).find((x) => x.px === undefined)?.ts ?? Infinity; // a scroll without a distance: only what came before it is known
      if (watched(r.ts, r.response_end) && blind > r.response_end) {
        let above = 0, reached = false;
        for (const x of rolled.filter((x) => x.ts <= r.response_end)) above = Math.max(0, above + x.px);
        reached = above < 8;
        for (const x of rolled.filter((x) => x.ts > r.response_end && x.ts < blind)) { above = Math.max(0, above + x.px); reached ||= above < 8; }
        if (blind === Infinity || (reached && rolled.length)) out.scrolled_to_end = reached;
      }
      const acts = [typed, scrolls, clicks].flatMap((l) => within(l, r.response_end, to)).map((x) => x.ts);
      if (acts.length && watched(r.response_end, Math.min(...acts))) out.latency_to_first_action = Math.min(...acts) - r.response_end;
      const stop = within(typed, r.response_end, to)[0]?.ts ?? next?.ts;
      const read = stop ? inFront(r.response_end, stop) / 1000 : 0;
      if (read >= 1 && watched(r.response_end, stop)) out.read_s = read; // less than a second is nobody reading, or a message typed in advance
      const taken = within(copies, r.response_end, to).filter((x) => !isCursor || x.share !== 0); // Cursor: code copied in the editor isn't from the chat
      if (taken.length || (state(r.response_end)?.kind === "on" && state(r.response_end).count)) {
        out.copy_length = taken.reduce((s, x) => s + x.count, 0);
        if (!r.chat || !taken.length) out.is_code_block_copy = taken.some((x) => x.code);
        else if (["text", "code"].includes(r.output_modality)) out.is_code_block_copy = r.output_modality === "code"; // a reply with both: it can't be told
        // a chat in the cloud: its reply isn't on this computer to compare with, so what was copied counts as part of it
        if (r.chat && r.ai_text_length) out.copied_here = Math.min(r.ai_text_length, out.copy_length);
        else if (r.ai_text_length && taken.every((x) => x.share !== undefined)) out.copied_here = covered(taken) * r.ai_text_length;
      }
      if (r.link_present !== undefined) {
        const opened = r.link_present ? within(links, r.response_end, to) : [];
        out.link_opened = opened.length > 0;
        if (opened.length) out.tab_time_spent = opened.reduce((s, x) => s + Math.max(0, (spans.find((f) => f.ts > x.ts)?.ts ?? x.ts) - x.ts), 0) / 1000;
      }
    }
    return { ...(r.key ? { key: r.key } : {}), ...storedFields(out) }; // checked and rounded like everything else
  });
}
module.exports = { recorder, cleanInput, addInput };
