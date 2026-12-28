// Claude's page as it is signed in (claude.ai, 27 Dec 2026): thinking and tool steps, a hidden heading and the times stand in
// the same block as the reply. Only the reply may be measured. EXTENSION=<folder> tests another version;
// SAVED=<file> also replays a page saved from claude.ai (its messages only), and prints the lengths.
const { ROOT, check } = require("./helpers");
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const { work, launch, sleep, until, chat, rows } = require("./chromium");
const ext = path.join(work, "ext");
fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const time = `<time datetime="2026-12-27T08:18:36.310Z"><span aria-hidden="true">10 minutes ago</span><span class="sr-only">1:48 PM</span></time>`;
const icon = `<span data-cds="Icon" aria-hidden="true">\ue056</span>`;
const user = (t) => `<article role="article" data-perf-row="human"><h3 class="sr-only" data-find-omitted="">You said: ${t}</h3><div data-cds="UserMessage" data-turn-key="u"><div class="cds-message-bubble"><div data-testid="user-message"><p>${t}</p></div></div>
  <div data-cds="MessageActions" role="toolbar" data-find-omitted="" data-testid="user-message-actions">${time}<button aria-label="Edit">${icon}</button><button aria-label="Copy" data-testid="action-bar-copy">${icon}</button></div></div></article>`;
const steps = (label, inside = "") => `<div data-testid="TurnStatus" data-find-omitted="" data-cds="TurnStatus"><div role="group"><span class="cds-row-label">${label}</span><span class="sr-only">Linked to a computer</span><button aria-expanded="true">${icon}</button></div><span class="sr-only" role="status"></span><div data-cds-row-panel=""><div data-cds="TurnStatusStep">Checking whether an instruction belongs in the system message, and what to do about it if it does.</div>${inside}</div></div>`;
const words = (h) => `<div data-reply-words="true"><div data-cds="Prose" class="prose"><div class="standard-markdown">${h}</div></div></div>`;
const reply = (k, heading) => `<article role="article" data-perf-row="assistant"><div data-cds="AssistantMessage" data-testid="assistant-message" data-turn-key="t${k}" data-is-streaming="true"><h3 data-find-omitted="" class="sr-only">Claude responded: ${heading}</h3><div class="parts"></div>
  <div class="outset"><div data-cds="MessageActions" role="toolbar" data-find-omitted="" data-testid="message-actions"><button class="copy" aria-label="Copy" data-testid="action-bar-copy">${icon}</button><button class="retry" aria-label="Retry">${icon}</button>${time}${time}</div></div></div></article>`;
(async () => {
  const M = await import(pathToFileURL(path.join(ROOT, "extension", "lib", "measures.js")));
  const b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`);
  const stored = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  const page = (id) => chat(b, `https://claude.ai/chat/${id}`, `<!doctype html><body style="font:16px sans-serif"><style>.sr-only{position:absolute;width:1px;height:1px;overflow:hidden}</style><main></main><textarea></textarea><button id="send" type="submit" aria-label="Send">Send</button>`);
  const sendTo = async (c, text, html) => {
    const n = (await stored()).length;
    await c.js(`document.querySelector("textarea").focus()`); await c.s("Input.insertText", { text }); await c.click("#send");
    await until(async () => (await stored()).length === n + 1, `sent: ${text}`);
    await c.js(`document.querySelector("textarea").value="";document.querySelector("main").insertAdjacentHTML("beforeend",${JSON.stringify(html)})`);
    return n;
  };
  const c = await page("p1"); await c.s("Page.bringToFront");
  const save = () => c.js(`window.dispatchEvent(new Event("pagehide"))`).then(() => sleep(400)); // what is done after a reply is saved when leaving
  const add = (html) => c.js(`[...document.querySelectorAll(".parts")].at(-1).insertAdjacentHTML("beforeend",${JSON.stringify(html)})`);
  const end = () => c.js(`[...document.querySelectorAll("[data-is-streaming]")].at(-1).dataset.isStreaming="false"`);
  const finished = (i) => until(async () => { const r = (await stored())[i]; return r?.response_end && r.ai_text_length && r; }, `reply ${i + 1}`, 9000);
  const label = async () => (await rows(dash, "queries")).at(-1).category;

  // A short reply between two tool steps, with pauses and no Stop button that we know.
  const tool = `<pre>{"a": 1}</pre><a class="source" href="https://example.com/">found page</a><img style="width:200px;height:200px" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><button class="toolcopy" aria-label="Copy">c</button>`;
  let i = await sendTo(c, "what is the capital of india", user("what is the capital of india") + reply(1, "The capital of India is New Delhi."));
  const from = Date.now();
  await sleep(300); await add(steps("Plugin: Log", tool)); await sleep(2300);
  await add(words("<p>The capital of India is New Delhi.</p><p>[sov:41]</p>")); await sleep(300);
  await add(steps("plugin: Log", tool)); await sleep(1900);
  await add(words("<p>[sov:41]</p>")); await end(); const took = (Date.now() - from) / 1000;
  await finished(i); await sleep(2600);
  let r = (await stored())[i];
  check("the reply alone is measured: 34 characters", r.ai_text_length === 34, r.ai_text_length);
  check("a link, code and picture in a tool step aren't the reply's", r.link_present === false && r.output_modality === "text", JSON.stringify(r));
  check("the reply isn't taken as finished during a tool step", r.generation_time > 2.3 && r.generation_time < took + 0.8, `${r.generation_time} of ${took}`);
  check("its label is read", (await label()) === "find_learn", await label());
  await c.click(".toolcopy"); await sleep(700); await save();
  check("copying from a tool step isn't copying the reply", (await stored())[i].copy_length === 0, JSON.stringify((await stored())[i]));
  await c.js(`(()=>{const a=document.querySelector(".source");a.onclick=(e)=>e.preventDefault()})()`); await c.click(".source"); await sleep(700);
  await c.js(`(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector("[data-is-streaming]"));const s=getSelection();s.removeAllRanges();s.addRange(r);document.execCommand("copy");s.removeAllRanges()})()`); await sleep(700); await save();
  r = (await stored())[i];
  check("a selection over everything counts the reply only", r.copy_length === 34 && r.copied_here === 34 && r.link_opened === false, JSON.stringify(r));

  // Code and a link in the reply itself, and a step after its label.
  i = await sendTo(c, "show code", user("show code") + reply(2, "Here it is, a long enough heading to be over sixty characters long, really."));
  await add(steps("Thought", tool)); await add(words(`<p>Here it is.</p><pre><code>let a = 1;\n</code></pre><p><a class="mine" href="https://example.org/">docs</a></p><p>[sov:48]</p>`)); await add(steps("plugin: Log", tool)); await end();
  await finished(i); await sleep(700);
  r = (await stored())[i];
  check("code and a link of the reply are measured", r.ai_text_length === 11 + 10 + 4 && r.link_present === true && r.output_modality === "mixed", JSON.stringify(r));
  check("a label before a last tool step is read", (await label()) === "code_computers", await label());
  await c.js(`document.querySelectorAll(".copy").forEach((x,k)=>x.id="copy"+k)`); await c.click("#copy1"); await sleep(1500);
  await c.js(`(()=>{const a=document.querySelector(".mine");a.onclick=(e)=>e.preventDefault()})()`); await c.click(".mine"); await sleep(700); await save();
  r = (await stored())[i];
  check("the copy button and the link of the reply count", r.copy_length === 25 && r.copied_here === 25 && r.link_opened === true, JSON.stringify(r));

  // Try again: the page draws a new block for the reply, perhaps with another key.
  await c.js(`document.querySelectorAll(".retry").forEach((x,k)=>x.id="retry"+k)`); await c.click("#retry1"); await sleep(200);
  await c.js(`(()=>{const a=[...document.querySelectorAll("article")].at(-1);a.insertAdjacentHTML("afterend",${JSON.stringify(reply(3, "Again."))});a.remove()})()`);
  await add(steps("Thought")); await sleep(1800); await add(words("<p>Another go.</p><p>[sov:48]</p>")); await end(); await sleep(3000);
  r = (await stored())[i];
  check("Try again measures the new reply", r.regenerate_count === 1 && r.ai_text_length === 11 && r.link_present === false, JSON.stringify(r));
  const [x] = M.deriveRows([(await stored())[0]]);
  check("the share copied follows from the reply", x.copy_rate === 1, x.copy_rate);
  check("no page errors", !c.errors.length, c.errors.join());

  if (process.env.SAVED) {
    const html = fs.readFileSync(process.env.SAVED, "utf8"), articles = html.match(/<article[\s\S]*?<\/article>/g), s = await page("saved");
    await s.s("Page.bringToFront");
    for (let k = 0; k + 1 < articles.length; k += 2) {
      const text = /data-testid="user-message"[^>]*>\s*<p[^>]*>([^<]*)/.exec(articles[k])[1], n = await sendTo(s, text, articles[k]);
      await sleep(400); await s.js(`document.querySelector("main").insertAdjacentHTML("beforeend",${JSON.stringify(articles[k + 1])})`);
      await finished(n); await sleep(600);
      const said = await s.js(`[...[...document.querySelectorAll("[data-is-streaming]")].at(-1).querySelectorAll("[data-reply-words] p")].map((p)=>p.textContent).filter((t)=>!/^\\[sov/.test(t)).join("").length`), got = (await stored())[n].ai_text_length;
      check(`saved page: "${text}"`, got === said, `measured ${got}, the reply has ${said}`);
      console.log(`  measured ${got}, the reply has ${said}`);
    }
  }
  await b.close();
})();
