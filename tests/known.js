// Known cases: are the values right, not just present? The stand-in page writes each reply on a fixed script and notes
// when it really started and ended; this file knows every length, click and scroll it made. The extension never sees
// those notes. Its values must match them. `node tests/known.js chatgpt` runs one site; KNOWN_CSV=<file> saves the comparison.
const { logPrompt, ROOT, check } = require("./helpers");
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const { work, launch, sleep, until, chat } = require("./chromium");
const ext = path.join(work, "ext");
fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const PAGES = { // [address, address once saved, the user's message, a reply; "@" is the message's number]
  chatgpt: ["https://chatgpt.com/", "/c/k1", `<div data-turn-key="t@"><div data-user-message-bubble="true">%</div></div>`, `<div data-chatgpt-assistant-response="" data-chatgpt-search-unit-key="a@"><div class="new" data-markdown-text-style="assistant-message"></div></div><div><button class="copy" aria-label="Copy">Copy</button><button class="retry" aria-label="Retry">r</button></div>`],
  claude: ["https://claude.ai/new", "/chat/k1", `<div data-testid="user-message"><p>%</p></div>`, `<div data-is-streaming="true"><div class="font-claude-message new"></div></div><div><button class="copy" aria-label="Copy">Copy</button><button class="retry" aria-label="Retry">r</button></div>`],
  gemini: ["https://gemini.google.com/app", "/app/k1", `<user-query>%</user-query>`, `<model-response><message-content class="new"></message-content><button class="copy" aria-label="Copy">Copy</button><button class="retry" aria-label="Redo">r</button></model-response>`],
};
const SCRIPT = (mine, reply, saved, temporary) => `
window.hits=[];addEventListener("keydown",e=>{if(e.isTrusted&&e.key.length===1&&!e.metaKey)hits.push(Date.now())},true);window.truth=[];window.steps=[];let k=0,stopped=false;const wait=ms=>new Promise(r=>setTimeout(r,ms)),main=document.querySelector("main");
async function write(steps,t){ stopped=false;const s=document.createElement("button");s.id="stop";s.setAttribute("aria-label","Stop");s.textContent="Stop";s.style="position:fixed;right:10px;bottom:20px";s.onclick=()=>{stopped=true;s.remove()};document.body.append(s);
  for(const [ms,html] of steps){await wait(ms);if(stopped)break;const n=[...document.querySelectorAll(".new")].at(-1);n.insertAdjacentHTML("beforeend",html);t.first??=Date.now();t.last=Date.now();if(!window.still)scrollTo(0,document.body.scrollHeight)} await wait(120);s.remove();t.done=true }
document.querySelector("#send").onclick=()=>{const b=document.querySelector("textarea"),text=b.value,t={sent:Date.now()};if(!text)return;b.value="";truth.push(t);k++;
  setTimeout(()=>{main.insertAdjacentHTML("beforeend",${JSON.stringify(mine)}.replace("@",k).replace("%",text));if(k===1){const to=${JSON.stringify(saved)};history.replaceState({},"",to.replace("k1",${JSON.stringify(temporary)}));setTimeout(()=>{const m=main.innerHTML;main.innerHTML="";setTimeout(()=>{main.innerHTML=m;history.replaceState({},"",to)},40)},250)}const steps=window.steps,at=steps[0][0];
  setTimeout(()=>(document.querySelector("[data-turn-key='t"+k+"']")??main).insertAdjacentHTML("beforeend",${JSON.stringify(reply)}.replace("@",k)),Math.max(0,at-20));write(steps,t)},30)};
window.redo=(steps)=>{const n=[...document.querySelectorAll(".new")].at(-1),t=truth.at(-1);n.innerHTML="";t.redo=Date.now();t.done=false;write(steps,t)};`;
const W = (n) => "word ".repeat(n), p = (n) => `<p>${W(n)}</p>`, letters = (steps) => steps.map((s) => s[1].replace(/<button[^>]*>.*?<\/button>|<[^>]+>/g, "")).join("").trim().length;
const only = process.argv[2], out = [];
async function run(b, dash, M, site) {
  const [url, saved, mine, reply] = PAGES[site];
  const c = await chat(b, url, `<!doctype html><body style="font:16px sans-serif"><main style="padding-bottom:120px"></main><div style="position:fixed;bottom:0;left:0;right:0;height:90px;background:#eee"><textarea rows="2"></textarea><button id="send" type="submit" aria-label="Send">Send</button></div><script>${SCRIPT(mine, reply, saved, site === "chatgpt" ? "local-chatgpt:5e1c" : "a-kind-we-do-not-know-1")}</script>`);
  await c.s("Page.bringToFront");
  const stored = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  const truth = async () => (await c.js("truth")).at(-1), cases = [];
  const type = async (text, gap) => { const at = []; for (const ch of text) { at.push(Date.now()); if (process.env.LATE && at.length === 1) await sleep(Number(process.env.LATE)); await c.s("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await c.s("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); await sleep(gap); } const seen = await c.js(`hits.slice(-${at.length})`); return seen.length === at.length ? seen : at; }; // when the page got them: on a busy computer that's later
  const wheel = async (dy) => { const y = await c.js("scrollY"); await c.s("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 150, deltaX: 0, deltaY: dy }); await sleep(500); return Math.abs((await c.js("scrollY")) - y); };
  // One message: typed key by key, answered by the script, then `act`. want: the values known beforehand.
  async function one(name, steps, want, act, { text = "question " + (cases.length + 1), gap = 60, before } = {}) {
    await c.js(`window.steps=${JSON.stringify(steps)};document.querySelector("textarea").focus({preventScroll:true})`);
    const focus = Date.now(), last = cases.at(-1);
    if (before) await before();
    const keys = await type(text, gap); if (last) last.typedAt = keys[0];
    await sleep(100); await c.js(`window.still=${name.startsWith("scrolls")}`); await c.click("#send");
    const me = { name, text, want: { user_text_length: text.length, ...want } }; cases.push(me);
    await until(async () => (await truth())?.done, `${site} ${name}`, 30000); if (!act?.early) await sleep(1900);
    if (act) await act(me);
    me.truth = await truth(); me.keys = keys; me.chars = text.length; me.focus = focus;
    me.want.ai_text_length ??= letters(steps);
  }
  const G = (t) => (t.last - (t.redo ?? t.sent)) / 1000;
  await one("plain reply", [[700, p(40)], [300, p(40)], [300, p(40)], [300, p(40)]], { output_modality: "text", regenerate_count: 0, generation_stopped: false, link_present: false, copy_length: 0, scrolled_to_end: true });
  await one("4 s of thinking first", [[4000, p(20)], [300, p(20)]], { output_modality: "text" });
  await one("3 s pause in the middle", [[500, p(20)], [3000, p(20)], [300, p(20)]], { output_modality: "text" });
  await one("page adds 12 characters 4 s later", [[500, p(30)], [300, p(30)]], { ai_text_length: letters([[0, p(30)], [0, p(30)]]) + 12 + 1 }, async () => { await sleep(2100); await c.js(`(()=>{const n=[...document.querySelectorAll(".new")].at(-1);n.insertAdjacentHTML("beforeend","<p>twelve chars</p>")})()`); await sleep(2200); });
  await one("page redraws the reply 12 s later", [[500, p(30)], [300, p(30)]], { ai_text_length: letters([[0, p(30)], [0, p(30)]]) + 12 + 1 }, async () => { await sleep(10500); await c.js(`(()=>{const n=[...document.querySelectorAll(".new")].at(-1),x=n.cloneNode(true);x.insertAdjacentHTML("beforeend","<p>twelve chars</p>");n.replaceWith(x)})()`); await sleep(2200); });
  const long = [[400, p(20)], [500, p(20)], [500, p(20)], [2500, p(20)], [500, p(20)]];
  const stopLater = (async () => { await until(async () => (await c.js("truth")).length === 6 && (await truth()).last && Date.now() - (await truth()).sent > 2300, "stop", 60000); await c.click("#stop"); })();
  await one("stopped by the user", long, { ai_text_length: letters(long.slice(0, 3)), generation_stopped: true }); await stopLater;
  const redo = [[600, p(10)], [400, p(15)]];
  await one("Retry once", [[400, p(30)]], { ai_text_length: letters(redo), regenerate_count: 1 }, async () => { await c.js(`(()=>{const r=[...document.querySelectorAll(".retry")].at(-1);r.id="r7";r.onclick=()=>redo(${JSON.stringify(redo)})})()`); await c.click("#r7"); await sleep(300); await until(async () => (await truth()).done, "retry"); await sleep(1900); });
  await one("copies 10 selected characters", [[400, p(30)]], { copy_length: 10, is_code_block_copy: false }, async (me) => { me.readTo = Date.now(); /* reading ends at the first copy */ await c.js(`(()=>{const t=[...document.querySelectorAll(".new")].at(-1).querySelector("p").firstChild,r=document.createRange();r.setStart(t,0);r.setEnd(t,10);getSelection().removeAllRanges();getSelection().addRange(r)})()`); await c.s("Input.dispatchKeyEvent", { type: "keyDown", key: "c", code: "KeyC", modifiers: 4, windowsVirtualKeyCode: 67, commands: ["copy"] }); await c.s("Input.dispatchKeyEvent", { type: "keyUp", key: "c", code: "KeyC" }); await sleep(600); });
  const code = [[400, p(20)], [300, `<pre><button class="cc" aria-label="Copy code">Copy code</button><code>let a = 1;</code></pre>`]];
  await one("copies a code block of 10", code, { copy_length: 10, is_code_block_copy: true, output_modality: "mixed" }, async (me) => { me.readTo = Date.now(); await c.js(`document.querySelector(".cc").id="cc"`); await c.click("#cc"); await sleep(600); });
  await one("copies the whole reply", [[400, p(30)]], { copy_length: letters([[0, p(30)]]), copy_rate: 1, is_code_block_copy: false }, async (me) => { me.readTo = Date.now(); await c.js(`[...document.querySelectorAll(".copy")].at(-1).id="c10"`); await c.click("#c10"); await sleep(600); });
  await one("opens a link for 3 s", [[400, p(20) + `<p><a id="out" href="https://example.com/x" target="_blank">source</a></p>`]], { link_present: true, link_opened: true }, async (me) => { await c.click("#out"); const t = Date.now(); await sleep(3000); await c.s("Page.bringToFront"); me.want.tab_time_spent = me.away = (Date.now() - t) / 1000; await sleep(500); });
  await one("scrolls twice, not to the end", [[400, `<p style="height:4000px">${W(20)}</p>`]], { scrolled_to_end: false, copy_length: 0 }, async (me) => {
    me.acted = Date.now();
    const a = await wheel(300); await sleep(400); const d = await wheel(150); me.want.jump_size = Math.max(a, d); me.scrolls = 2; await sleep(300); });
  await one("a picture", [[400, `<img width=200 height=200 src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'/>">` ]], { output_modality: "image", ai_text_length: 0 });
  await one("60 characters pasted, 20 typed", [[400, p(20)]], { paste_length: 60, pasted_length: 60 }, null, { text: "x".repeat(20), gap: 100, before: async () => { await sleep(1500); await c.js(`(()=>{const d=new DataTransfer();d.setData("text/plain","y".repeat(60));document.querySelector("textarea").dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true}))})()`); } });
  await sleep(2500); // the last reply is saved when it has been still for a while
  const rows = M.deriveRows(await stored()), gaps = [];
  if (rows.length !== cases.length) check(`${site}: one row per message`, false, `${rows.length} for ${cases.length}`);
  cases.forEach((x, i) => {
    const r = rows[i], t = x.truth, next = cases[i + 1], want = { ...x.want, generation_time: G(t), user_message_count: i + 1, ai_message_count: i + 1, followup_flag: i > 0, segment_id: i + 1, type_speed_actual: (x.chars - 1) / ((x.keys.at(-1) - x.keys[0]) / 1000) };
    want.response_time_median = gaps.length ? [...gaps].sort((a, b) => a - b)[gaps.length >> 1] : null;
    if (gaps.length && gaps.length % 2 === 0) { const s = [...gaps].sort((a, b) => a - b), m = s.length >> 1; want.response_time_median = (s[m] + s[m - 1]) / 2; }
    if (next) { want.response_to_next_prompt = (next.truth.sent - t.last) / 1000; gaps.push(want.response_to_next_prompt); if (want.ai_text_length) want.implied_reading_rate = want.ai_text_length / (((x.readTo ?? x.typedAt) - t.first) / 1000 - (x.away ?? 0)); }
    if (x.acted) want.latency_to_first_action = x.acted - t.last;
    if (x.scrolls && next) want.scroll_per_minute = x.scrolls / (Math.max(10000, next.truth.sent - t.sent) / 60000);
    want.copy_rate ??= want.copy_length === undefined || !want.ai_text_length ? undefined : want.copy_length / want.ai_text_length;
    const near = { generation_time: 0.3, response_to_next_prompt: 0.3, response_time_median: 0.3, tab_time_spent: 0.5, latency_to_first_action: 300, copy_rate: 0.001 }, share = { type_speed_actual: 0.12, implied_reading_rate: 0.12, scroll_per_minute: 0.1 };
    for (const [m, w] of Object.entries(want)) { if (w === undefined) continue; const g = r?.[m]; const ok = typeof w === "number" && typeof g === "number" ? Math.abs(g - w) <= (near[m] ?? (share[m] ? share[m] * w : 0)) : g === w; out.push({ site, case: x.name, metric: m, known: typeof w === "number" ? Math.round(w * 1000) / 1000 : w, recorded: g, ok }); }
    logPrompt({ suite: "known", app: site, case: x.name, message: i + 1, prompt: x.text, expected: want, recorded: r });
    const bad = out.filter((o) => o.site === site && o.case === x.name && !o.ok);
    check(`${site}: ${x.name}`, !bad.length, bad.map((o) => `${o.metric} known ${o.known} recorded ${o.recorded}`).join("; "));
  });
  check(`${site}: no page errors`, !c.errors.length, c.errors.join());
}
(async () => {
  const M = await import(pathToFileURL(path.join(ROOT, "extension", "lib", "measures.js")));
  const site = only ?? "chatgpt", b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`);
  await run(b, dash, M, site);
  console.log(`${site}: ${out.filter((o) => o.ok).length} of ${out.length} values match`);
  if (process.env.KNOWN_CSV) fs.writeFileSync(process.env.KNOWN_CSV, "site,case,metric,known,recorded,match\n" + out.map((o) => [o.site, `"${o.case}"`, o.metric, o.known, o.recorded ?? "", o.ok ? "yes" : "NO"].join(",")).join("\n") + "\n");
  await b.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
