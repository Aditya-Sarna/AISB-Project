// Random conversations for tests/doubts.js (SEED=<seed>): three messages each, written, pasted, edited, copied from and
// left at random. The right answers are worked out here from what was done, without any of Sovereign's own code.
"use strict";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const generator = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const TYPED = "why does this plan fail please tell NASA about it WOW ok? really?! no! AND then so what UNESCO said hmm".split(" ");
const PASTED = "river stone cloud lamp forest violin copper meadow harbor candle ribbon tunnel orchid saddle magnet pepper walnut anchor".split(" ");
const REPLY = "Here is what the report shows and how each part fits together with some more words for a longer line of text".split(" ");
function mostIn(times, ms) { // null: too close to call
  let most = 0;
  for (const a of times) for (const b of times) if (Math.abs(b - a - ms) < 400) return null;
  for (const a of times) most = Math.max(most, times.filter((b) => b >= a && b - a <= ms).length);
  return most;
}
const about = (is, within) => ({ is, within });

module.exports = (seed, conversations) => Array.from({ length: conversations }, (_, c) => ({
  metric: "random", why: `seed ${seed}, conversation ${c + 1}`,
  act: async (t) => {
    const R = generator(seed * 1000 + c), int = (a, b) => a + Math.floor(R() * (b - a + 1)), chance = (p) => R() < p, words = (from, n) => Array.from({ length: n }, () => from[int(0, from.length - 1)]).join(" ");
    const each = [];
    await t.leave(); await sleep(100); await t.back2(); // whether the test browser's page starts with the focus differs from time to time
    let ready = Date.now(), before = null; // before: what is known of the message before this one
    await t.js(`(()=>{const s=document.createElement("style");s.textContent="#box{max-height:46px;overflow:auto}";document.head.append(s)})()`); // the Send button stays in view
    await sleep(int(100, 1200));
    for (let m = 0; m < 3; m++) {
      const w = {}, doc = [], keys = [], pastes = [];
      let caret = 0, first = 0, draftAway = 0, moved = false, kept = 1, trimmed = false, lastTyped = 0;
      const act = (at) => { first ||= at; if (before) { before.act ??= at; before.read ??= at; } };
      const put = (s) => { const g = [...s]; doc.splice(caret, 0, ...g); caret += g.length; };
      const type = async (s) => { const at = await t.type(s, int(50, 110)); act(at[0]); at.forEach((a) => keys.push([a, 1])); put(s); lastTyped = s.length; };
      const leave = async (ms) => { const a = Date.now(); await t.leave(); await sleep(ms); await t.back2(); const b = Date.now(); if (before) { before.switches.push(a); before.away += (b - a) / 1000; if (!before.read) before.readAway += (b - a) / 1000; } if (first) { draftAway += (b - a) / 1000; keys.push(null); } else ready = Math.max(ready, b); await sleep(200); return (b - a) / 1000; }; // nobody leaves again within milliseconds; the browser does say so, see leaving.js
      if (chance(0.2)) { await t.js("chip()"); w.has_attachment = true; } else w.has_attachment = false;
      const starts = R();
      if (starts < 0.15) { const a = Date.now(); await t.insert("spoken words "); act(a); put("spoken words "); }
      const ops = int(2, 5);
      for (let i = 0; i < ops; i++) {
        const k = R();
        if (k < 0.4) await type((doc.length ? " " : "") + words(TYPED, int(1, 3)));
        else if (k < 0.62 && !trimmed) {
          const text = (doc.length ? " " : "") + words(PASTED, int(3, 25)) + (chance(0.3) ? "\nnext line of it" : ""), a = Date.now();
          await t.key("v", 86, { modifiers: 4 }); await t.paste(text); act(a); put(text); pastes.push([text.length, a]);
          if (pastes.length === 1 && !text.includes("\n") && chance(0.35)) { // some words of it are taken out again
            const list = text.trim().split(" "), off = int(1, list.length - 2), n = list.slice(-off).join(" ").length + 1;
            for (let j = 0; j < n; j++) { keys.push([Date.now(), 0]); await t.back(); doc.splice(--caret, 1); await sleep(12); }
            kept = (list.length - off) / list.length; trimmed = true;
          }
          lastTyped = 0;
        } else if (k < 0.7) { const x = doc.length ? " 👍" : "👍"; await t.insert(x); act(Date.now() - 80); put(x); lastTyped = 0; }
        else if (k < 0.8 && lastTyped >= 4) { for (let j = int(1, 3); j; j--) { keys.push([Date.now(), 0]); await t.back(); doc.splice(--caret, 1); await sleep(60); } lastTyped = 0; }
        else if (k < 0.88 && lastTyped >= 4) {
          for (let j = 0; j < 2; j++) { await t.key("ArrowLeft", 37, { commands: ["moveLeft"] }); caret--; await sleep(40); }
          await type("z"); moved = true; await t.key("End", 35, { commands: ["moveToEndOfDocument"] }); caret = doc.length; await sleep(40); lastTyped = 0;
        } else if (k < 0.94) await leave(int(500, 2600));
        else await sleep(int(200, 1500));
      }
      await type(`${doc.length ? " " : ""}${"abcdefgh"[int(0, 7)]}${c}x${m}`);
      // ---- the reply it will get
      const blocks = [], html = [];
      for (let i = int(1, 4); i; i--) {
        const k = R(), s = words(REPLY, int(3, 40));
        if (k < 0.55) { blocks.push({ text: s, kind: "text" }); html.push(`<p>${s}</p>`); }
        else if (k < 0.7) { const l = [words(REPLY, 3), words(REPLY, 5)]; blocks.push({ text: l.join(""), kind: "text", split: true }); html.push(`<ul>\n  <li>${l[0]}</li>\n  <li><b>${l[1]}</b></li>\n</ul>`); }
        else if (k < 0.85) { const s2 = "let total = 1;\nreturn total;"; blocks.push({ text: s2, kind: "code" }); html.push(`<pre><div class="h">js<button aria-label="Copy code">Copy code</button></div><code>${s2}\n</code></pre>`); }
        else { blocks.push({ text: "See the source for more.", kind: "text", split: true, link: true }); html.push(`<p>See <a class="out${m}" href="https://example.com/${i}" target="_blank">the source</a> for more.</p>`); }
      }
      const stop = chance(0.15), steps = html.map((h, i) => [i ? int(100, 900) : int(100, 1200), h]);
      if (stop) steps.push([9000, "<p>never seen</p>"]);
      t.steps(steps); await t.js(`window.steps=${JSON.stringify(steps)}`);
      await sleep(int(0, 700));
      const n = await t.js("truth.length");
      if (chance(0.5)) await t.enter(); else await t.send(false);
      for (let i = 0; i < 40 && (await t.js("truth.length")) === n; i++) await sleep(50);
      if ((await t.js("truth.length")) === n) throw new Error("the test itself went wrong: not sent; " + await t.js(`JSON.stringify([writing, document.activeElement.id||document.activeElement.tagName, box.innerHTML.slice(0,200), document.elementFromPoint(document.querySelector("#send").getBoundingClientRect().x+5,document.querySelector("#send").getBoundingClientRect().y+5)?.outerHTML.slice(0,80)])`));
      if (stop) { await t.written(steps.length - 1); await sleep(500); await t.c.click("#stop"); }
      await t.done(); await sleep(1900);
      const said = await t.truth(), text = doc.join("");
      if (said.text !== text) throw new Error(`the test itself went wrong: page has ${JSON.stringify(said.text)}, expected ${JSON.stringify(text)}`);
      // ---- what is known about the message
      const noLinks = text, caps = Math.max(0, ...text.split(/[^A-Z]/).map((x) => x.length)), count = (ch) => [...noLinks].filter((x) => x === ch).length;
      let typedN = 0, typedS = 0, close = false;
      keys.forEach((k, i) => { const p = keys[i - 1]; if (!k || !p) return; const gap = k[0] - p[0]; if (Math.abs(gap - 2000) < 200) close = true; if (gap < 2000) { typedN += k[1]; typedS += gap / 1000; } });
      Object.assign(w, {
        user_text_length: doc.length, caps_count_row: caps, q_mark_count: count("?"), excl_mark_count: count("!"), typing_cursor: moved, followup_flag: m > 0, user_message_count: m + 1,
        paste_length: pastes.at(-1)?.[0] ?? 0, pasted_length: pastes.reduce((a, [l]) => a + l, 0),
        edit_time: about((said.sent - first) / 1000 - draftAway, 0.4), idle_before_prompt: about(Math.max(0, first - ready), 400),
        ai_text_length: blocks.reduce((a, b) => a + b.text.length, 0), generation_stopped: stop, generation_time: about((said.last - said.sent) / 1000, 0.35), regenerate_count: 0, ai_message_count: m + 1,
        output_modality: new Set(blocks.map((b) => b.kind)).size > 1 ? "mixed" : blocks[0].kind, link_present: blocks.some((b) => b.link), scrolled_to_end: true,
      });
      if (!close) w.type_speed_actual = about(typedN / typedS, Math.max(0.6, (typedN / typedS) * 0.08));
      if (pastes.length === 1) { w.pasted_retention = kept < 0.0999 ? null : about(kept, 0.002); if (kept < 0.0999) w.paste_length = w.pasted_length = 0; } else w.pasted_retention = pastes.length ? about(1, 0.002) : null;
      each.push(w);
      if (before) finish(before, said.sent);
      // ---- what is done with it
      ready = said.last;
      const b = before = { w, sent: said.sent, last: said.last, first: said.first, length: w.ai_text_length, away: 0, readAway: 0, switches: [], clips: [], parts: new Set(), copied: 0, code: false, act: undefined, read: undefined, opened: false, linkS: 0 };
      await sleep(int(0, 1500));
      for (let i = int(0, 4); i; i--) {
        const k = R(), can = blocks.map((x, j) => [x, j]).filter(([x]) => !x.split);
        if (k < 0.5 && can.length) {
          const [x, j] = can[int(0, can.length - 1)], from = int(0, x.text.length - 3), to = int(from + 2, x.text.length - 1);
          await t.js(`(()=>{const n=[...document.querySelectorAll(".new")].at(-1).children[${j}],q=(n.querySelector("code")??n).firstChild,r=document.createRange();r.setStart(q,${from});r.setEnd(q,${to});const s=getSelection();s.removeAllRanges();s.addRange(r)})()`);
          const a = Date.now(); await t.copy(); b.act ??= a; b.read ??= a; b.clips.push(a); b.copied += to - from; for (let p = from; p < to; p++) b.parts.add(`${j}:${p}`); if (x.kind === "code") b.code = true;
          await sleep(int(650, 1500)); await t.js("document.activeElement.blur()"); // writing starts with the cursor in the box again
        } else if (k < 0.7) { const a = Date.now(); await t.leave(); await sleep(int(400, 3000)); await t.back2(); const e = Date.now(); b.switches.push(a); b.away += (e - a) / 1000; if (!b.read) b.readAway += (e - a) / 1000; ready = e; await sleep(200); }
        else if (k < 0.85 && w.link_present && !b.opened) {
          const a = Date.now(); await t.middle(`.out${m}`); b.act ??= a; b.opened = true; await sleep(200);
          const l = Date.now(); await t.leave(); await sleep(int(500, 2500)); await t.back2(); const e = Date.now(); b.switches.push(l); b.away += (e - l) / 1000; b.linkS = (e - l) / 1000; if (!b.read) b.readAway += (e - l) / 1000; ready = e; await sleep(200);
        } else await sleep(int(300, 2500));
      }
    }
    finish(before, null);
    await sleep(200);
    return { rows: 3, each };
  },
}));
function finish(b, next) { // everything about a reply is known once the next message is sent
  const w = b.w;
  w.copy_length = b.copied; w.copy_rate = about(b.parts.size / b.length, 0.011); w.is_code_block_copy = b.code; w.link_opened = b.opened;
  w.tab_time_spent = b.opened ? about(b.linkS, 0.5) : null;
  w.latency_to_first_action = b.act ? about(b.act - b.last, 350) : null;
  for (const [k, list, ms] of [["tab_switch_per_ten", b.switches, 1e4], ["copy_per_ten", b.clips, 1e4], ["copy_per_sixty", b.clips, 6e4]]) { const n = mostIn(list, ms); if (n !== null) w[k] = n; }
  if (b.read) { const s = (b.read - b.first) / 1000 - b.readAway; w.implied_reading_rate = about(b.length / s, b.length / Math.max(0.2, s - 0.35) - b.length / s + 0.5); } else w.implied_reading_rate = null;
  if (next) { w.response_to_next_prompt = about((next - b.last) / 1000, 0.35); w.total_time_own = about((next - b.sent) / 1000 - b.away, 1.3); }
}
