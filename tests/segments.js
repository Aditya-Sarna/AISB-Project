// The detailed metrics in a real Chromium, on a stand-in ChatGPT page with real key presses, clicks, scrolling and pasting.
const { ROOT, check } = require("./helpers");
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const { work, launch, sleep, until, chat, settings } = require("./chromium");
const ext = path.join(work, "ext");
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
(async () => {
  fs.cpSync(path.join(ROOT, "extension"), ext, { recursive: true });
  fs.writeFileSync(path.join(ext, "pilot.json"), process.env.SOVEREIGN_EDITION); // the public version
  const M = await import(pathToFileURL(path.join(ROOT, "extension", "lib", "measures.js")));
  const b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`);
  await sleep(500);
  await settings(dash, { uiLang: "en", nudgesEnabled: false, researchMetrics: false });
  await dash.s("Page.reload"); await sleep(500);
  const quick = await chat(b);
  const stored = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  const press = async (page, text) => { for (const ch of text) { await page.s("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await page.s("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); await sleep(40); } };
  const reply = (page, id, html) => page.js(`(()=>{const d=document.createElement("div");d.dataset.messageAuthorRole="assistant";d.dataset.messageId="${id}";d.innerHTML=${JSON.stringify(html)};document.querySelector("#prompt-textarea").before(d)})()`);
  // Scroll there, let it settle, then click: a scroll reported just after a press would count as the user's.
  const tap = async (sel) => { await c.js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:"center"})`); await sleep(600); await c.click(sel); };
  await quick.click("#prompt-textarea"); await press(quick, "hello there"); await quick.click("#send"); await sleep(500);
  check("off: nothing recorded", (await stored()).length === 0);

  await dash.click("[data-key=researchMetrics]"); await sleep(400);
  check("the switch shows the export", await dash.js(`!!document.querySelector("[data-key=metrics-csv]")`));
  await dash.js(`(()=>{const i=document.querySelector("[data-key=lexicon]"),d=new DataTransfer();d.items.add(new File(["happy\\tjoy\\t1\\nhappy\\tanger\\t0\\n"],"words.txt"));i.files=d.files;i.dispatchEvent(new Event("change"))})()`); await sleep(400);
  check("a word list can be added", /english/.test(await dash.js(`document.getElementById("lexicon-state").textContent`)));
  await dash.shot("metrics.png", 1000, 900);

  const c = await chat(b); await c.s("Page.bringToFront");
  await c.js(`document.querySelector("#prompt-textarea").focus()`); await sleep(300);
  await press(c, "am I happy? YES");
  await c.key("ArrowLeft", 37);
  const paste = "the quick brown fox jumps over the lazy dog again";
  await c.js(`(()=>{const t=document.querySelector("#prompt-textarea"),d=new DataTransfer();d.setData("text/plain","${paste}");t.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true}));t.value+=" ${paste.replace("lazy dog", "sleepy cat")}"})()`);
  await c.js(`(()=>{const i=document.createElement("input");i.type="file";i.id="f";document.body.append(i);const d=new DataTransfer();d.items.add(new File(["x"],"a.txt"));i.files=d.files;i.dispatchEvent(new Event("change",{bubbles:true}))})()`);
  await c.click("#send");
  const first = await until(async () => (await stored())[0], "first segment");
  check("typing, caret, paste and attachment", first?.typed_chars === 14 && first.typing_s > 0.3 && first.typing_cursor === true && first.paste_length === paste.length && first.pasted_length === paste.length && first.pasted_retention === 0.8 && first.has_attachment === true && first.edit_time > 0.5 && first.followup_flag === true, JSON.stringify(first));
  check("text measures and counters", first.caps_count_row === 3 && first.q_mark_count === 1 && first.word_match?.joy === 1 && first.segment_id === 1 && first.session_id === 1 && first.site === "chatgpt", JSON.stringify(first));

  // the reply comes in over about a second, then the user reads, copies and checks a link
  await c.js(`(()=>{const s=document.createElement("button");s.dataset.testid="stop-button";s.textContent="stop";document.body.append(s)})()`);
  await reply(c, "r1", `<p>start</p>`);
  for (let i = 0; i < 5; i++) { await sleep(200); await c.js(`document.querySelector("[data-message-id=r1]").insertAdjacentHTML("beforeend","<p>"+"word ".repeat(120)+"</p><p style='height:500px'></p>")`); }
  await c.js(`document.querySelector("[data-message-id=r1]").insertAdjacentHTML("beforeend",'<pre><button id="code-copy" aria-label="Copy code">c</button><code>let a = 1;</code></pre><p><a id="out" href="https://example.com/x" target="_blank">source</a></p>')`);
  await sleep(1900);
  check("not finished while the stop button shows", (await stored())[0].response_end === undefined);
  await tap("[data-testid=stop-button]"); await c.js(`document.querySelector("[data-testid=stop-button]").remove()`);
  const got = await until(async () => { const r = (await stored())[0]; return r.response_end && r; }, "reply finished");
  const length = await c.js(`(() => { const n = document.querySelector("[data-message-id=r1]").cloneNode(true); n.querySelector("button").remove(); return n.textContent.trim().length; })()`); // a button's text isn't the reply's
  check("reply length, time, kind, link, stopped", got?.ai_text_length === length && got.generation_time > 0.9 && got.generation_time < 6 && got.output_modality === "mixed" && got.link_present === true && got.link_opened === false && got.generation_stopped === true, `expected length ${length} ${JSON.stringify(got)}`);
  await sleep(700); // well after the click on "stop"
  await c.js(`scrollTo(0,0)`); await sleep(1300);
  await c.s("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 200, deltaX: 0, deltaY: 400 }); await sleep(700);
  await tap("#code-copy"); await sleep(600);
  await tap("#out"); await sleep(1300); // opens a real tab
  await c.s("Page.bringToFront"); await sleep(300);
  await c.js(`(()=>{const x=document.createElement("button");x.id="again";x.setAttribute("aria-label","Regenerate");document.querySelector("#send").after(x)})()`); await tap("#again"); await sleep(700); // a jump straight after a click would count as the user's
  await c.js(`scrollTo(0,document.body.scrollHeight)`); await sleep(300);
  await tap("#prompt-textarea"); await press(c, "next one please"); await c.js(`document.querySelector("textarea").value="next one please"`); await tap("#send");
  await until(async () => (await stored()).length === 2, "second segment"); await sleep(300);
  const [one, two] = await stored();
  check("copying: code block, length, rate per window", one.is_code_block_copy === true && one.copy_length === 10 && one.copied_here === 10 && one.copy_per_ten === 1 && one.copy_per_sixty === 1, JSON.stringify(one));
  check("link opened and time away", one.link_opened === true && one.tab_time_spent >= 0.9 && one.tab_time_spent < 3 && one.tab_switch_per_ten === 1, JSON.stringify([one.tab_time_spent, one.tab_switch_per_ten]));
  check("scrolling: distance, rate, end reached", one.jump_size === 400 && one.scroll_per_minute > 0 && one.scrolled_to_end === true, JSON.stringify([one.jump_size, one.scroll_per_minute, one.scrolled_to_end]));
  check("first action, reading time, regenerate, visible time", one.latency_to_first_action > 1000 && one.read_s > 1 && one.regenerate_count === 1 && one.visible_s > 3, JSON.stringify([one.latency_to_first_action, one.read_s, one.regenerate_count, one.visible_s]));
  check("the next message is a new segment with a clean start", two.segment_id === 2 && two.session_id === 1 && two.typed_chars === 14 && two.paste_length === 0 && two.has_attachment === false && two.idle_before_prompt > 0 && two.ai_text_length === undefined, JSON.stringify(two));
  const [x] = M.deriveRows([one, two]);
  const empty = Object.entries(x).filter(([, v]) => v === null).map(([k]) => k);
  check("the first row has every metric that applies", empty.every((k) => ["response_time_median", "nudge_type", "nudge_response", "last_ntf_time", "vad_mean"].includes(k)), empty.join());
  check("no text stored", !/happy|quick|lazy|please|let a|example/.test(JSON.stringify([one, two]).replace(/"lexicon_language":"\w+"/g, "")));

  await reply(c, "r2", "<p>Second reply.</p>"); await until(async () => (await stored())[1].response_end, "second reply");
  await c.js(`history.pushState({}, "", "/c/first")`); await sleep(1200); await c.js(`history.pushState({}, "", "/c/other")`); await reply(c, "old", "<p>An old answer from another chat, much longer.</p>"); await sleep(2500);
  check("another chat's replies aren't measured", (await stored())[1].ai_text_length === 13, (await stored())[1].ai_text_length);
  await settings(dash, { researchMetrics: false });
  await c.click("#prompt-textarea"); await press(c, "last"); await c.js(`document.querySelector("textarea").value="last"`); await c.click("#send"); await sleep(600);
  check("off again: nothing added", (await stored()).length === 2);
  check("no errors on any page", [dash, c, quick].every((p) => !p.errors.length), JSON.stringify([dash, c, quick].map((p) => p.errors)));
  await b.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
