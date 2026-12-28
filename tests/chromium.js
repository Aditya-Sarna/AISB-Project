// Drives a real Chromium with an extension loaded, over its debugging port. Used by browser.js and flow.js.
"use strict";
const { tmp } = require("./helpers");
const fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
const bin = require("./chromium-path");
if (!bin) { console.error("No Chromium found. Set CHROMIUM, or run: npx playwright install chromium"); process.exit(1); }
const work = fs.realpathSync(tmp()), profile = path.join(work, "profile");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 10000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { try { const v = await fn(); if (v) return v; } catch {} } console.log(`(timed out: ${what})`); return null; }
async function launch(ext, extId) {
  fs.rmSync(path.join(profile, "DevToolsActivePort"), { force: true });
  // Without the three after headless, macOS slows the browser down after a minute with the screen asleep, and wheel events get no answer.
  const p = spawn(bin, ["--headless=new", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--run-all-compositor-stages-before-draw", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank"], { stdio: "ignore" });
  const [port, ws] = (await until(() => fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8"), "browser start", 30000)).split("\n");
  const sock = new WebSocket(`ws://127.0.0.1:${port}${ws}`), waiting = new Map(), listeners = [];
  await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
  let id = 0;
  sock.onmessage = ({ data: d }) => { const m = JSON.parse(d); if (m.id) { const [ok, no] = waiting.get(m.id); waiting.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); } else listeners.forEach((l) => l(m)); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, [ok, no]); sock.send(JSON.stringify({ id, method, params, sessionId })); });
  async function attach(targetId) {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId), errors = [];
    listeners.push((m) => { if (m.sessionId === sessionId && m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
    await s("Runtime.enable");
    const js = async (expression) => { const r = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const click = async (sel) => { const [x, y] = await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); for (const type of ["mousePressed", "mouseReleased"]) await s("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
    const key = async (k, code) => { for (const type of ["keyDown", "keyUp"]) await s("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: code }); };
    const shot = async (name, w, h) => { if (!process.env.SHOTS) return; await s("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); fs.writeFileSync(path.join(process.env.SHOTS, name), Buffer.from((await s("Page.captureScreenshot", { captureBeyondViewport: true, format: "png" })).data, "base64")); };
    return { s, js, click, key, shot, errors, onEvent: (fn) => listeners.push((m) => m.sessionId === sessionId && fn(m)) };
  }
  // Once in a few hundred starts a new tab never loads its address and never answers: say so, and use another tab.
  const open = async (url, prepare, tries = 3) => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const ready = (async () => { const t = await attach(targetId); await t.s("Page.enable"); if (prepare) await prepare(t); await t.s("Page.navigate", { url }); return t; })();
    ready.catch(() => {}); let timer;
    const t = await Promise.race([ready, new Promise((r) => { timer = setTimeout(r, 20000); })]); clearTimeout(timer);
    if (t) { await sleep(700); return t; }
    console.log(`(tab never loaded: ${url})`);
    if (tries < 2) throw new Error(`no tab would load ${url}`);
    send("Target.closeTarget", { targetId }).catch(() => {});
    return open(url, prepare, tries - 1);
  };
  const targets = async () => (await send("Target.getTargets")).targetInfos;
  const worker = await until(async () => (await targets()).find((t) => t.type === "service_worker" && t.url.includes(extId)), "service worker", 20000);
  return { send, open, attach, targets, id: worker?.url.split("/")[2], close: async () => { send("Browser.close").catch(() => {}); await new Promise((r) => p.on("exit", r)); } };
}
const PAGE = `<!doctype html><body><div data-message-author-role="user"><p>mine</p><button id="copy-mine" aria-label="Copy">c</button></div>
<div data-message-author-role="assistant"><p id="answer">An answer.</p></div><button id="copy" data-testid="copy-turn-action-button">c</button>
<textarea id="prompt-textarea"></textarea><button id="send" data-testid="send-button">Send</button>`;
const chat = (b, url = "https://chatgpt.com/", html = PAGE, prepare = () => {}) => b.open(url, async (t) => {
  prepare(t);
  t.onEvent((m) => { if (m.method === "Fetch.requestPaused") t.s("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }], body: Buffer.from(html).toString("base64") }); });
  await t.s("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
});
const DB = `const db=await new Promise(r=>{const q=indexedDB.open("sovereign",1);q.onsuccess=()=>r(q.result)});const all=s=>new Promise(r=>{const q=db.transaction(s).objectStore(s).getAll();q.onsuccess=()=>r(q.result)});`;
const rows = (page, store) => page.js(`(async()=>{${DB}return await all("${store}")})()`);
const settings = (page, change) => page.js(`(async()=>{${DB}const t=db.transaction("kv","readwrite"),k=t.objectStore("kv");await new Promise(r=>{const q=k.get("settings");q.onsuccess=()=>{k.put({...q.result,...${JSON.stringify(change)}},"settings");t.oncomplete=r}})})()`);
const type = async (page, text) => { await page.js(`document.querySelector("textarea").value="";document.querySelector("textarea").focus()`); await page.s("Input.insertText", { text }); };

module.exports = { work, profile, launch, sleep, until, chat, rows, settings, type };
