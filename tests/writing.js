// ChatGPT's "writing blocks": a text it rewrote stands in the reply in an editable box, with a title, a Copy button and,
// for an email, a Send button. Built after a real chat (24 Dec 2026), where the reply's text was saved as the user's.
// EXTENSION=<folder> tests another version (without its manifest's key).
const { ROOT, check } = require("./helpers"), fs = require("fs"), path = require("path");
const { work, launch, sleep, until, chat, rows } = require("./chromium");
const ext = path.join(work, "ext"); fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const id = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const FIRST = "Can the channel  weigh in on whether this seems easy to follow for the pilot? There are instructions in the browser extension as well. I was also thinking of adding a short setup/how-to-use video to make things easier.";
const NEW = "Could the channel weigh in on whether this seems easy enough to follow for the pilot? There are instructions in the browser extension as well, but I was also thinking of adding a short setup/how-to-use video to make the process easier for everyone.";
const INTRO = "Here’s a slightly more natural version:", WRONG = "End every message with a note. ".repeat(47).trim();
const PAGE = (composer) => `<!doctype html><meta charset="utf-8"><body style="font:16px sans-serif"><style>.sr-only{position:absolute;width:1px;height:1px;overflow:hidden}</style><main style="padding-bottom:140px"></main><div style="position:fixed;bottom:0;left:0;right:0;height:110px;background:#eee">${composer}<button id="send" aria-label="Send">Send</button></div><script>
let k=0;const box=()=>document.querySelector("#box"),main=document.querySelector("main"),val=()=>box().value??box().textContent;
document.querySelector("#send").onclick=()=>{const t=val();if(!t.trim())return;if("value" in box())box().value="";else box().textContent="";k++;const n=k;const turn=document.createElement("div");turn.dataset.turnKey="t"+n;turn.innerHTML='<div data-user-message-bubble="true"></div>';turn.firstChild.textContent=t;main.append(turn);
setTimeout(()=>{turn.insertAdjacentHTML("beforeend",'<div data-chatgpt-assistant-response="" data-chatgpt-search-unit-key="a'+n+'"><h4 data-conversation-role="assistant" class="sr-only"><span>ChatGPT said:</span><span class="print">ChatGPT</span></h4><div data-markdown-text-style="assistant-message"><p>${INTRO}</p><div class="wb"><div class="bar"><span>Message</span><button class="wbcopy" aria-label="Copy">Copy</button><button class="wbsend" aria-label="Send">Send</button></div><div class="ProseMirror doc" contenteditable="true"><p>${NEW}</p></div></div><p>[sov:43]</p></div></div>');scrollTo(0,1e6)},400)};</script>`;
(async () => {
  const b = await launch(ext, id), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`);
  const { deriveRows } = await import(require("url").pathToFileURL(path.join(ROOT, "extension", "lib", "measures.js")));
  let seen = 0;
  for (const [name, composer] of [["textarea", `<textarea id="box" rows="3" cols="80"></textarea>`], ["rich editor", `<div id="box" class="ProseMirror" contenteditable="true" style="min-height:40px;white-space:pre-wrap"></div>`]]) {
    const c = await chat(b, "https://chatgpt.com/c/w" + seen, PAGE(composer)); await c.s("Page.bringToFront");
    const said = async () => (await rows(dash, "queries")).sort((x, y) => x.ts - y.ts).slice(seen);
    const all = async () => deriveRows(await dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`)).slice(seen);
    const k = async (key, x = {}) => { await c.s("Input.dispatchKeyEvent", { type: "keyDown", key, ...x }); await c.s("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode: x.windowsVirtualKeyCode }); await sleep(60); };
    const selectAll = () => k("a", { code: "KeyA", modifiers: 4, windowsVirtualKeyCode: 65, commands: ["selectAll"] }), back = () => k("Backspace", { code: "Backspace", windowsVirtualKeyCode: 8 });
    const type = async (t) => { for (const ch of t) await k(ch, { text: ch }); };
    const paste = async (t) => { await c.js(`(()=>{const e=document.activeElement,d=new DataTransfer();d.setData("text/plain",${JSON.stringify(t)});if(e.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true})))document.execCommand("insertText",false,${JSON.stringify(t)})})()`); await sleep(120); };
    const focus = () => c.click("#box"), last = async () => (await said()).at(-1)?.text, count = async () => (await said()).length;
    // As in the real chat: a wrong paste, deleted; the right one; then the same text pasted again and its end rewritten.
    await focus(); await paste(WRONG); await selectAll(); await back(); await paste(FIRST); await c.click("#send"); await until(async () => (await count()) === 1, "first"); await sleep(2600);
    const text = FIRST.replace("make things easier.", "") + "]\\CADCDV";
    await focus(); await paste(FIRST); for (let i = 0; i < "make things easier.".length; i++) await back(); await type("]\\CADCDV"); await c.click("#send"); await until(async () => (await count()) === 2, "second"); await sleep(2600);
    check(`${name}: the user's own words are saved, not the reply's`, (await said())[0].text === FIRST && (await said())[1].text === text, JSON.stringify((await said()).map((q) => q.text)));
    const [r1, r2] = await all();
    check(`${name}: a paste that was deleted doesn't count`, r1.paste_length === FIRST.length && r1.pasted_length === FIRST.length && r1.pasted_retention === 1 && r1.indicator_fired.pasted_unchanged, JSON.stringify([r1.paste_length, r1.pasted_length, r1.pasted_retention]));
    const words = FIRST.split(/\s+/).length;
    check(`${name}: text changed after pasting`, r2.user_text_length === text.length && r2.pasted_length === FIRST.length && Math.abs(r2.pasted_retention - (words - 3) / words) < 0.002, JSON.stringify([r2.user_text_length, text.length, r2.pasted_length, r2.pasted_retention, (words - 3) / words]));
    check(`${name}: the reply's length is what is read`, r1.ai_text_length === INTRO.length + NEW.length && r2.ai_text_length === r1.ai_text_length, JSON.stringify([r1.ai_text_length, INTRO.length + NEW.length]));
    // Inside the reply: its Copy button, typing, Enter and its Send button.
    const nth = (sel, i) => c.js(`document.querySelectorAll(".${sel}").forEach((x,i)=>x.id="${sel}"+i)`).then(() => c.click(`#${sel}${i}`));
    await nth("wbcopy", 1); await sleep(700); await nth("doc", 1); await type("ok"); await k("Enter", { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await nth("wbsend", 1); await sleep(1200);
    check(`${name}: editing or sending the reply's text isn't a message`, (await count()) === 2, JSON.stringify(await last()));
    await c.click("#box"); await paste("short"); await selectAll(); await paste("other words"); await type("!"); await c.click("#send"); await until(async () => (await count()) === 3, "third"); await sleep(300);
    const r3 = (await all())[2];
    check(`${name}: a paste replaced by another doesn't count, nor what was typed in the reply`, (await last()) === "other words!" && r3.pasted_length === 11 && (await dash.js("1")) === 1, JSON.stringify([await last(), r3.pasted_length]));
    check(`${name}: its Copy button copies only that text`, (await all())[1].copy_length === NEW.length, (await all())[1].copy_length);
    check(`${name}: no page errors`, !c.errors.length, c.errors.join()); seen += 3;
  }
  await b.close(); fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.error(e); process.exit(1); });
