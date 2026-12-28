// How often the AI was left. The browser can say "back" for a moment while the user is leaving; the first case has the times
// from a real ChatGPT row (27 Dec 2026) that said 8 for 4. REAL=1 does it with real tabs and Sovereign's popup, in a browser
// window that shows for some seconds. EXTENSION=<folder> tests another version.
const cp = require("child_process"), spawn = cp.spawn;
if (process.env.REAL) cp.spawn = (bin, args, o) => spawn(bin, [...args.filter((a) => !/headless|disable-backgrounding|disable-renderer-back|run-all-comp/.test(a)), "--window-size=900,700"], o);
const { ROOT, check } = require("./helpers"), fs = require("fs"), path = require("path");
const { work, launch, sleep, until, chat, type } = require("./chromium");
const ext = path.join(work, "ext");
fs.cpSync(process.env.EXTENSION || path.join(ROOT, "extension"), ext, { recursive: true });
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const PAGE = `<!doctype html><main></main><textarea id="prompt-textarea"></textarea><button id="send" data-testid="send-button">Send</button><script>let n=0;document.querySelector("#send").onclick=()=>{const t=document.querySelector("textarea"),m=document.querySelector("main"),k=++n;
m.insertAdjacentHTML("beforeend",'<div data-message-author-role="user" data-message-id="u'+k+'">'+t.value+'</div>');t.value="";setTimeout(()=>m.insertAdjacentHTML("beforeend",'<div data-message-author-role="assistant" data-message-id="a'+k+'"><p>An answer. <a id="link'+k+'" href="https://example.com/" onclick="event.preventDefault()">a link</a></p></div>'),200)}</script>`;
(async () => {
  const b = await launch(ext, extId), dash = await b.open(`chrome-extension://${b.id}/dashboard.html`), t = await chat(b, "https://chatgpt.com/", PAGE);
  const w = await b.attach((await b.targets()).find((x) => x.type === "service_worker" && x.url.includes(b.id)).targetId);
  const stored = () => dash.js(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("sovereign-metrics",1);q.onupgradeneeded=()=>q.result.createObjectStore("segments",{keyPath:"key"}).createIndex("ts","ts");q.onsuccess=()=>r(q.result)});const a=await new Promise(r=>{const q=db.transaction("segments").objectStore("segments").getAll();q.onsuccess=()=>r(q.result)});db.close();return a.sort((x,y)=>x.ts-y.ts)})()`);
  let sent = 0;
  const ask = async () => { await t.s("Page.bringToFront"); await type(t, `question ${++sent}`); await t.click("#send"); await sleep(2600); };
  const newest = async () => { await t.js(`dispatchEvent(new Event("pagehide"))`); await sleep(500); const s = (await stored()).sort((x, y) => x.ts - y.ts); return s.length === sent ? s.at(-1) : { rows: s.length }; };
  const is = async (name, n, more = () => true) => { const s = await newest(); check(`${name}: ${n}`, s.tab_switch_per_ten === n && more(s), JSON.stringify([s.tab_switch_per_ten, s.tab_time_spent, s.rows])); };
  const go = (id) => w.js(`chrome.tabs.update(${id},{active:true}).then(()=>1)`);
  if (process.env.REAL) {
    await ask();
    const [me, win] = await w.js(`chrome.tabs.query({active:true,lastFocusedWindow:true}).then(([x])=>[x.id,x.windowId])`);
    const other = await w.js(`chrome.tabs.create({url:"about:blank",active:false}).then((x)=>x.id)`);
    await w.js(`chrome.windows.update(${win},{focused:true}).then(()=>1)`);
    for (let i = 0; i < 2; i++) { await go(other); await sleep(1000); await go(me); await sleep(1200); }
    await is("two trips to another tab", 2);
    await w.js(`chrome.windows.update(${win},{focused:true}).then(()=>new Promise((r)=>setTimeout(r,400))).then(()=>chrome.action.openPopup()).then(()=>1)`); await sleep(1200);
    await is("Sovereign's popup is open", 2);
    const pop = await b.attach((await until(async () => (await b.targets()).find((x) => x.url.includes("popup.html")), "popup")).targetId);
    await pop.js(`setTimeout(()=>document.querySelector("button.primary").click(),50);1`); await sleep(1200);
    await is("the report is opened from it", 2);
    await go(me); await sleep(1000); await ask(); await go(other); await sleep(600);
    await is("a trip after the next message", 1);
  } else {
    // In the page, so that the times between them are exact. "-": wait that long, in ms.
    const play = (list) => t.js(`(async()=>{for(const x of ${JSON.stringify(list)})typeof x==="number"?await new Promise(r=>setTimeout(r,x)):dispatchEvent(new Event(x))})()`);
    const L = "blur", B = "focus";
    await ask(); await play([L, 4, B, 2, L, 1020, B, 850, L, 4, B, 3, L, 2470, B, 3180, L, 4, B, 49, L, 1150, B, 820, L, 18, B, 144, L, 300]); await is("the row that said 8", 4);
    await play([B]); await ask(); await play([L, 1000, B, 600, L, 1000, B]); await is("two trips of a second", 2);
    await ask(); await play([L, 20, B, 500]); await is("a moment without focus isn't leaving", 0);
    await ask(); await play([L, 400, B, 400, L, 400, B, 400, L, 400, B]); await is("three quick trips", 3);
    await ask(); await play([L, 1000, B, 20, L, 60, B]); await is("a flicker on the way back", 1);
    const ours = () => w.js(`chrome.tabs.query({}).then((l)=>Promise.allSettled(l.map((x)=>chrome.tabs.sendMessage(x.id,{type:"ours"})))).then(()=>1)`);
    await ask(); await play([L, 1000, B, 600, L, 300]); await ours(); await play([500, B, 2, L, 900, B]); await is("a trip, then Sovereign's popup and report", 1);
    await ours(); await play([400, L, 400, B]); await is("a trip after Sovereign", 2);
    await ask(); await t.click(`#link${sent}`); await play([L, 5, B, 3, L, 2000, B]); await is("time away after a link, with a flicker", 1, (s) => s.tab_time_spent > 1.9 && s.tab_time_spent < 2.4);
  }
  await b.close(); process.exit(process.exitCode ?? 0);
})().catch((e) => { console.error(e); process.exit(1); });
