// How often a reply was copied: real clicks on Copy and real Cmd+C, one after another, against the times they were done.
// Run: node tests/copying.js chatgpt|claude|gemini. EXTENSION=<folder> tests another version.
const { ROOT, check } = require("./helpers"), fs = require("fs"), path = require("path");
const { work, launch, sleep, until, chat } = require("./chromium");
const ext = path.join(work, "ext");
fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const site = process.argv[2] || "chatgpt";
const P = {
  chatgpt: { url: "https://chatgpt.com/", box: '<div id="prompt-textarea" contenteditable="true"></div>', send: 'data-testid="send-button"', me: (t) => `<div data-message-author-role="user"><p>${t}</p></div><button class="mine" aria-label="Copy">c</button>`, ai: (h) => `<div data-message-author-role="assistant">${h}</div><button class="copy" data-testid="copy-turn-action-button" aria-label="Copy">c</button>` },
  claude: { url: "https://claude.ai/chat/1", box: '<div class="ProseMirror" contenteditable="true"></div>', send: 'aria-label="Send message"', me: (t) => `<div><div data-testid="user-message"><p>${t}</p></div><button class="mine" aria-label="Copy" data-testid="action-bar-copy">c</button></div>`, ai: (h) => `<div data-cds="AssistantMessage" data-testid="assistant-message" data-is-streaming="false"><div data-reply-words="true">${h}</div><div data-cds="MessageActions" data-find-omitted=""><button class="copy" aria-label="Copy" data-testid="action-bar-copy">c</button></div></div>` },
  gemini: { url: "https://gemini.google.com/app", box: '<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>', send: 'class="send-button"', me: (t) => `<user-query><p>${t}</p><button class="mine" aria-label="Copy prompt">c</button></user-query>`, ai: (h) => `<model-response><message-content>${h}</message-content><button class="copy" data-test-id="copy-button" aria-label="Copy">c</button></model-response>` },
}[site];
const PAGE = `<!doctype html><main></main>${P.box}<button id="send" ${P.send}>Send</button>`;
const most = (l, ms) => Math.max(0, ...l.map((a) => l.filter((b) => b >= a && b - a <= ms).length));
(async () => {
  const b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`), t = await chat(b, P.url, PAGE);
  const stored = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  await t.s("Page.bringToFront"); let n = 0;
  const ask = async () => {
    n++; const q = `question ${n}`, h = `<p class="words">An answer with some words, number ${n}.</p><pre><button class="codecopy" aria-label="Copy">c</button><code>let a = ${n};</code></pre>`;
    await t.js(`document.querySelector("[contenteditable]").textContent="";document.querySelector("[contenteditable]").focus()`); await t.s("Input.insertText", { text: q }); await t.click("#send");
    await t.js(`document.querySelector("[contenteditable]").textContent="";document.querySelector("main").innerHTML=${JSON.stringify(P.me(q) + P.ai(h))};1`); await sleep(2800);
  };
  const cmdC = () => t.s("Input.dispatchKeyEvent", { type: "keyDown", key: "c", code: "KeyC", modifiers: 4, windowsVirtualKeyCode: 67, commands: ["copy"] });
  const select = (sel) => t.js(`(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector(${JSON.stringify(sel)}));const s=getSelection();s.removeAllRanges();s.addRange(r)})()`);
  const newest = async () => { await t.js(`dispatchEvent(new Event("pagehide"))`); await sleep(500); return (await stored()).sort((x, y) => x.ts - y.ts).at(-1); };
  const is = async (name, ten, sixty) => { const s = await newest(); check(`${site}, ${name}: ${ten} and ${sixty}`, s.copy_per_ten === ten && s.copy_per_sixty === sixty, JSON.stringify([s.copy_per_ten, s.copy_per_sixty, s.copy_length])); };
  await ask(); await is("nothing copied", 0, 0);
  await t.click(".copy"); await is("one click on Copy", 1, 1);
  const at = [], did = async (f, wait) => { await sleep(wait); at.push(Date.now()); await f(); };
  await ask(); // three buttons and keys within ten seconds, then two more later
  await did(() => t.click(".copy"), 0); await did(async () => { await select(".words"); await cmdC(); }, 1200); await did(() => t.click(".codecopy"), 1200); await did(() => t.click(".copy"), 700);
  await is("four in a row", 4, 4);
  await did(() => t.click(".copy"), 11000); await did(() => t.click(".copy"), 1000);
  await is("and two more after eleven seconds", most(at, 1e4), most(at, 6e4)); check("  the times say 4 and 6", most(at, 1e4) === 4 && most(at, 6e4) === 6, at.map((x) => x - at[0]).join());
  await ask(); await t.click(".mine"); await sleep(700); await select((site === "chatgpt" ? '[data-message-author-role="user"] p' : site === "claude" ? '[data-testid="user-message"] p' : "user-query p")); await cmdC(); await is("your own message isn't a reply", 0, 0);
  await ask(); await t.js(`document.querySelector(".copy").addEventListener("click",()=>{const r=document.createRange();r.selectNodeContents(document.querySelector(".words"));getSelection().removeAllRanges();getSelection().addRange(r);document.execCommand("copy")})`); await t.click(".copy"); await is("a button that also fires a copy event", 1, 1);
  await ask(); await t.click(".copy"); await sleep(60); await t.click(".copy"); await is("a double click is one copy", 1, 1);
  await sleep(600); await t.s("Input.insertText", { text: "" }); await t.js(`document.querySelector("[contenteditable]").focus()`); await t.js(`document.querySelector("[contenteditable]").dispatchEvent(new ClipboardEvent("paste",{clipboardData:new DataTransfer(),bubbles:true,cancelable:true}))`); await is("a paste isn't a copy", 1, 1);
  await ask(); await is("the next message starts at zero", 0, 0);
  await b.close(); process.exit(process.exitCode ?? 0);
})().catch((e) => { console.error(e); process.exit(1); });
