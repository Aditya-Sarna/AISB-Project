// ChatGPT's cards (a clock, a chart) aren't part of the reply; everything else in a box still is.
// Run: node tests/cards.js. EXTENSION=<folder> tests another version.
const { ROOT, check } = require("./helpers"), fs = require("fs"), path = require("path");
const { work, launch, sleep, until, chat } = require("./chromium");
const ext = path.join(work, "ext");
fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const site = "chatgpt";
const P = {
  chatgpt: { url: "https://chatgpt.com/", box: '<div id="prompt-textarea" contenteditable="true"></div>', send: 'data-testid="send-button"', me: (t) => `<div data-message-author-role="user"><p>${t}</p></div><button class="mine" aria-label="Copy">c</button>`, ai: (h) => `<div data-message-author-role="assistant">${h}</div><button class="copy" data-testid="copy-turn-action-button" aria-label="Copy">c</button>` },
}[site];
const PAGE = `<!doctype html><main></main>${P.box}<button id="send" ${P.send}>Send</button>`;
const LINE = "<p>Today is <strong>Monday, 28 December 2026</strong>.</p>", svg = (n = 75) => `<svg width="${n}" height="${n}" style="flex-shrink:0"><text>12</text></svg>`;
const says = (T) => `<${T}>3:52 AM</${T}><${T}>Delhi, India (IST)</${T}><${T}>Today, +0hrs</${T}>`;
const box = (inner, css = "background:#1c1c1c;border:1px solid #444;border-radius:16px") => `<div class="card" style="width:280px;${css}">${inner}</div>`;
const row = (T, s = svg()) => `<div style="display:flex;padding:16px"><div>${says(T)}</div>${s}</div>`;
const name = (T = "span", css = "") => `<${T} role="button" tabindex="0" style="cursor:pointer;text-decoration:underline;${css}"><span>Narendra Modi</span></${T}>`, PLAIN = "font:inherit;background:none;border:0;padding:0";
const PM = (who) => `<p>The Prime Minister of India is ${who}. He has been serving since 26 May 2014.</p>`;
const CASES = [ // name, the reply, its length
  ["the clock card after the words", LINE + box(row("div")), 34],
  ["the same card with <p> in it", LINE + box(row("p")), 34],
  ["the card before the words", box(row("div")) + LINE, 34],
  ["the card in more boxes, the round corners inside", LINE + `<div><div style="width:280px;background:#1c1c1c">${box(row("div"), "border-radius:16px;overflow:hidden")}</div></div>`, 34],
  ["the drawing is a canvas", LINE + box(row("div", '<canvas width="75" height="75"></canvas>')), 34],
  ["two cards", LINE + box(row("div")) + box(row("div")), 34],
  ["a name that is a button is part of the sentence", PM(name()), 84],
  ["the same with a real <button>", PM(name("button", PLAIN)), 84],
  ["a name alone in a list", `<ul><li>${name()}</li></ul>`, 13],
  ["a name in a heading", `<h2>${name()}</h2>` + LINE, 47],
  ["a small source pill isn't", PM("Narendra Modi") + `<p>Yes.<span role="button" style="font-size:9px;background:#eee;border-radius:9px">Wikipedia</span></p>`, 88],
  ["an ordinary button in a sentence isn't", `<p>Yes.<button>Copy</button></p>`, 4],
  ["an icon button in a sentence isn't", `<p>Yes.<span role="button"><svg width="16" height="16"></svg></span></p>`, 4],
  ["a button outside the sentences isn't", LINE + `<div><span role="button">Show more</span></div>`, 34],
  ["code under a name keeps its length", `<p>By ${name()}</p><div><div><span>js</span><button>Copy</button></div><pre><code>let a = 1;</code></pre></div>`, 26],
  ["only words", LINE, 34],
  ["only a card: measured by the card", box(row("div")), 37],
  ["a coloured box with a small icon is the reply", LINE + box(`${svg(20)}<p>Mind the gap</p>`), 46],
  ["a box without a drawing is the reply", LINE + box("<p>Mind the gap</p>"), 46],
  ["a drawing without a box takes nothing away", LINE + svg() + "<p>Mind the gap</p>", 46],
  ["code in a round box beside a drawing is the reply", LINE + box(`<pre><code>let a = 1;</code></pre>${svg()}`), 44],
  ["a table and a list in such a box are the reply", LINE + box(`<ul><li>one</li></ul><table><tr><td>two</td></tr></table>${svg()}`), 40],
];
(async () => {
  const b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`), t = await chat(b, P.url, PAGE);
  const stored = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  await t.s("Page.bringToFront"); let n = 0;
  const ask = async (h) => {
    n++; const q = `question ${n}`;
    await t.js(`document.querySelector("[contenteditable]").textContent="";document.querySelector("[contenteditable]").focus()`); await t.s("Input.insertText", { text: q }); await t.click("#send");
    await t.js(`document.querySelector("[contenteditable]").textContent="";document.querySelector("main").innerHTML=${JSON.stringify(P.me(q) + P.ai(h))};1`); await sleep(2800);
  };
  const cmdC = () => t.s("Input.dispatchKeyEvent", { type: "keyDown", key: "c", code: "KeyC", modifiers: 4, windowsVirtualKeyCode: 67, commands: ["copy"] });
  const select = (sel) => t.js(`(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector(${JSON.stringify(sel)}));const s=getSelection();s.removeAllRanges();s.addRange(r)})()`);
  const newest = async () => { await t.js(`dispatchEvent(new Event("pagehide"))`); await sleep(500); return (await stored()).sort((x, y) => x.ts - y.ts).at(-1); };
  const row1 = async () => { const s = await newest(); return [s.ai_text_length, s.copy_length, s.copied_here]; };
  const is = (name, got, want) => check(`${name}: ${want}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
  for (const [name, html, length] of CASES) { await ask(html); is(name, (await row1())[0], length); }
  await ask(LINE + box(row("div")));
  await t.js(`(()=>{const x=document.querySelector("strong").firstChild,r=document.createRange();r.setStart(x,8);r.setEnd(x,24);getSelection().removeAllRanges();getSelection().addRange(r)})()`); await cmdC();
  is("16 of 34 copied (0.471)", await row1(), [34, 16, 16]);
  await sleep(600); await t.click(".copy"); is("then Copy: all of it, the date not twice", await row1(), [34, 50, 34]);
  await ask(box(row("div")) + LINE); await select("strong"); await cmdC(); is("copied after a card that stands first", await row1(), [34, 24, 24]);
  await ask(PM(name()));
  await t.js(`(()=>{const p=document.querySelector("[data-message-author-role=assistant] p"),r=document.createRange();r.setStart(p.firstChild,0);r.setEnd(p.lastChild,1);getSelection().removeAllRanges();getSelection().addRange(r)})()`); await cmdC();
  is("copied up to the first full stop (0.536)", await row1(), [84, 45, 45]);
  await b.close(); process.exit(process.exitCode ?? 0);
})().catch((e) => { console.error(e); process.exit(1); });
