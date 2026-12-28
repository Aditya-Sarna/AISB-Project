// The reply side of the metrics must come out on every site, also after a site changes its page. The same actions are
// done on each stand-in page. EXTENSION=<folder> tests another version. ChatGPT's follows the code of its signed-in page (chatgpt.com, 23 Dec 2026): turns with
// data-turn-key, [data-user-message-bubble], [data-chatgpt-assistant-response], and only the turns near the window drawn.
const { ROOT, check } = require("./helpers");
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const { work, launch, sleep, until, chat } = require("./chromium");
const ext = path.join(work, "ext");
fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const unknown = { user: (t) => `<section><div class="x1"><p>${t}</p></div><div><button aria-label="Copy">c</button></div></section>`, reply: () => `<section><div class="x2 new"></div><div><button class="copy" aria-label="Copy">Copy</button></div></section>` };
const chatgpt = { user: (t, k) => `<div data-turn-key="t${k}"><div class="group/user-message" data-chatgpt-search-unit-key="u${k}"><div data-user-message-bubble="true">${t}</div><button aria-label="Copy message">c</button></div></div>`,
  reply: (k) => `<div data-chatgpt-assistant-response="" data-chatgpt-search-unit-key="a${k}" data-chatgpt-search-message-ids="m${k}"><div class="new" data-markdown-text-style="assistant-message"></div></div><div><button class="copy" aria-label="Copy">Copy</button><button class="retry" aria-label="Retry">r</button></div>`, inTurn: true };
const CASES = {
  "chatgpt, new page": ["https://chatgpt.com/", "/c/a1", chatgpt],
  "chatgpt, reply block unmarked": ["https://chatgpt.com/", "/c/a2", { ...chatgpt, reply: (k) => chatgpt.reply(k).replace('data-chatgpt-assistant-response=""', "") }],
  claude: ["https://claude.ai/new", "/chat/a1", { user: (t) => `<div data-testid="user-message"><p>${t}</p></div>`, reply: () => `<div data-is-streaming="false"><div class="font-claude-message new"></div></div><div><button class="copy" aria-label="Copy">Copy</button></div>` }],
  gemini: ["https://gemini.google.com/app", "/app/a1", { user: (t) => `<user-query>${t}</user-query>`, reply: () => `<model-response><message-content class="new"></message-content><button class="copy" aria-label="Copy">Copy</button></model-response>` }],
  "chatgpt, unknown page": ["https://chatgpt.com/", "/c/a3", unknown], "claude, unknown page": ["https://claude.ai/new", "/chat/a3", unknown], "gemini, unknown page": ["https://gemini.google.com/app", "/app/a3", unknown],
};
const REPLY = ["copy_rate", "copy_length", "ai_text_length", "link_present", "link_opened", "jump_size", "latency_to_first_action", "implied_reading_rate", "response_to_next_prompt", "is_code_block_copy", "ai_message_count", "scroll_per_minute", "generation_time", "output_modality", "scrolled_to_end", "generation_stopped"];
const only = process.argv[2];
(async () => {
  const M = await import(pathToFileURL(path.join(ROOT, "extension", "lib", "measures.js")));
  const b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`);
  const stored = (site) => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.filter(x=>x.site==="${site}").sort((x,y)=>x.ts-y.ts)})()`);
  for (const [name, [url, saved, page]] of Object.entries(CASES)) {
    if (only && !name.includes(only)) continue;
    const site = name.split(",")[0].split(" ")[0], had = (await stored(site)).length;
    const c = await chat(b, url, `<!doctype html><body style="font:16px sans-serif"><nav>First question here</nav><main></main><textarea></textarea><button id="send" type="submit" aria-label="Send">Send</button>`);
    await c.s("Page.bringToFront");
    let k = 0;
    const mine = async () => (await stored(site)).slice(had);
    const ask = async (text) => {
      k++;
      await c.js(`document.querySelector("textarea").value="";document.querySelector("textarea").focus()`);
      for (const ch of text.slice(0, 6)) { await c.s("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await c.s("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); }
      await c.js(`document.querySelector("textarea").value=${JSON.stringify(text)}`); await c.click("#send");
      await until(async () => (await mine()).length === k, `${name}: message ${k}`);
      await c.js(`(()=>{document.querySelector("textarea").value="";document.querySelector("main").insertAdjacentHTML("beforeend",${JSON.stringify(page.user(text, k))});history.replaceState({},"",${JSON.stringify(saved)});const s=document.createElement("button");s.id="stop";s.setAttribute("aria-label","Stop");s.textContent="Stop";document.body.append(s)})()`);
    };
    const add = (html) => c.js(`(()=>{const n=[...document.querySelectorAll(".new")].at(-1);n.insertAdjacentHTML("beforeend",${JSON.stringify(html)})})()`);
    const answer = async (parts) => {
      await c.js(`(()=>{const m=document.querySelector("main");(${!!page.inTurn}?m.lastElementChild:m).insertAdjacentHTML("beforeend",${JSON.stringify(page.reply(k))})})()`);
      for (const p of parts) { await add(p); await sleep(250); }
      await c.js(`document.querySelector("#stop").remove()`);
    };
    const done = (i) => until(async () => (await mine())[i]?.response_end, `${name}: reply ${i + 1}`, 9000);
    await ask("First question here");
    await answer([`<p>${"word ".repeat(100)}</p>`, `<p style="height:1500px">middle</p>`, `<p><a href="https://example.com/">source</a></p><p>end [sov:41]</p>`]);
    await done(0);
    const length = await c.js(`[...document.querySelectorAll(".new")].at(-1).textContent.replace("[sov:41]","").trim().length`);
    await sleep(600);
    await c.s("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 200, deltaX: 0, deltaY: 300 }); await sleep(600);
    await c.js(`scrollTo(0,document.body.scrollHeight)`); await sleep(400);
    await c.js(`document.querySelectorAll(".copy").forEach((x,i)=>x.id="copy"+i)`); await c.click("#copy0"); await sleep(300);
    await ask("Second question here");
    await answer(["<p>Short second answer.</p>"]);
    await done(1);
    const [one, two] = await mine(), [x] = M.deriveRows([one, two]);
    const blank = REPLY.filter((m) => x[m] === null || x[m] === undefined);
    check(`${name}: all ${REPLY.length} reply metrics have a value`, !blank.length, blank.join());
    check(`${name}: and the right one`, Math.abs(x.ai_text_length - length) <= (/unknown/.test(name) ? 1 : 0) && x.copy_length === x.ai_text_length && x.copy_rate === 1 && x.link_present === true && x.jump_size === 300 && x.scrolled_to_end === true && x.output_modality === "text" && x.generation_time > 0.4 && x.generation_time < 4 && two.ai_text_length === 20 && two.followup_flag === true, JSON.stringify({ length, ...Object.fromEntries(REPLY.map((m) => [m, x[m]])), second: two.ai_text_length, follow: two.followup_flag }));
    if (name === "chatgpt, new page") {
      await c.js(`document.querySelectorAll(".copy").forEach((x,i)=>x.id="copy"+i)`);
      await c.click(`[aria-label="Copy message"]`); await sleep(700);
      check("chatgpt: copying one's own message isn't copying an answer", (await mine())[1].copy_length === 0, JSON.stringify((await mine())[1]));
      await c.js(`(()=>{const t=document.querySelectorAll("[data-turn-key]")[1];window.kept=t.outerHTML;t.remove()})()`); await sleep(1500);
      check("chatgpt: an older turn isn't taken for the reply while the reply isn't drawn", (await mine())[1].ai_text_length === 20, (await mine())[1].ai_text_length);
      await c.js(`document.querySelector("main").insertAdjacentHTML("beforeend",window.kept)`); await sleep(1500);
      await c.js(`(()=>{const r=[...document.querySelectorAll(".retry")].at(-1);r.id="retry";r.onclick=()=>{const m=document.createElement("div");m.setAttribute("role","menuitem");m.id="item";m.textContent="Try again";document.body.append(m)}})()`);
      await c.click("#retry"); await sleep(200); await c.click("#item"); await sleep(300);
      await c.js(`[...document.querySelectorAll(".new")].at(-1).innerHTML="<p>Another answer, a bit longer.</p>"`); await sleep(2600);
      const r = (await mine())[1];
      await c.js(`document.querySelector("textarea").focus()`); await c.click("#copy0"); await sleep(1500);
      check("chatgpt: Retry counts once, with the new reply", (await mine())[1].regenerate_count === 1 && r.ai_text_length === 29, JSON.stringify(await mine()));
    }
    if (name === "claude") { // the site redraws a finished reply much later
      const was = (await mine())[1]; await sleep(9500);
      await c.js(`(()=>{const n=[...document.querySelectorAll("[data-is-streaming]")].at(-1),x=n.cloneNode(true);x.querySelector(".new").append(" Edited");n.replaceWith(x)})()`); await sleep(1500);
      const now = (await mine())[1];
      check("claude: a reply redrawn later keeps its writing time", now.response_end === was.response_end && now.generation_time === was.generation_time && now.ai_text_length === 27, JSON.stringify([was, now]));
    }
    check(`${name}: no page errors`, !c.errors.length, c.errors.join());
    c.s("Page.close").catch(() => {}); // with many tabs open, the browser stops answering wheel events
    await sleep(300);
  }
  await b.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
