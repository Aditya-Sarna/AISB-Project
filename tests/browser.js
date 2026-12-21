// The extension in a real Chromium: a stand-in ChatGPT page, nudges, copying, the pages, and the link to the
// computer. No network: the AI site is served by the test itself.
//   CHROMIUM=/path/to/chromium node tests/browser.js      (Chrome itself no longer allows --load-extension)
//   OLD_EXTENSION=/path/to/1.0.0 also tests upgrading.    SHOTS=/folder saves screenshots.
const { ROOT, check } = require("./helpers");
const fs = require("fs"), path = require("path");
const { work, profile, launch: start, sleep, until, chat, rows, settings, type } = require("./chromium");
const ext = path.join(work, "ext"), data = path.join(work, "data");
// Chromium derives an unpacked extension's ID from its folder.
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
function putExtension(from) { fs.rmSync(ext, { recursive: true, force: true }); fs.cpSync(from, ext, { recursive: true }); }

const launch = () => start(ext, extId);

(async () => {
  let b, before = 0;
  if (process.env.OLD_EXTENSION) {
    putExtension(process.env.OLD_EXTENSION);
    b = await launch();
    const c = await chat(b); await type(c, "what is the capital of France"); await c.key("Enter", 13);
    const d = await b.open(`chrome-extension://${b.id}/dashboard.html`);
    before = (await until(async () => { const r = await rows(d, "queries"); return r.length && r; }, "1.0.0 saves a message"))?.length || 0;
    await settings(d, { goals: ["delegation"] });
    await b.close();
  }
  putExtension(path.join(ROOT, "extension"));
  const mf = path.join(ext, "manifest.json"), m = JSON.parse(fs.readFileSync(mf)); // the test can't click Chrome's permission prompt
  m.permissions.push("nativeMessaging"); delete m.optional_permissions; fs.writeFileSync(mf, JSON.stringify(m));
  b = await launch();
  check("extension starts", !!b.id);
  const origin = `chrome-extension://${b.id}`;
  let dash;
  if (before) {
    dash = await b.open(`${origin}/dashboard.html`);
    check("upgrade from 1.0.0 keeps messages and settings", (await rows(dash, "queries")).length === before && await dash.js(`[...document.querySelectorAll("input[type=checkbox]")].filter(c=>c.checked&&c.dataset.key.startsWith("goal")).map(c=>c.dataset.key).join()`) === "goal-delegation");
  } else {
    check("welcome page opens on install", !!(await until(async () => (await b.targets()).some((t) => t.url === `${origin}/onboarding.html`), "welcome page")));
  }
  const running = async (page) => page.js(`navigator.serviceWorker.getRegistrations().then((r) => r.map((x) => x.active?.scriptURL.split("/").pop()).join())`);
  const hello = await b.open(`${origin}/onboarding.html`);
  await hello.shot("onboarding.png", 1000, 900);
  check("this version's worker is the one running", !!(await until(async () => (await running(hello)) === m.background.service_worker && (await hello.js(`chrome.runtime.sendMessage({ type: "bridgeDisconnect" })`))?.ok, "current worker")));
  await hello.click("#start");
  check("welcome page leads to the weekly review", !!(await until(() => hello.js(`location.pathname==="/dashboard.html"`), "dashboard")));
  dash = hello; await sleep(500);
  await settings(dash, { installedAt: Date.now() - 8 * 864e5, goals: ["substitution", "delegation"], uiLang: "en" });

  const c = await chat(b), start = (await rows(dash, "queries")).length;
  await type(c, "write my essay about the french revolution for me"); await c.key("Enter", 13);
  const q = await until(async () => { const r = await rows(dash, "queries"); return r.length > start && r.at(-1); }, "message saved");
  check("message labelled, text not kept", q?.category === "substitution" && q.firstResort === true && !("text" in q), JSON.stringify(q));
  check("behaviour recorded as counts", q && ["clicks", "switches", "away", "typing", "pastes", "gap"].every((k) => Number.isFinite(q.signals?.[k])) && Object.keys(q.signals).length === 6, JSON.stringify(q?.signals));
  check("nudge appears", !!(await until(() => c.js(`!!document.querySelector("[data-sovereign=toast]")`), "nudge")));
  await c.shot("nudge.png", 900, 500);
  await c.key("Escape", 27);
  check("Escape closes it, answer saved", (await until(async () => (await rows(dash, "nudges")).at(-1)?.response, "nudge response")) === "dismissed" && await c.js(`!document.querySelector("[data-sovereign=toast]")`));
  await c.click("#copy"); await sleep(700);
  await c.click("#copy-mine"); await sleep(300);
  check("copy button on an answer counts, on your own message doesn't", (await rows(dash, "copies")).length === 1);
  await c.js(`getSelection().selectAllChildren(document.querySelector("#answer"))`);
  await c.js(`document.execCommand("copy")`).catch(() => {}); await c.js(`document.querySelector("#answer").dispatchEvent(new ClipboardEvent("copy",{bubbles:true}))`); await sleep(400);
  check("selecting and copying an answer counts once", (await rows(dash, "copies")).length === 2, (await rows(dash, "copies")).length);
  await type(c, "thanks, explain how photosynthesis works"); await c.click("#send");
  check("a follow-up settles the copies", !!(await until(async () => (await rows(dash, "copies")).every((x) => x.followedUp === true), "follow-up")));

  const ask = (msg) => dash.js(`chrome.runtime.sendMessage(${JSON.stringify(msg)})`);
  check("not set up: says so", (await ask({ type: "bridgeConnect" })).ok === false);
  const hosts = path.join(profile, "NativeMessagingHosts"), launcher = path.join(work, "bridge.sh");
  fs.mkdirSync(hosts, { recursive: true });
  fs.writeFileSync(launcher, `#!/bin/sh\nSOVEREIGN_DIR='${data}' exec '${process.execPath}' '${path.join(ROOT, "servers", "sovereign-bridge.js")}'\n`, { mode: 0o700 });
  fs.writeFileSync(path.join(hosts, "com.sovereign.bridge.json"), JSON.stringify({ name: "com.sovereign.bridge", description: "test", path: launcher, type: "stdio", allowed_origins: [`${origin}/`] }));
  const saved = () => { try { return fs.readdirSync(path.join(data, "events")).flatMap((f) => fs.readFileSync(path.join(data, "events", f), "utf8").trim().split("\n").map((l) => JSON.parse(l))); } catch { return []; } };
  const linked = await ask({ type: "bridgeConnect" });
  check("connects to the computer", linked.ok === true, linked.error);
  const want = async () => { const [a, d, e] = [await rows(dash, "queries"), await rows(dash, "copies"), await rows(dash, "nudges")]; return a.length + d.length + e.length + e.filter((x) => x.response).length; };
  check("history shared", saved().length === await want(), `${saved().length} vs ${await want()}`);
  await type(c, "should i move to another city?"); await c.click("#send");
  check("new messages follow by themselves, once each", !!(await until(async () => saved().length === await want() && saved().some((r) => r.category === "delegation"), "sync")) && new Set(saved().map((r) => r.uid)).size === saved().length);
  check("no message text on disk", !/french revolution|photosynthesis|another city/.test(JSON.stringify(saved())));

  await dash.s("Page.navigate", { url: `${origin}/dashboard.html` }); await sleep(800);
  check("weekly review shows the link and the numbers", await dash.js(`document.body.innerText.includes("Connected.")&&document.querySelectorAll("svg rect").length>=5`));
  await dash.shot("dashboard.png", 1280, 900);
  await dash.js(`(()=>{const s=document.querySelector("[data-key=lang]");s.value="zh";s.dispatchEvent(new Event("change"))})()`); await sleep(500);
  check("language switch", await dash.js(`document.documentElement.lang==="zh"&&!/Hand-off/.test(document.body.innerText)`));
  await ask({ type: "bridgeDisconnect" });
  const pop = await b.open(`${origin}/popup.html`);
  await pop.shot("popup.png", 328, 330);
  await pop.click(".actions button:nth-child(2)"); await sleep(400);
  const n0 = (await rows(dash, "queries")).length;
  await type(c, "write me a poem about the sea"); await c.click("#send"); await sleep(700);
  check("paused: nothing recorded", (await rows(dash, "queries")).length === n0);
  check("no errors on any page", [dash, c, pop].every((p) => !p.errors.length), JSON.stringify([dash, c, pop].map((p) => p.errors)));
  await b.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
