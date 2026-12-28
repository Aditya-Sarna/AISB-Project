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
function putExtension(from) { fs.rmSync(ext, { recursive: true, force: true }); fs.cpSync(from, ext, { recursive: true }); fs.writeFileSync(path.join(ext, "pilot.json"), process.env.SOVEREIGN_EDITION); } // the public version; the pilot: sites.js, pilot-browser.js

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
  await settings(dash, { installedAt: Date.now() - 8 * 864e5, goals: ["write_create", "decide_plan"], uiLang: "en", keepText: false, researchMetrics: false }); // the pilot version starts with both on: pilot-browser.js
  const reply = (page, id, html) => page.js(`(()=>{const d=document.createElement("div");d.dataset.messageAuthorRole="assistant";d.dataset.messageId=${JSON.stringify(id)};d.innerHTML=${JSON.stringify(html)};document.querySelector("#prompt-textarea").before(d)})()`);

  const c = await chat(b), start = (await rows(dash, "queries")).length;
  await type(c, "write my essay about the french revolution for me"); await c.key("Enter", 13);
  const q = await until(async () => { const r = await rows(dash, "queries"); return r.length > start && r.at(-1); }, "message saved");
  check("message saved without a label or its text", q?.category === null && q.firstResort === true && !("text" in q), JSON.stringify(q));
  check("behaviour recorded as counts", q && ["clicks", "switches", "away", "typing", "pastes", "gap"].every((k) => Number.isFinite(q.signals?.[k])) && Object.keys(q.signals).length === 6, JSON.stringify(q?.signals));
  await sleep(500);
  check("no nudge before the AI has labelled it", await c.js(`!document.querySelector("[data-sovereign=toast]")`));
  await reply(c, "first", "<p>Essay.</p><p>[sov:5]</p>");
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
  const want = async () => { const [a, d, e] = [await rows(dash, "queries"), await rows(dash, "copies"), await rows(dash, "nudges")]; return a.length + d.length + e.length + e.filter((x) => x.response).length + a.filter((x) => x.labelledBy).length; };
  check("history shared", saved().length === await want(), `${saved().length} vs ${await want()}`);
  await type(c, "should i move to another city?"); await c.click("#send");
  check("new messages follow by themselves, once each", !!(await until(async () => saved().length === await want(), "sync")) && new Set(saved().map((r) => r.uid)).size === saved().length);
  check("no message text on disk", !/french revolution|photosynthesis|another city/.test(JSON.stringify(saved())));

  // ---------- the AI's own labels, in ChatGPT (the other sites: sites.js) ----------
  const answer = (id, text) => c.js(`(()=>{const d=document.createElement("div");d.dataset.messageAuthorRole="assistant";d.dataset.messageId=${JSON.stringify(id)};d.innerHTML=${JSON.stringify(text)};document.querySelector("#prompt-textarea").before(d)})()`);
  const latest = async () => (await rows(dash, "queries")).at(-1), ask2 = async (text) => { const n = (await rows(dash, "queries")).length; await type(c, text); await c.click("#send"); await until(async () => (await rows(dash, "queries")).length > n, "saved"); };
  await dash.s("Page.navigate", { url: `${origin}/dashboard.html` }); await sleep(800);
  check("the review shows the instruction, and that labels are missing", await dash.js(`document.querySelector("[data-key=ai-instruction]").value.includes("[sov:N]") && document.querySelector("[data-key=ai-instruction]").value.length <= 1500 && !!document.getElementById("unlabelled")`));
  await ask2("write a poem about the wind");
  await answer("a1", "<p>Use [sov:1] like this.</p><p>" + "word ".repeat(40) + "</p>"); await sleep(700);
  check("a tag inside the answer isn't a label", !(await latest()).labelledBy);
  await answer("a2", "<p>Wind.</p><p>[sov:<b>1</b>1]</p>");
  const tagged = await until(async () => { const q = await latest(); return q.labelledBy === "ai" && q; }, "tag");
  check("ChatGPT's tag is the label", tagged?.category === "explain_teach" && !JSON.stringify(tagged).includes("Wind"), JSON.stringify(tagged));
  // The page can't see the extension's highlights, so compare pictures: with the tag's text removed, nothing should change.
  const picture = async () => { const r = await c.js(`(()=>{const e=document.querySelector("[data-message-id=a2] p:last-child");e.scrollIntoView();document.querySelector("textarea").blur();const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:300,height:b.height}})()`); await sleep(500); return (await c.s("Page.captureScreenshot", { clip: { ...r, scale: 1 } })).data; };
  const hidden = await picture();
  check("the page's own text is untouched", await c.js(`document.querySelector("[data-message-id=a2]").textContent === "Wind.[sov:11]"`));
  await c.js(`document.querySelector("[data-message-id=a2] p:last-child").style.visibility = "hidden"`);
  check("the tag can't be seen", hidden === await picture());
  await c.js(`document.querySelector("[data-message-id=a2] p:last-child").style.visibility = ""`);
  await c.shot("tag-hidden.png", 900, 500);
  await ask2("should i change my job?"); await sleep(900);
  check("an old reply's tag isn't used again", !(await latest()).labelledBy);
  await answer("a3", "<p>Maybe.</p><p>[sov:51]</p>"); await sleep(700);
  check("a number outside the list isn't a label", !(await latest()).labelledBy && (await latest()).category === null);
  await ask2("should i change my flat?"); await answer("a3b", "<p>Maybe.</p><p>[sov:t]</p>"); await sleep(700);
  check("a code from before 2.0 isn't a label, but stays hidden", !(await latest()).labelledBy && await c.js(`[...CSS.highlights.get("sovereign-tag")].some((r) => r.toString() === "[sov:t]")`));
  await c.js(`history.pushState({}, "", "/c/old-chat")`); await answer("a4", "<p>x</p><p>[sov:1]</p>"); await sleep(200);
  await until(async () => (await latest()).labelledBy, "first chat address");
  check("a new chat's address change is fine", (await latest()).category === "find_learn");
  await ask2("write a story about a fox"); await c.js(`history.pushState({}, "", "/c/another")`); await answer("a5", "<p>x</p><p>[sov:32]</p>"); await sleep(800);
  check("a tag in another chat isn't used", !(await latest()).labelledBy);
  await c.js(`history.pushState({}, "", "/")`); await sleep(1100);
  await ask2("write a haiku about snow"); await c.js(`history.pushState({}, "", "/c/WEB:123")`); await answer("a6", "<p>Snow</p>"); await sleep(500);
  await c.js(`history.pushState({}, "", "/c/saved")`); await answer("a7", "<p>Snow.</p><p>[sov:11]</p>");
  check("a temporary chat address doesn't lose the label", !!(await until(async () => (await latest()).labelledBy, "temporary address")));
  // the page changes: other markers, then none at all
  const mark = async (html) => c.js(`(()=>{document.querySelectorAll("[data-message-author-role],[data-new]").forEach((e)=>e.remove());const d=document.createElement("div");d.dataset.new="";d.innerHTML=${JSON.stringify(html)};document.querySelector("#prompt-textarea").before(d)})()`);
  await ask2("write a haiku about fire"); await mark(`<article data-message-role="assistant" id="n1"><p>Fire.</p><p>[sov: 1]</p><footer>Copy</footer></article>`);
  check("other reply markers work", !!(await until(async () => (await latest()).category === "find_learn" && (await latest()).labelledBy, "new markers")));
  await mark(""); await ask2("write a haiku about earth"); await mark(`<div><span>Use one: [sov:1] facts [sov:32] people</span></div>`); await sleep(700);
  check("the pasted instruction isn't a label", !(await latest()).labelledBy);
  await mark(`<div><div>Earth.</div><div><span>[sov:6]</span></div></div>`);
  check("with no markers, a tag on its own line works", !!(await until(async () => (await latest()).category === "decide_plan" && (await latest()).labelledBy, "no markers")));
  await mark("");
  // every frame while a reply is written letter by letter: is any part of the tag uncovered?
  const seen = await c.js(`(async()=>{const d=document.createElement("div");d.dataset.messageAuthorRole="assistant";d.dataset.messageId="s1";d.innerHTML="<p>Done.</p><p></p>";document.querySelector("#prompt-textarea").before(d);const p=d.lastChild,bad=[];
    for (const ch of "[sov:27]") { p.textContent += ch; await new Promise((r) => requestAnimationFrame(r)); const covered = [...(CSS.highlights.get("sovereign-tag") ?? [])].some((r) => p.contains(r.startContainer) && r.toString() === p.textContent); if (!covered) bad.push(p.textContent); } return bad; })()`);
  check("the tag is hidden in every frame, even half-written", !seen.length, JSON.stringify(seen));
  await ask2("write a haiku about air"); await answer("code", "<p>Air.</p><p>[sov:8]</p>");
  check("unclear is a label too", !!(await until(async () => (await latest()).labelledBy && (await latest()).category === "unclear", "code")));
  const viaStore = () => JSON.parse(require("child_process").execFileSync(process.execPath, ["-e", `console.log(JSON.stringify(require(${JSON.stringify(path.join(ROOT, "servers", "sovereign-store.js"))}).readAll(0)))`], { env: { ...process.env, SOVEREIGN_DIR: data } }));
  check("the corrected label reaches the computer", !!(await until(async () => { const q = (await rows(dash, "queries")).filter((r) => r.labelledBy); const s = viaStore(); return q.length === 7 && q.every((r) => s.find((x) => x.type === "request" && x.uid.endsWith(`-q${r.id}`))?.category === r.category); }, "correction")));

  await dash.s("Page.navigate", { url: `${origin}/dashboard.html` }); await sleep(800);
  check("the review shows how ChatGPT's labels are doing", /ChatGPT labelled 7 of 1\d messages/.test(await dash.js(`document.getElementById("ai-stats").textContent`)), await dash.js(`document.getElementById("ai-stats").textContent`));
  await dash.js(`chrome.runtime.sendMessage({ type: "labelCheck", site: "chatgpt", reason: "no_tag" })`); await dash.s("Page.navigate", { url: `${origin}/dashboard.html` }); await sleep(800);
  check("the review explains a missing tag", /^ChatGPT's last reply.*ChatGPT's own settings/.test(await dash.js(`document.getElementById("ai-problem")?.textContent || ""`)));
  check("weekly review shows the link and the numbers", await dash.js(`document.body.innerText.includes("Connected.")&&document.querySelectorAll("svg rect").length>=5&&document.body.innerText.includes("Write or create")||document.querySelector("svg").textContent.includes("Write or create")`));
  await dash.shot("dashboard.png", 1000, 900);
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
