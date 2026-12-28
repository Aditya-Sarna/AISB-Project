// Copying code: the button on a code block, the reply's own button, and selections, on every way a site may draw the block.
// Run: node tests/code.js. EXTENSION=<folder> tests another version.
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
const CODE = "let a = 1;", N = CODE.length, SAY = "Here is the code.", END = "It sets a.", ALL = SAY.length + N + END.length;
const BTN = '<button class="codecopy" type="button" aria-label="Copy">c</button>', WRAP = '<button type="button" aria-label="Enable word wrap">w</button>';
const bar = (title, b = BTN) => `<div data-markdown-copy="exclude"><div>${title}</div><div><div data-code-block-controls="true" role="presentation">${WRAP}${b}</div></div></div>`;
const signedIn = (title = "JavaScript", b = BTN) => `<div data-code-block="true" data-markdown-copy="code-block" data-language="js">${bar(title, b)}<div data-code-block-source="true" dir="ltr"><code class="code" data-language="js"><span><span>let a</span> = 1;</span></code></div></div>`;
const PRE = `<pre><code class="code">${CODE}</code></pre>`, LONG = "src/components/navigation/sidebar/index.tsx (new file, 1 line)";
const BLOCKS = { // how the block is drawn
  "ChatGPT signed in (no <pre>)": signedIn(), "the same with a long title": signedIn(LONG), "the same, its button named Copy code": signedIn("HTML", BTN.replace('"Copy"', '"Copy code"')),
  "ChatGPT signed out": `<section data-conversation-component="html-code"><div><span>HTML</span><div>${WRAP}${BTN}</div></div><div>${PRE}</div></section>`,
  "ChatGPT before: all in <pre>": `<pre><div><div>js</div><div>${BTN}</div><div><code class="code">${CODE}</code></div></div></pre>`,
  "a long title beside <pre>": `<div><div><span>${LONG}</span>${BTN}</div>${PRE}</div>`,
  "a bar without a box of its own": `<div>${BTN}</div>${PRE}`,
  "a button inside <pre>, the bar outside": `<div><div>js ${BTN}</div><pre><button type="button" aria-label="Expand">e</button><code class="code">${CODE}</code></pre></div>`,
};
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
  const row = async () => { const s = await newest(); return [s.is_code_block_copy, s.copy_length, s.ai_text_length, s.output_modality]; };
  const is = (name, got, want) => check(`${name}: ${want}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
  for (const [name, block] of Object.entries(BLOCKS)) {
    const html = `<p class="say">${SAY}</p>${block}<p>${END}</p>`;
    const loose = /beside|inside/.test(name), some = (r) => loose ? [r[0], r[1], r[3]] : r, want = some([true, N, ALL, "mixed"]); // loose: the words in the bar count as text there
    await ask(html); await t.click(".codecopy"); await sleep(600);
    is(`${name}, the block's button`, some(await row()), want);
    await ask(html); await select(".code"); await cmdC(); await sleep(600);
    is(`${name}, code selected`, some(await row()), want);
    await ask(html); await select(".say"); await cmdC(); await sleep(600);
    is(`${name}, a sentence selected`, (await row()).slice(0, 2), [false, SAY.length]);
    await ask(html); await t.click(".copy"); await sleep(600);
    is(`${name}, the reply's own button`, (await row())[0], false);
  }
  await ask(signedIn()); is("only code", await row(), [false, 0, N, "code"]);
  await t.click(".codecopy"); is("only code, copied", await row(), [true, N, N, "code"]);
  await ask(`<p>Yes. ${BTN}</p><p>More words.</p>${signedIn("js", "")}`); await t.click(".codecopy"); is("a copy button in a sentence isn't the code's", (await row())[0], false);
  await ask(`${signedIn("js", BTN.replace("codecopy", "one"))}<p>and</p>${signedIn("js", BTN.replace("codecopy", "two"))}`); await t.click(".two"); is("the second of two blocks", (await row()).slice(0, 2), [true, N]);
  await sleep(600); await t.click(".one"); { const s = await newest(); is("both: 20 of 23", [s.is_code_block_copy, s.copy_length, s.copied_here, s.ai_text_length], [true, 2 * N, 2 * N, 2 * N + 3]); }
  await b.close(); process.exit(process.exitCode ?? 0);
})().catch((e) => { console.error(e); process.exit(1); });
