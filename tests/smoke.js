// A smoke test of every metric the pilot prints, one by one: real key presses, clicks, scrolling and tabs in Chromium, on
// stand-ins built like the three sites (rich editor, own scrolling panel, buttons outside the reply). SITE=claude node tests/smoke.js
// Without SITE it runs the three at the same time. Built from what we know of the sites' pages, not from the signed-in sites.
"use strict";
if (!process.env.SITE) {
  const { spawn } = require("child_process");
  Promise.all(["chatgpt", "claude", "gemini"].map((SITE) => new Promise((done) => {
    let out = ""; const p = spawn(process.execPath, [__filename], { env: { ...process.env, SITE } });
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); p.on("exit", (code) => { process.stdout.write(out); done(code); });
  }))).then((codes) => { process.exitCode = codes.some(Boolean) ? 1 : 0; });
  return;
}
process.env.PILOT = "1";
const { ROOT, check: ok } = require("./helpers");
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const { work, launch, sleep, until, chat } = require("./chromium");
const SITE = process.env.SITE, ext = path.join(work, "ext");
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");

const KIT = { // how each site writes its message box, buttons and replies
  chatgpt: {
    url: "https://chatgpt.com/", chat: "/c/abc-123", box: `<form><div id="prompt-textarea" class="ProseMirror" role="textbox" contenteditable="true"><p><br></p></div><input type="file" id="file"><span id="act"></span></form>`,
    send: `<button type="button" id="go" data-testid="send-button" aria-label="Send prompt"></button>`, stop: `<button type="button" id="halt" data-testid="stop-button" aria-label="Stop streaming"></button>`,
    user: (t) => `<article data-turn="user"><h5>You said:</h5><div data-message-author-role="user" data-message-id="u$ID">${t}</div><button aria-label="Copy"></button></article>`,
    reply: `<article data-turn="assistant"><h6>ChatGPT said:</h6><div data-message-author-role="assistant" data-message-id="a$ID"><div class="markdown body"></div></div><div><button class="whole" aria-label="Copy" data-testid="copy-turn-action-button"></button><button class="menu" aria-label="Switch model"></button></div></article>`,
    body: ".body", code: (c) => `<pre><div><div>html</div><div><button class="copy-code" aria-label="Copy">Copy code</button></div><div><code>${c}</code></div></div></pre>`, again: "menu",
  },
  claude: {
    url: "https://claude.ai/new", chat: "/chat/abc-123", box: `<fieldset><div class="ProseMirror" role="textbox" contenteditable="true"><p><br></p></div><input type="file" id="file"><span id="act"></span></fieldset>`,
    send: `<button type="button" id="go" aria-label="Send message"></button>`, stop: `<button type="button" id="halt" aria-label="Stop response"></button>`,
    user: (t) => `<div><div data-testid="user-message">${t}</div><button aria-label="Copy" data-testid="action-bar-copy"></button></div>`,
    reply: `<div class="group"><div data-is-streaming="true"><div class="font-claude-message body"></div></div><div><button class="whole" aria-label="Copy" data-testid="action-bar-copy"></button><button class="again" aria-label="Retry"></button></div></div>`,
    body: ".body", code: (c) => `<div class="relative group/copy"><div><button class="copy-code" aria-label="Copy to clipboard"></button></div><div>html</div><div class="overflow-x-auto"><pre><code>${c}</code></pre></div></div>`, again: "button",
  },
  gemini: {
    url: "https://gemini.google.com/app", chat: "/app/abc123", box: `<input-container><rich-textarea><div class="ql-editor" role="textbox" contenteditable="true"><p><br></p></div></rich-textarea><div id="previews"></div><span id="act"></span></input-container>`,
    send: `<button id="go" class="send-button submit" aria-label="Send message"><mat-icon>send</mat-icon></button>`, stop: `<button id="halt" class="send-button stop" aria-label="Stop response"><mat-icon>stop</mat-icon></button>`,
    user: (t) => `<user-query><p>${t}</p><button aria-label="Copy prompt"></button></user-query>`,
    reply: `<model-response><div class="response-container"><message-content><div class="markdown body"></div></message-content><div><button class="again" aria-label="Redo"><mat-icon>refresh</mat-icon></button><button class="whole" aria-label="Copy" data-test-id="copy-button"><mat-icon>content_copy</mat-icon></button></div></div></model-response>`,
    body: ".body", code: (c) => `<code-block><div class="code-block"><div class="code-block-decoration header-formatted"><span>HTML</span><div class="buttons"><button class="copy-code" aria-label="Copy code"><mat-icon>content_copy</mat-icon></button></div></div><div class="formatted-code-block-internal-container"><pre><code data-test-id="code-content">${c}</code></pre></div></div></code-block>`, again: "button",
  },
}[SITE];
const PAGE = `<!doctype html><style>body{margin:0}#panel{height:80vh;overflow:auto}#panel p{margin:12px}button{min-width:30px;min-height:20px}[contenteditable]{min-height:40px;border:1px solid}</style><div id="panel"></div><div id="menu"></div>${KIT.box}
<script>
const KIT = ${JSON.stringify({ ...KIT, user: KIT.user("$TEXT"), code: undefined })}, panel = document.querySelector("#panel"), box = document.querySelector("[contenteditable]"), act = document.querySelector("#act");
let n = 0, timer; const log = window.log = []; window.plan = [];
const idle = () => { act.innerHTML = KIT.send; act.firstChild.onclick = submit; };
function finish() { clearInterval(timer); idle(); log.at(-1).done = Date.now(); }
function answer() {
  const parts = window.plan.shift() ?? ["<p>ok</p>"]; let i = 0;
  panel.insertAdjacentHTML("beforeend", KIT.reply.replaceAll("$ID", n++)); const turn = panel.lastElementChild, body = turn.querySelector(KIT.body);
  const again = turn.querySelector(".again"), menu = turn.querySelector(".menu"), redo = () => { log.at(-1).again = Date.now(); turn.remove(); answer(); };
  if (again) again.onclick = redo;
  if (menu) menu.onclick = () => { const m = document.querySelector("#menu"); m.innerHTML = '<div role="menuitem" class="again" tabindex="0">Try again</div>'; m.firstChild.onclick = () => { m.innerHTML = ""; redo(); }; };
  act.innerHTML = KIT.stop; act.firstChild.onclick = finish;
  timer = setInterval(() => { if (i < parts.length) { log.at(-1).first ??= Date.now(); body.insertAdjacentHTML("beforeend", parts[i++]); log.at(-1).last = Date.now(); } else finish(); }, 200);
}
function submit() {
  const text = box.innerText.trim(); if (!text) return;
  log.push({ text, sent: Date.now() }); box.innerHTML = "<p><br></p>"; document.querySelector("#previews")?.replaceChildren();
  panel.insertAdjacentHTML("beforeend", KIT.user.replaceAll("$TEXT", text.replaceAll("<", "&lt;")).replaceAll("$ID", n)); history.pushState({}, "", KIT.chat);
  setTimeout(answer, 150);
}
box.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }); idle();
</script>`;

(async () => {
  fs.cpSync(path.join(ROOT, "extension"), ext, { recursive: true });
  const load = (f) => import(pathToFileURL(path.join(ROOT, "extension", "lib", f)));
  const M = await load("measures.js"), { PRINTED } = await load("pdf.js");
  const b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`); await sleep(400);
  const stored = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  const tested = new Set();
  const is = (metric, got, want, note = "") => { tested.add(metric); const good = typeof want === "function" ? want(got) : got === want; ok(`${SITE} ${metric}${note ? ` (${note})` : ""} = ${JSON.stringify(got)}`, good, `expected ${typeof want === "function" ? want.says ?? "another value" : JSON.stringify(want)}`); };
  const near = (x, by) => Object.assign((v) => typeof v === "number" && Math.abs(v - x) <= by, { says: `${Math.round(x * 1000) / 1000} ± ${by}` });

  // ---------- times, sessions and points: messages with chosen times, sent to the worker ----------
  const day = new Date(); day.setDate(day.getDate() - 1); const at = (h, m = 0) => new Date(day).setHours(h, m, 0, 0);
  const put = (ts, page = {}, text = "x".repeat(50)) => dash.js(`chrome.runtime.sendMessage(${JSON.stringify({ type: "prompt", site: SITE, text, ts, firstResort: false, segment: { key: require("crypto").randomUUID(), page } })})`);
  await put(at(2)); await put(at(2, 20)); await put(at(2, 45)); await put(at(3, 5), { regenerate_count: 2 });
  const quietPage = (ts) => ({ response_end: ts + 10000, last_ts: ts + 10000, ai_text_length: 1000 }), cases = [
    ["fast_copy", { copy_length: 100, copied_here: 100, read_s: 10 }, 2], ["bulk_copy", { copied_here: 900 }, 1], ["link_unchecked", { link_present: true, link_opened: false, copy_length: 5 }, 1],
    ["pasted_unchanged", { pasted_length: 40, pasted_retention: 1 }, 1], ["regenerated", { regenerate_count: 2 }, 1], ["link_checked", { link_present: true, link_opened: true }, -2], ["read_to_end", { scrolled_to_end: true }, -1], ["edited_prompt", { edit_time: 70 }, -1],
  ];
  for (const [i, [, page]] of cases.entries()) await put(at(10, 2 * i), { ...quietPage(at(10, 2 * i)), ...page });
  const q = at(10, 2 * cases.length); await put(q, quietPage(q)); await put(q + 20000); await put(q + 60000); // the next message comes 10 s after the reply; before, it was 110 s
  const old = M.deriveRows(await stored()), [n1, , , n4] = old, fresh = old.slice(4);
  is("is_late_night", n1.is_late_night, true, "2 am"); is("is_late_night", fresh[0].is_late_night, false, "10 am");
  is("session_id", [n1, n4, fresh[0]].map((r) => r.session_id).join(), "1,1,2", "a new one after 30 quiet minutes");
  is("segment_id", old.map((r) => r.segment_id).join(), old.map((_, i) => i + 1).join());
  is("first_message_time", fresh.at(-1).first_message_time, new Date(at(10)).toISOString());
  is("UTC_time", n4.UTC_time, new Date(at(3, 5)).toISOString());
  is("local_day", n1.local_day, `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")} ${day.toLocaleDateString("en", { weekday: "short" })}`);
  is("local_time_zone", n1.local_time_zone, Intl.DateTimeFormat().resolvedOptions().timeZone);
  is("session_length", n4.session_length, 65 * 60, "65 minutes"); is("break_timer_due", n4.break_timer_due, true, "after 65 minutes"); is("break_timer_due", n1.break_timer_due, false, "at the start");
  for (const [i, [name, , points]] of cases.entries()) { is("indicator_fired", Object.entries(fresh[i].indicator_fired).filter(([, v]) => v).map(([k]) => k).join(), name, name); is("segment_points", fresh[i].segment_points, points, name); }
  is("indicator_fired", Object.entries(fresh[cases.length].indicator_fired).filter(([, v]) => v).map(([k]) => k).join(), "quick_reprompt", "quick_reprompt"); is("indicator_fired", n1.indicator_fired.late_night, true, "late_night");
  is("S", fresh[4].S, 2 + 1 + 1 + 1 + 1, "sum of points so far"); is("S", fresh.at(-1).S, 1, "11 messages: the first one's 2 points no longer count");
  is("window_size_N", n1.window_size_N, 10); is("threshold_T", n1.threshold_T, 8); is("nudge_gap_min", n1.nudge_gap_min, 120);
  for (const k of ["tip_shown", "overreliance_nudge_shown"]) is(k, n1[k], false, "no nudges in the pilot");
  for (const k of ["nudge_type", "nudge_response", "last_ntf_time"]) is(k, n1[k], null, "no nudges in the pilot");
  const skip = old.length;

  // ---------- a real conversation ----------
  const c = await chat(b, KIT.url, PAGE); await c.s("Page.bringToFront"); await sleep(500);
  const box = "[contenteditable]", press = async (text) => { for (const ch of text) { await c.s("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await c.s("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); await sleep(50); } };
  const enter = () => c.key("Enter", 13), log = () => c.js(`window.log`), rows = async () => (await stored()).slice(skip), now = () => c.js(`Date.now()`);
  const plan = (...replies) => c.js(`window.plan.push(...${JSON.stringify(replies)})`), last = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].at(-1)`;
  const tap = async (sel) => { await c.js(`document.querySelectorAll(".now").forEach(x=>x.classList.remove("now"));${last(sel)}.classList.add("now");document.querySelector(".now").scrollIntoView({block:"center"})`); await sleep(600); await c.click(".now"); };
  const wheel = async (dy) => { const from = await c.js(`document.querySelector("#panel").scrollTop`); await c.s("Input.dispatchMouseEvent", { type: "mouseWheel", x: 100, y: 100, deltaX: 0, deltaY: dy }); await sleep(700); return Math.abs(await c.js(`document.querySelector("#panel").scrollTop`) - from); };
  const done = (i) => until(async () => (await rows())[i]?.response_end && (await log())[i].done, `reply ${i + 1}`), paste = async (text) => { await c.js(`(()=>{const d=new DataTransfer();d.setData("text/plain",${JSON.stringify(text)});document.querySelector("${box}").dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))})()`); };
  const CODE = "&lt;b&gt;hello&lt;/b&gt; ".repeat(5).trim(), codeLength = "<b>hello</b> ".repeat(5).trim().length, prose = `<p>${"word ".repeat(100)}</p><p style="height:500px"></p>`;

  // 1: typed, moved the cursor, sent with the button; a long reply with code and a link
  await plan(["<p>Start.</p>", prose, prose, KIT.code(CODE), prose, `<p><a id="out" href="https://example.com/x" target="_blank">source</a></p>`]);
  await c.click(box); const opened = await c.js("performance.timeOrigin+performance.getEntriesByType('navigation')[0].domInteractive"); await sleep(700);
  const typed = "Is this OK? HELLO world!!", key1 = await now(); await press(typed); const key2 = await now(); await c.key("ArrowLeft", 37); await sleep(400); await tap("#go");
  await done(0); await sleep(600); const act1 = await now(), jump1 = await wheel(300);
  await tap(".copy-code"); const copied = await now(); await sleep(700);
  await tap("#out"); await sleep(1500); await c.s("Page.bringToFront"); const backAt = await now(); await sleep(400);
  const jump2 = await wheel(9000);
  // 2: two pastes, one of them edited, a file, sent with Enter; stopped, then asked again; a picture
  await plan([prose, prose, prose, prose, prose, prose, prose, prose], [`<img width="200" height="200" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'/%3E">`]);
  await c.click(box); await sleep(900); const P1 = "one two three four five six seven eight nine ten", P2 = "red green blue white black";
  const paste1 = await now(); await paste(P1); await c.s("Input.insertText", { text: P1.replace("ten", "TEN") + " " }); await paste(P2); await c.s("Input.insertText", { text: P2 }); await sleep(300);
  if (SITE === "gemini") await c.js(`(()=>{const i=document.createElement("input");i.type="file";const d=new DataTransfer();d.items.add(new File(["x"],"a.txt"));i.files=d.files;i.dispatchEvent(new Event("change",{bubbles:true}));document.querySelector("#previews").innerHTML='<button aria-label="Remove file a.txt"></button>'})()`); // its file picker isn't on the page
  else await c.js(`(()=>{const i=document.querySelector("#file"),d=new DataTransfer();d.items.add(new File(["x"],"a.txt"));i.files=d.files;i.dispatchEvent(new Event("change",{bubbles:true}))})()`);
  await enter(); await sleep(900); await tap("#halt"); await sleep(2200);
  if (KIT.again === "menu") { await tap(".menu"); await sleep(200); } await tap(".again"); await sleep(2600);
  // 3: only code; the whole reply copied twice, and once more after 10 s; my own message copied too
  await plan([KIT.code(CODE)]); await c.click(box); await press("code please"); await enter(); await done(2);
  await tap(".whole"); await sleep(700); await tap(".whole"); await sleep(10300); await tap(".whole"); await sleep(700);
  await c.js(`${last({ chatgpt: "[data-turn=user] button", claude: "[data-testid=user-message] + button", gemini: "user-query button" }[SITE])}.classList.add("mine")`); await c.click(".mine"); await sleep(600);
  // 4: words only
  await plan(["<p>Just words here.</p>"]); await c.click(box); await press("thanks a lot"); await enter(); await done(3); await sleep(300);

  const looked = await now(), L = await log(), derived = M.deriveRows(await stored()).slice(skip), [r1, r2, r3, r4] = derived;
  is("site", r1.site, SITE); is("user_message_count", derived.map((r) => r.user_message_count).join(), "1,2,3,4"); is("ai_message_count", derived.map((r) => r.ai_message_count).join(), "1,2,3,4");
  is("caps_count_row", r1.caps_count_row, 5, "HELLO"); is("q_mark_count", r1.q_mark_count, 1); is("excl_mark_count", r1.excl_mark_count, 2); is("user_text_length", r1.user_text_length, typed.length);
  is("typing_cursor", r1.typing_cursor, false, "an arrow key, but nothing changed there"); is("typing_cursor", r3.typing_cursor, false, "just typed");
  const speed = (typed.length - 1) / ((key2 - key1 - 50) / 1000); is("type_speed_actual", r1.type_speed_actual, near(speed, speed * 0.2)); is("type_speed_general", r3.type_speed_general, near(speed, speed * 0.3));
  is("edit_time", r1.edit_time, near((L[0].sent - key1) / 1000, 0.3)); is("idle_before_prompt", r1.idle_before_prompt, near(key1 - opened, 300), "since the page opened"); is("idle_before_prompt", r2.idle_before_prompt, near(paste1 - backAt, 400), "since coming back from the link, not since clicking in the box");
  is("followup_flag", r1.followup_flag, false, "first"); is("followup_flag", r2.followup_flag, true, "second");
  is("paste_length", r1.paste_length, 0, "no paste"); is("paste_length", r2.paste_length, P2.length, "the last one"); is("pasted_length", r2.pasted_length, P1.length + P2.length, "both"); is("pasted_retention", r2.pasted_retention, near((0.9 * P1.length + P2.length) / (P1.length + P2.length), 0.002), "one word of ten changed");
  is("has_attachment", r1.has_attachment, false); is("has_attachment", r2.has_attachment, true, "a file"); is("has_attachment", r3.has_attachment, false, "gone again");
  const bodies = await c.js(`[...document.querySelectorAll(".body")].map((x) => { const y = x.cloneNode(true); y.querySelectorAll("button").forEach((z) => z.remove()); return y.textContent.trim().replace(/html(?=<|\s*let |\s*const )/i, "").length; })`);
  is("ai_text_length", r1.ai_text_length, bodies[0]); is("ai_text_length", r4.ai_text_length, 16);
  is("generation_time", r1.generation_time, near((L[0].last - L[0].sent) / 1000, 0.4)); is("generation_time", r2.generation_time, near((L[1].last - L[1].again) / 1000, 0.4), "from asking again");
  is("output_modality", [r1, r2, r3, r4].map((r) => r.output_modality).join(), "mixed,image,code,text");
  is("generation_stopped", r1.generation_stopped, false); is("generation_stopped", r2.generation_stopped, true); is("regenerate_count", r1.regenerate_count, 0); is("regenerate_count", r2.regenerate_count, 1);
  is("link_present", r1.link_present, true); is("link_present", r4.link_present, false); is("link_opened", r1.link_opened, true); is("link_opened", r3.link_opened, false);
  is("tab_switch_per_ten", r1.tab_switch_per_ten, 1); is("tab_time_spent", r1.tab_time_spent, near(1.6, 0.6)); is("tab_switch_per_ten", r3.tab_switch_per_ten, 0);
  is("latency_to_first_action", r1.latency_to_first_action, near(act1 - L[0].last, 400)); is("jump_size", r1.jump_size, near(Math.max(jump1, jump2), 2)); is("jump_size", r3.jump_size, 0, "no scrolling");
  is("scroll_per_minute", r1.scroll_per_minute, (v) => v > 5 && v <= 12); is("scrolled_to_end", r1.scrolled_to_end, true); 
  is("is_code_block_copy", r1.is_code_block_copy, true); is("copy_length", r1.copy_length, codeLength, "the code"); is("copy_rate", r1.copy_rate, near(codeLength / bodies[0], 0.002));
  is("is_code_block_copy", r2.is_code_block_copy, false); is("copy_length", r3.copy_length, 3 * bodies.at(-2), "three times all, not my own message"); is("copy_rate", r3.copy_rate, 1);
  is("copy_per_ten", r3.copy_per_ten, 2); is("copy_per_sixty", r3.copy_per_sixty, 3);
  is("implied_reading_rate", r1.implied_reading_rate, near(bodies[0] / ((copied - L[0].first) / 1000), 0.12 * bodies[0] / ((copied - L[0].first) / 1000)), "until the first copy");
  const gap = (i) => (L[i + 1].sent - L[i].last) / 1000; is("response_to_next_prompt", r1.response_to_next_prompt, near(gap(0), 0.4)); is("response_to_next_prompt", r4.response_to_next_prompt, null, "nothing sent after it");
  const middle = [...old.map((r) => r.response_to_next_prompt).filter((v) => v !== null), r1.response_to_next_prompt, r2.response_to_next_prompt, r3.response_to_next_prompt].sort((x, y) => x - y); is("response_time_median", r4.response_time_median, near(middle.length % 2 ? middle[middle.length >> 1] : (middle[middle.length / 2 - 1] + middle[middle.length / 2]) / 2, 0.01));
  const span = (looked - L[0].sent) / 1000; /* until the last look at the page */ is("session_length", r4.session_length, near(span, 1.5)); is("total_time", r4.total_time, near(span - 1.6, 4), "without the time away");
  const signals = (await dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign",1);q.onsuccess=()=>r(q.result)});return await new Promise(r=>{const q=db.transaction("queries").objectStore("queries").getAll();q.onsuccess=()=>r(q.result)})})()`)).slice(-4).map((x) => x.signals);
  is("typing (message line)", signals[0].typing, near((key2 - key1) / 1000, 0.6)); is("clicks (message line)", signals[0].clicks, 2, "the box and Send"); is("pastes (message line)", signals[1].pastes, 2);
  // An empty metric says why, and only for a reason that is true of that message.
  const { metricList } = await load("pdf.js"), said = (r) => Object.fromEntries(metricList(r, (k) => k).filter((x) => /why_|–/.test(x.value)).map((x) => [x.name, x.value]));
  const empty = said({ ...r4, response_to_next_prompt: null, implied_reading_rate: null, latency_to_first_action: null, pasted_length: 0, pasted_retention: null, link_opened: false, tab_time_spent: null });
  is("empty: the newest message", JSON.stringify([empty.response_to_next_prompt, empty.implied_reading_rate, empty.latency_to_first_action, empty.pasted_retention, empty.tab_time_spent]), JSON.stringify(["why_next", "why_next", "why_action", "why_paste", "why_link"]));
  const lost = said({ ...r4, generation_time: null, ai_text_length: null, response_to_next_prompt: null, tab_time_spent: null, response_time_median: null });
  is("empty: a reply that wasn't found shows as a failure", JSON.stringify([lost.generation_time, lost.ai_text_length, lost.response_to_next_prompt, lost.tab_time_spent, lost.response_time_median]), JSON.stringify(["why_reply", "why_reply", "why_reply", "why_reply", "why_gap"]));
  is("empty: no dash without a reason", [...fresh, r1, r2, r3, r4].flatMap((r) => metricList(r, (k) => k)).filter((x) => x.value === "–").length, 0);
  const missed = PRINTED.map((m) => m[0]).filter((k) => !tested.has(k)); ok(`${SITE} every printed metric was tested (${PRINTED.length})`, !missed.length, missed.join());
  ok(`${SITE} no errors on the page`, !c.errors.length && !dash.errors.length, JSON.stringify([c.errors, dash.errors]));
  await b.close(); fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
