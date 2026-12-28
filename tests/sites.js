// The AI's own labels on every supported site, in a real Chromium. The pages are stand-ins that use each site's
// known markers; they don't prove that the live sites still look like this.
const { ROOT, check } = require("./helpers");
const fs = require("fs"), path = require("path");
const { work, launch, sleep, until, chat, rows, settings, type } = require("./chromium");
const ext = path.join(work, "ext");
fs.cpSync(path.join(ROOT, "extension"), ext, { recursive: true });
const extId = [...require("crypto").createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const SITES = {
  chatgpt: ["https://chatgpt.com/", "/c/a1", (h) => `<div data-message-author-role="assistant">${h}</div>`],
  claude: ["https://claude.ai/new", "/chat/a1", (h) => `<div data-is-streaming="false"><div class="font-claude-message">${h}</div></div>`],
  gemini: ["https://gemini.google.com/app", "/app/a1", (h) => `<model-response><message-content>${h}</message-content></model-response>`],
};
(async () => {
  const b = await launch(ext, extId), review = `chrome-extension://${b.id}/dashboard.html`, dash = await b.open(review);
  const latest = async () => (await rows(dash, "queries")).at(-1), count = async () => (await rows(dash, "queries")).length;
  await settings(dash, { installedAt: Date.now() - 864e5, uiLang: "en", nudgesEnabled: false });
  await dash.s("Page.navigate", { url: review }); await sleep(800);
  const { AI_SITES } = await import("../extension/lib/common.js"), { TAG_INSTRUCTION } = await import("../extension/lib/activities.js");
  check("the review lists every site", JSON.stringify(Object.keys(AI_SITES)) === JSON.stringify(Object.keys(SITES)) && await dash.js(`document.querySelectorAll("#ai-setup .card").length`) === 3);

  for (const [site, [url, saved, wrap]] of Object.entries(SITES)) {
    const c = await chat(b, url, `<!doctype html><body><main></main><textarea></textarea><button id="send" type="submit">Send</button>`);
    const ask = async (text) => { const n = await count(); await type(c, text); await c.click("#send"); return until(async () => (await count()) > n, `${site}: saved`); };
    const answer = (h) => c.js(`document.querySelector("main").insertAdjacentHTML("beforeend", ${JSON.stringify(wrap(h))})`);
    await ask("write a poem about rain");
    const before = await latest();
    await c.js(`history.pushState({}, "", ${JSON.stringify(saved)})`);
    await answer("<p>Rain.</p><p>[sov:11]</p>");
    const q = await until(async () => { const r = await latest(); return r.labelledBy && r; }, `${site}: label`);
    check(`${site}: no label until its own AI gives one`, q?.site === site && q.category === "explain_teach" && before.category === null, JSON.stringify(q));
    check(`${site}: the code is hidden`, (await c.js(`[...(CSS.highlights.get("sovereign-tag") ?? [])].map((r) => r.toString()).join()`)).includes("[sov:11]"));
    await ask("write a poem about snow");
    await c.js(`(() => { const m = document.querySelector("main"); m.innerHTML = m.innerHTML; })()`); await sleep(700);
    check(`${site}: an old reply drawn again isn't a new label`, !(await latest()).labelledBy);
    await answer("<p>Snow.</p><p>[sov:5]</p>");
    check(`${site}: the new one is`, !!(await until(async () => { const r = await latest(); return r.labelledBy && r.category === "write_create"; }, `${site}: second label`)));
    if (site === "gemini") {
      const n = await count();
      await type(c, TAG_INSTRUCTION); await c.click("#send"); await sleep(700);
      check("the instruction sent as a message isn't counted", (await count()) === n);
      await ask(`${TAG_INSTRUCTION}\n\nwhat is the capital of France`);
      check("a question after it is", (await count()) === n + 1 && (await latest()).category === null, JSON.stringify(await latest()));
    }
    check(`${site}: no page errors`, !c.errors.length, c.errors.join());
  }

  await dash.js(`chrome.runtime.sendMessage({ type: "labelCheck", site: "claude", reason: "no_tag" })`);
  await dash.s("Page.navigate", { url: review }); await sleep(800);
  check("and names the AI that left out its code", /^Claude's last reply.*Claude's own settings/.test(await dash.js(`document.querySelector("#setup-claude .state").textContent`)));
  const all = await dash.js(`(async () => { const out = []; for (let n = 1; n <= 51; n++) { const { id } = await chrome.runtime.sendMessage({ type: "prompt", site: "gemini", text: "test " + n, ts: Date.now(), firstResort: false }); out.push((await chrome.runtime.sendMessage({ type: "label", site: "gemini", id, number: n })).ok); } return out; })()`);
  const { CATEGORIES, BY_NUMBER } = await import("../extension/lib/activities.js"), last = (await rows(dash, "queries")).slice(-51);
  check("the ten numbers and the old 1 to 38 are logged as one of the ten; others aren't", all.every((ok, i) => ok === !!BY_NUMBER[i + 1]) && last.every((r, i) => r.category === (BY_NUMBER[i + 1] ?? null)) && new Set(last.slice(40, 50).map((r) => r.category)).size === 10 && !all[38] && !all[50], JSON.stringify(all));
  // ChatGPT's page as it is signed out (seen 23 Dec 2026): another message box, and windows with boxes and buttons of their own.
  const live = await chat(b, "https://chatgpt.com/", `<!doctype html><body><form onsubmit="return false"><textarea name="prompt" id="mobile-composer-prompt"></textarea><button type="submit" aria-label="Send message" id="go">s</button></form><form onsubmit="return false" id="else"><button type="submit" id="other">Continue</button></form><div role="dialog"><form onsubmit="return false"><textarea id="about"></textarea><button type="submit" id="save">Save</button></form></div>`);
  const n0 = (await rows(dash, "queries")).length, more = async () => (await rows(dash, "queries")).slice(n0).map((r) => r.text ?? r.length);
  await live.js(`document.querySelector("#about").focus()`); await live.s("Input.insertText", { text: "private details about me" }); await live.key("Enter", 13); await live.click("#save"); await sleep(500);
  check("text typed into a settings window isn't a message", (await more()).length === 0, JSON.stringify(await more()));
  await type(live, "a real question"); await live.click("#other"); await live.click("#save"); await sleep(500);
  check("other buttons aren't Send", (await more()).length === 0, JSON.stringify(await more()));
  await live.click("#go"); await sleep(600);
  check("Send on the signed-out page is", (await more()).length === 1, JSON.stringify(await more()));
  // No label may be visible: not in old replies, before other text, more than once, or while paused.
  const old = await chat(b, "https://chatgpt.com/", `<!doctype html><body><main></main><textarea id="prompt-textarea"></textarea>`);
  const reply = (h) => `<div data-message-author-role="assistant">${h}</div>`, visible = () => old.js(`(() => { const hidden = [...(CSS.highlights.get("sovereign-tag") ?? [])], out = []; const w = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT); for (let t = w.nextNode(); t; t = w.nextNode()) for (let i = 0; i < t.length; i++) if (!hidden.some((r) => r.isPointInRange(t, i) && !(r.endContainer === t && r.endOffset === i))) out.push(t.data[i]); return out.join(""); })()`);
  const chatHtml = reply("<p>One</p><p>[sov:5]</p>") + reply("<p>Two [sov:<b>1</b>2]</p><p>Then much more text after the label, a list of sources and other things the site adds below its replies, well over eighty characters.</p>") + reply("<p>Three</p><p>[sov:7]</p><p>[ sov : 7 ]</p>") + "<div class='unknown'><p>Four [sov:9]</p></div>";
  await old.js(`new Promise((r) => { document.querySelector("main").innerHTML = ${JSON.stringify(chatHtml)}; requestAnimationFrame(r); })`);
  check("reopened chat: no label is drawn, not even in the first frame", !/sov|\d\]/.test(await visible()) && /One.*Two.*sources.*Three.*Four/s.test(await visible()), await visible());
  await sleep(600);
  check("nor later", !/sov|\d\]/.test(await visible()), await visible());
  await settings(dash, { paused: true });
  const off = await chat(b, "https://chatgpt.com/", `<!doctype html><body><main>${reply("<p>Five</p><p>[sov:5]</p>")}</main><textarea id="prompt-textarea"></textarea>`); await sleep(700);
  check("still hidden while paused", (await off.js(`[...(CSS.highlights.get("sovereign-tag") ?? [])].map(String).join()`)) === "[sov:5]");
  await settings(dash, { paused: false });

  // The pilot's page: records everything, offers no choices.
  await dash.s("Page.reload"); await sleep(700);
  const words = await dash.js(`document.body.innerText.toLowerCase()`);
  check("no score, goals, nudges, settings, label check, connection or helpline", !/hand-off|score|nudge|suggestion|keep doing|label is right|connect your|struggling|copilot|deepseek|mistral|survey/.test(words) && await dash.js(`!document.querySelector("input, select, a[href*=setup]")`), words);
  await settings(dash, { nudgesEnabled: true, keepText: false, researchMetrics: false, trackCopies: false, trackActivity: false, installedAt: Date.now() - 30 * 864e5 });
  const y = await chat(b); await type(y, "write my essay about rome for me"); await y.click("#send"); await sleep(400);
  await y.js(`(()=>{const d=document.createElement("div");d.dataset.messageAuthorRole="assistant";d.dataset.messageId="z1";d.textContent="Essay. [sov:5]";document.querySelector("#prompt-textarea").before(d)})()`); await sleep(1200);
  const rome = (await rows(dash, "queries")).at(-1);
  check("old settings can't switch recording off", rome.text === "write my essay about rome for me" && !!rome.signals && rome.category === "write_create", JSON.stringify(rome));
  check("and no nudge ever shows", (await rows(dash, "nudges")).length === 0);
  const pop = await b.open(`chrome-extension://${b.id}/popup.html`); check("the toolbar window has no score or suggestions", !/score|suggestion|first week/i.test(await pop.js(`document.body.innerText`))); await pop.shot("pilot-popup.png", 348, 300);
  // One export: a PDF without labels on its pages; the complete data is attached.
  for (const text of ["第一条消息：请帮我写一封邮件", "मुझे कल की बैठक के लिए मदद चाहिए", "اكتب لي رسالة قصيرة", "emoji 👩🏽‍🔬 and a\ttab", "x".repeat(3000), Array.from({ length: 900 }, (_, i) => "word" + i).join(" ")]) await dash.js(`chrome.runtime.sendMessage({ type: "prompt", site: "claude", text: ${JSON.stringify(text)}, ts: Date.now(), firstResort: false })`);
  await dash.s("Page.reload"); await sleep(700);
  check("the PDF, the labels, and delete", await dash.js(`[...document.querySelectorAll(".buttons button")].map((x) => x.dataset.key).join()`) === "export,labels,delete");
  await dash.js(`(() => { window.drawn = []; const P = OffscreenCanvasRenderingContext2D.prototype, draw = P.fillText; P.fillText = function (text, ...a) { window.drawn.push(text); return draw.call(this, text, ...a); }; const make = URL.createObjectURL; URL.createObjectURL = (blob) => { if (blob.type !== "text/csv") window.pdf = blob; return make.call(URL, blob); }; HTMLAnchorElement.prototype.click = function () { window.pdfName = this.download; }; document.querySelector("[data-key=export]").click(); })()`);
  await until(() => dash.js(`!!window.pdf`), "the PDF");
  const pdfName = await dash.js(`window.pdfName`);
  await dash.js(`window.labels = null; (() => { const make = URL.createObjectURL; URL.createObjectURL = (blob) => { if (blob.type === "text/csv") window.labels = blob; return make.call(URL, blob); }; document.querySelector("[data-key=labels]").click(); })()`);
  await until(() => dash.js(`!!window.labels`), "the labels");
  const sheet = Buffer.from(await dash.js(`new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(window.labels); })`), "base64").toString(), lines = sheet.slice(1).trimEnd().split("\r\n"), asked = (await rows(dash, "queries")).sort((a, b) => a.ts - b.ts);
  check("labels: every message once, only its number and its words", sheet.startsWith("\uFEFFnumber,prompt\r\n") && lines.length === asked.length + 1 && lines.includes("43,write my essay about rome for me") && asked.every((q, i) => (/^\d*(?=,)/.exec(lines[i + 1])[0] === "") === !q.category && lines[i + 1].includes(q.text.slice(0, 20))) && lines.includes(",मुझे कल की बैठक के लिए मदद चाहिए") && !/write_create|Write/.test(sheet), sheet.slice(0, 900));
  check("the labels' file name", (await dash.js(`window.pdfName`)) === "sovereign-labels.csv");
  const pdf = Buffer.from(await dash.js(`new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(window.pdf); })`), "base64");
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, "export.pdf"), pdf);
  const raw = pdf.toString("latin1"), offsets = [.../xref\n0 \d+\n([\s\S]*?)trailer/.exec(raw)[1].matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  check("it is a sound PDF", pdfName === "sovereign-pilot.pdf" && raw.startsWith("%PDF-1.7") && offsets.every((o, i) => raw.startsWith(`${i + 1} 0 obj`, o)) && Number(/startxref\n(\d+)/.exec(raw)[1]) === raw.indexOf("\nxref\n") + 1);
  const attached = [...raw.matchAll(/\/EmbeddedFile\/[^>]*\/Length (\d+)>>\nstream\n/g)].map((m) => require("zlib").inflateSync(pdf.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString());
  const kept = JSON.parse(attached[0]), stored = await rows(dash, "queries");
  check("the complete data is attached, with labels", kept.queries.length === stored.length && kept.queries.some((q) => q.category_number === 43) && kept.queries.at(-1).text.endsWith("word899") && attached[1].split("\n").length > 1);
  const { PRINTED } = await import("../extension/lib/pdf.js"), drawn = await dash.js(`window.drawn`), measured = (await rows(dash, "queries")).filter((q) => q.signals).length;
  const times = (m) => drawn.filter((x) => (Array.isArray(m[1]) ? x.startsWith(m[0] + ": ") : x === m[0])).length, counts = PRINTED.map(times);
  check("every metric is printed under every message that was measured", PRINTED.length === 56 && counts.every((n) => n === counts[0]) && counts[0] >= 5 && !drawn.some((x) => /^(word_match|vad_|lexicon|nudge_type|nudge_response|last_ntf)/.test(x)), `${counts.join()} of ${measured}`);
  check("with its values, rounded", drawn.includes(String("write my essay about rome for me".length) + " characters") && !drawn.some((x) => /\d\.\d{5}/.test(x)));
  check("the PDF's pages show no category", !Object.keys((await import("../extension/lib/activities.js")).CATEGORY_NUMBERS).some((n) => drawn.join(" ").includes(n)));
const { CATEGORY_NAMES } = await import("../extension/lib/activities.js"), page = await dash.js(`document.body.textContent`);
  check("the page shows no category", !Object.values(CATEGORY_NAMES).some((n) => page.includes(n)), page);
  const web = await chat(b, "https://sovereign-ai-habits.vercel.app/report", `<!doctype html><button id="ask" data-sovereign-ask="report" data-days="7">Show</button><script>addEventListener("message", (e) => { window.got = e.data; })</script>`);
  await web.click("#ask"); await until(() => web.js(`!!window.got`), "the website's answer");
  check("the website's report gets nothing in the pilot", JSON.stringify(await web.js(`window.got.reply`)) === '{"ok":false,"error":"pilot"}', JSON.stringify(await web.js(`window.got`)));

  // Setting up: once per AI, with one button.
  await dash.s("Page.reload"); await sleep(700);
  const state = (site) => dash.js(`document.querySelector("#setup-${site} .state").textContent`);
  check("an AI that labels says nothing more is needed", /^Works/.test(await state("chatgpt")), await state("chatgpt"));
  check("an instruction pasted into a chat is noticed", /only works there/.test(await state("gemini")), await state("gemini"));
  await dash.js(`navigator.clipboard.writeText = async (x) => { window.copied = x; }; chrome.tabs.create = async (x) => { window.opened = x.url; }; document.querySelector("#setup-gemini button").click()`); await sleep(500);
  check("the button copies the instruction and opens that AI's settings", (await dash.js(`window.copied`)) === TAG_INSTRUCTION && (await dash.js(`window.opened`)) === AI_SITES.gemini.open);
  check("the instruction is on the page, with a copy button, also for an AI that works", (await dash.js(`document.querySelector("#instruction textarea").value`)) === TAG_INSTRUCTION && await dash.js(`(() => { window.copied = ""; document.querySelector("[data-key=ai-copy]").click(); return window.copied.length > 1000 && !!document.querySelector("#setup-chatgpt button"); })()`));
  const guided = () => `!!document.querySelector("[data-sovereign=guide]")`, blank = `<!doctype html><body><div id="settings">Settings</div><script>window.outside = 0; addEventListener("pointerdown", () => window.outside++); addEventListener("mousedown", () => window.outside++);</script>`;
  const setup = await chat(b, "https://gemini.google.com/saved-info", blank), another = await chat(b, "https://claude.ai/settings", blank);
  await until(() => setup.js(guided()), "the steps on Gemini's page");
  check("Gemini's own page shows the steps, Claude's doesn't", !(await another.js(guided())));
  await setup.shot("guide.png", 1000, 700);
  const [gx, gy] = await setup.js(`(() => { const h = document.querySelector("[data-sovereign=guide]"); for (let y = innerHeight - 100; y > 0; y -= 6) for (let x = innerWidth - 380; x < innerWidth - 20; x += 6) if (document.elementFromPoint(x, y) === h) return [x + 60, y - 28]; return [0, 0]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await setup.s("Input.dispatchMouseEvent", { type, x: gx, y: gy, button: "left", clickCount: 1 });
  check("a click on it doesn't reach the site", gx > 0 && (await setup.js(`window.outside`)) === 0, `${gx},${gy} ${await setup.js(`window.outside`)}`);
  await dash.js(`chrome.runtime.sendMessage({ type: "guide", site: "gemini", done: true })`);
  const later = await chat(b, "https://gemini.google.com/app", blank); await sleep(500);
  check("and after Done it doesn't come back", !(await later.js(guided())));
  check("and the note goes", !/only works there/.test(await state("gemini")), await state("gemini"));
  const hello = await b.open(`chrome-extension://${b.id}/onboarding.html`); check("no welcome page to click through", (await hello.js(`location.pathname`)) === "/dashboard.html");
  await dash.shot("sites.png", 1000, 900);
  await b.close();
})();
