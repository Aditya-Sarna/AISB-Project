// A hiccup between the page and the extension's own worker: nothing may be lost, and nothing counted twice.
// Three messages, each answered; the hiccup comes at the second (or while the page loads). `node tests/lost.js claude`
const { ROOT, check } = require("./helpers");
const fs = require("fs"), path = require("path");
const { work, launch, sleep, until, chat, rows } = require("./chromium");
const ext = path.join(work, "ext"), site = process.argv[2] ?? "chatgpt";
fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const id = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const [base, mine, reply] = {
  chatgpt: ["https://chatgpt.com/c/", `<div data-turn-key="t@"><div data-user-message-bubble="true">%</div>`, `<div data-chatgpt-assistant-response="" data-chatgpt-search-unit-key="a@"><div data-markdown-text-style="assistant-message">#</div></div></div>`],
  claude: ["https://claude.ai/chat/", `<div data-testid="user-message"><p>%</p></div>`, `<div data-is-streaming="false"><div class="font-claude-message">#</div></div>`],
  gemini: ["https://gemini.google.com/app/", `<user-query>%</user-query>`, `<model-response><message-content>#</message-content></model-response>`],
}[site];
const PAGE = `<!doctype html><body><main></main><textarea rows="2"></textarea><button id="send" type="submit" aria-label="Send message">Send</button><script>let k=0;document.querySelector("#send").onclick=()=>{const b=document.querySelector("textarea"),x=b.value;if(!x)return;b.value="";k++;document.querySelector("main").insertAdjacentHTML("beforeend",${JSON.stringify(mine + reply)}.replaceAll("@",k).replace("%",x).replace("#","<p>answer number "+k+"</p>"))}</script>`;
// Each is run inside the worker, just before the message it should disturb.
const once = (what, on, store) => `(()=>{const p=${what}.prototype,was=p.${on};p.${on}=function(...a){if((this.name??this.objectStore?.name)===${JSON.stringify(store)}&&!self.hit){self.hit=1;p.${on}=was;throw new Error("made to fail")}return was.apply(this,a)}})()`;
const FAULTS = {
  "nothing goes wrong": null,
  "the worker fails after saving the message": once("IDBObjectStore", "index", "copies"),
  "the worker fails before saving it": once("IDBObjectStore", "add", "queries"),
  "the worker fails between the message and its metrics": once("IDBObjectStore", "put", "segments").replace("&&!self.hit", "&&a[0].rev===1&&!self.hit"),
  "two failures in a row": `(()=>{const p=IDBObjectStore.prototype,was=p.add;let n=2;p.add=function(...a){if(this.name==="queries"&&n){n--;throw new Error("made to fail")}return was.apply(this,a)}})()`,
  "the worker never answers": `(()=>{const p=IDBObjectStore.prototype,was=p.add;p.add=function(...a){if(this.name==="queries"){p.add=was;return {}}return was.apply(this,a)}})()`,
  "the worker is stopped by the browser as the message is sent": "stop",
  "the worker is stopped while the page loads": "load",
  "the worker fails while the page loads": "loadfail",
};
(async () => {
  const b = await launch(ext, id), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`);
  const metrics = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  const worker = async () => (await b.targets()).find((t) => t.type === "service_worker" && t.url.includes(id));
  const kill = async () => { const w = await worker(); if (w) await b.send("Target.closeTarget", { targetId: w.targetId }).catch(() => {}); return !!w; };
  await sleep(500);
  for (const [i, [name, fault]] of Object.entries(FAULTS).entries()) {
    const was = (await metrics()).length, wasQ = (await rows(dash, "queries")).length;
    let done = fault === null;
    if (fault === "loadfail") { const w = await b.attach((await worker()).targetId); await w.js(`(()=>{delete self.hit;const p=IDBObjectStore.prototype,was=p.get;p.get=function(...a){if(!self.hit){self.hit=1;p.get=was;throw new Error("made to fail")}return was.apply(this,a)}})()`); done = true; }
    const opening = chat(b, `${base}c${i}`, PAGE);
    if (fault === "load") for (let n = 0; n < 40; n++) { done = (await kill()) || done; await sleep(15); }
    const c = await opening; await sleep(400);
    for (let m = 1; m <= 3; m++) {
      if (m === 2 && fault?.startsWith("(")) { const w = await b.attach((await worker()).targetId); await w.js(`delete self.hit;${fault}`); done = true; }
      await c.js(`document.querySelector("textarea").focus()`);
      for (const ch of `message ${m}`) { await c.s("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await c.s("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); await sleep(20); }
      const sending = c.click("#send");
      if (m === 2 && fault === "stop") for (let n = 0; n < 12; n++) { done = (await kill()) || done; await sleep(3); }
      await sending; await sleep(2600);
    }
    if (name.endsWith("never answers")) await sleep(5000);
    await c.js(`dispatchEvent(new Event("pagehide"))`); await sleep(400);
    const got = (await metrics()).slice(was), said = (await rows(dash, "queries")).slice(wasQ).sort((x, y) => x.ts - y.ts), texts = said.map((q) => q.text).join("|");
    const told = got.map((r) => `${r.user_text_length}/${r.typed_chars}/${r.ai_text_length ?? "none"}`).join(" ");
    check(`${site}: ${name}`, done && texts === "message 1|message 2|message 3" && told === "9/8/15 9/8/15 9/8/15" && got.every((r, n) => r.ts === said[n].ts), `prompts: ${texts}; letters/keys/reply: ${told}${done ? "" : "; the hiccup never happened"}`);
    await c.s("Page.close").catch(() => {});
  }
  { // the tab left open overnight: looking at it again nine hours later isn't the same session going on
    const was = (await metrics()).length, worlds = [], c = await chat(b, `${base}overnight`, PAGE, (t) => t.onEvent((m) => { if (m.method === "Runtime.executionContextCreated") worlds.push(m.params.context); }));
    const say = async (text) => { await c.js(`document.querySelector("textarea").focus()`); for (const ch of text) { await c.s("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await c.s("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); await sleep(20); } await c.click("#send"); await sleep(2600); };
    await say("message 1");
    const own = worlds.filter((w) => w.origin.includes(id) || w.auxData?.type === "isolated").at(-1);
    await c.s("Runtime.evaluate", { contextId: own.id, expression: `Date.now=((was)=>()=>was()+9*3600000)(Date.now);0` });
    await c.js(`dispatchEvent(new Event("blur"));dispatchEvent(new Event("focus"))`); await c.click("main"); await sleep(1300);
    await say("message 2"); await c.js(`dispatchEvent(new Event("pagehide"))`); await sleep(400);
    const [x, y] = (await metrics()).slice(was);
    check(`${site}: a tab opened again nine hours later`, x.last_ts - x.ts < 60000 && y.ts - x.ts > 8 * 3600000 && y.session_id === x.session_id + 1, JSON.stringify([x.last_ts - x.ts, y.ts - x.ts, x.session_id, y.session_id]));
  }
  await b.close(); fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
