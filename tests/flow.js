// The whole journey, as a person would do it: survey on the website, download, install into a throwaway home folder,
// use AI in the browser and in an app, then the combined report back on the website.
//   SITE=/path/to/site-dist node tests/flow.js        SHOTS=/folder saves screenshots
const { ROOT, check, bridge } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawnSync, spawn } = require("child_process");
const { work, profile, launch, sleep, until, chat, rows, settings, type } = require("./chromium");
const SITE = process.env.SITE, ORIGIN = "https://sovereign-ai-habits.vercel.app", MAC = process.platform === "darwin";
if (!SITE) { console.error("Set SITE to the built website (extension/site-dist in the sovereign repo)."); process.exit(1); }
const home = path.join(work, "home"), data = path.join(home, ".sovereign"), appData = MAC ? path.join(home, "Library", "Application Support") : path.join(home, ".config");
const headers = JSON.parse(fs.readFileSync(path.join(SITE, "vercel.json"))).headers[0].headers.map((h) => ({ name: h.key, value: h.value }));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff" };
const outside = [];
const site = (b, p) => b.open(ORIGIN + p, async (t) => { // the real site's files and security headers, without the network
  t.onEvent((m) => {
    if (m.method !== "Fetch.requestPaused") return;
    const u = new URL(m.params.request.url);
    if (u.origin !== ORIGIN) outside.push(u.href);
    const f = [u.pathname, `${u.pathname}.html`, `${u.pathname}/index.html`].map((x) => path.join(SITE, x)).find((x) => fs.existsSync(x) && fs.statSync(x).isFile());
    t.s("Fetch.fulfillRequest", f && u.origin === ORIGIN ? { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: TYPES[path.extname(f)] || "application/octet-stream" }, ...headers], body: fs.readFileSync(f).toString("base64") } : { requestId: m.params.requestId, responseCode: 404 });
  });
  await t.s("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
});
const ANSWERS = { role: ["student"], frequency: ["constantly"], uses: ["study", "coding"], handOver: ["admin"], keep: ["making", "finding"], stuck: ["ai"], check: ["rarely"], style: ["reflect"], perDay: ["3"] };
const overflow = (t) => t.js(`document.documentElement.scrollWidth - innerWidth`);
const mobile = (t, on) => t.s("Emulation.setDeviceMetricsOverride", { width: on ? 375 : 1200, height: 850, deviceScaleFactor: 1, mobile: false });

(async () => {
  const empty = path.join(work, "none"); fs.mkdirSync(empty); fs.writeFileSync(path.join(empty, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "none", version: "1", background: { service_worker: "w.js" } })); fs.writeFileSync(path.join(empty, "w.js"), "");
  let b = await launch(empty, "");
  // ---------- survey ----------
  const s = await site(b, "/setup"), down = path.join(work, "downloads");
  await b.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: down });
  let n = 0;
  for (; n < 12 && await s.js(`!!document.querySelector("#survey form")`); n++) {
    const id = await s.js(`document.querySelector("#survey input").name`);
    if (n === 0) { check("can't skip a single-choice question", await s.js(`document.querySelector("#survey button[type=submit]").disabled`)); await s.shot("setup-question.png", 1200, 850); await mobile(s, true); check("survey fits a phone", (await overflow(s)) <= 0, await overflow(s)); await mobile(s, false); }
    for (const v of ANSWERS[id]) await s.click(`#survey input[value="${v}"]`);
    await s.click("#survey button[type=submit]"); await sleep(80);
  }
  check("nine questions", n === 9, n);
  const code = await s.js(`document.getElementById("code")?.textContent`), P = require("../servers/sovereign-profile");
  check("the code holds the answers", JSON.stringify(P.decode(code)) === JSON.stringify(P.checkProfile({ ...Object.fromEntries(Object.entries(ANSWERS).map(([k, v]) => [k, ["uses", "handOver", "keep"].includes(k) ? v : v[0]])) })), code);
  await s.shot("setup-done.png", 1200, 850); await mobile(s, true); check("download page fits a phone", (await overflow(s)) <= 0, await overflow(s)); await mobile(s, false);
  // stand-in for the clipboard, so a test never touches the real one
  await s.js(`Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.copied = t; } } }); 0`);
  await s.click("#copy-setup"); await sleep(100);
  const line = await s.js("window.copied");
  check("one click copies the setup line", line === `curl -fsSL ${ORIGIN}/install.sh | sh -s -- ${code}`, line);
  await s.js(`const d = document.getElementById("by-download"); if (d) d.open = true; 0`);
  await s.click("#download-all");
  const zip = path.join(down, "Sovereign.zip");
  check("one click downloads everything", !!(await until(() => fs.existsSync(zip) && spawnSync("unzip", ["-tq", zip]).status === 0, "download", 20000)));
  await s.js(`document.querySelector("#told").closest("details").open = true`); await s.click("#download-skill");
  check("skill file on its own, personalised", !!(await until(() => spawnSync("unzip", ["-p", path.join(down, "sovereign-check.zip"), "sovereign-check/SKILL.md"], { encoding: "utf8" }).stdout.includes("They are a student"), "skill")));
  check("answers aren't sent anywhere", !outside.length && !(await s.js(`performance.getEntriesByType("resource").map((r) => r.name).join()`)).includes("SV1"), outside.join());
  check("no errors in the survey", !s.errors.length, s.errors.join());
  await b.close();

  // ---------- install ----------
  for (const d of [path.join(appData, "Claude"), path.join(appData, MAC ? "Google/Chrome" : "google-chrome"), path.join(home, ".codex"), path.join(home, ".gemini", "config")]) fs.mkdirSync(d, { recursive: true });
  const toml = 'model = "x"\n\n[features]\na = true\n'; fs.writeFileSync(path.join(home, ".codex", "config.toml"), toml); fs.writeFileSync(path.join(home, ".gemini", "settings.json"), "{}"); fs.writeFileSync(path.join(home, ".gemini", "config", "mcp_config.json"), "");
  spawnSync("unzip", ["-q", zip, "-d", work]);
  const env = { HOME: home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, SOVEREIGN_CLAUDE_BIN: process.env.TEST_CLAUDE_BIN || "", SOVEREIGN_APPS_DIR: path.join(work, "no-apps") };
  const inst = spawnSync(path.join(work, "Sovereign", "Install Sovereign.command"), [], { env: { ...env, SOVEREIGN_NO_OPEN: "1" }, encoding: "utf8" });
  check("installer opens with a double-click and finishes", inst.status === 0, `${inst.error || ""}${inst.stdout}${inst.stderr}`);
  for (const a of ["Claude desktop chat", "ChatGPT desktop and Codex", "Gemini CLI", "Antigravity", "Browser", ...(env.SOVEREIGN_CLAUDE_BIN ? ["Claude Code"] : [])]) check(`set up: ${a}`, new RegExp(`✓ ${a}`).test(inst.stdout), inst.stdout);
  const read = (...p) => fs.readFileSync(path.join(home, ...p), "utf8");
  const skills = [[".agents", "skills", "sovereign-check", "SKILL.md"], [".gemini", "config", "skills", "sovereign-check", "SKILL.md"], [".gemini", "extensions", "sovereign", "GEMINI.md"], [".sovereign", "app", "packages", "claude", "sovereign", "skills", "sovereign-check", "SKILL.md"]];
  check("every skill file is written for this person", skills.every((f) => /They are a student/.test(read(...f)) && /rarely check answers/.test(read(...f)) && !/Not set up yet/.test(read(...f))));
  check("Codex settings kept", read(".codex", "config.toml").startsWith(toml.trimEnd()));
  // start each app's server exactly as its settings say
  const ag = JSON.parse(read(".gemini", "config", "mcp_config.json")).mcpServers.sovereign;
  const app = (cfg) => { const p = spawn(cfg.command, cfg.args, { env: { HOME: home, PATH: "/usr/bin:/bin", ...cfg.env, SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_COPY_WATCH_CMD: "sleep 60", SOVEREIGN_COOLDOWN_MS: "0" } }); let buf = "", id = 0; const w = {}; p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); w[m.id]?.(m.result); } }); const rpc = (method, params) => new Promise((r) => { w[++id] = r; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); }); return { rpc, call: async (name, a) => (await rpc("tools/call", { name, arguments: a })).structuredContent, stop: () => p.kill() }; };
  const agy = app(ag), hi = await agy.rpc("initialize", {});
  check("apps are told who they're helping", /They are a student/.test(hi.instructions));
  const first = await agy.call("sovereign_log", { category: "write_create", task: "study" });
  check("no setup questions inside the apps", !first.setup_needed && first.counted);
  check("handed-over tasks don't count", (await agy.call("sovereign_log", { category: "write_create", task: "admin" })).counted === false);

  // ---------- the pasted line, on a computer without Node ----------
  const bare = path.join(work, "bare"), fake = path.join(work, "fake"), tgz = path.join(work, "node.tgz"), cmd = path.join(work, "Sovereign", "Install Sovereign.command");
  fs.mkdirSync(path.join(bare, ".codex"), { recursive: true }); fs.mkdirSync(fake);
  const plat = `${MAC ? "darwin" : "linux"}-${process.arch}`, inner = path.join(work, "pack", `node-v${/NODE_VERSION=(.+)/.exec(fs.readFileSync(cmd, "utf8"))[1]}-${plat}`);
  fs.mkdirSync(path.join(inner, "bin"), { recursive: true }); fs.writeFileSync(path.join(inner, "LICENSE"), ""); fs.writeFileSync(path.join(inner, "bin", "node"), `#!/bin/sh\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
  spawnSync("tar", ["-czf", tgz, "-C", path.dirname(inner), path.basename(inner)]);
  // stands in for the network: the built site, and a small stand-in for the Node download
  fs.writeFileSync(path.join(fake, "curl"), `#!/bin/sh\ncase "$2" in\n  ${ORIGIN}/*) f="${SITE}/\${2#${ORIGIN}/}" ;;\n  https://nodejs.org/*) f="${tgz}" ;;\n  *) exit 22 ;;\nesac\nif [ "$3" = "-o" ]; then cp "$f" "$4"; else cat "$f"; fi\n`, { mode: 0o755 });
  const bareEnv = { HOME: bare, PATH: `${fake}:/usr/bin:/bin`, SOVEREIGN_CLAUDE_BIN: "", SOVEREIGN_APPS_DIR: path.join(work, "no-apps"), SOVEREIGN_NO_OPEN: "1" }, sh = (c, e) => spawnSync("/bin/sh", ["-c", c], { env: e, encoding: "utf8" });
  const refused = sh(line, bareEnv);
  check("a Node download that doesn't match is refused", refused.status === 1 && /damaged/.test(refused.stdout) && !fs.existsSync(path.join(bare, ".sovereign", "node", "bin", "node")), refused.stdout + refused.stderr);
  const sum = require("crypto").createHash("sha256").update(fs.readFileSync(tgz)).digest("hex");
  fs.writeFileSync(cmd, fs.readFileSync(cmd, "utf8").replace(/want=\w+/g, `want=${sum}`));
  const added = sh(`"${cmd}"`, bareEnv);
  check("Node is added when it's missing", added.status === 0 && /✓ ChatGPT desktop and Codex/.test(added.stdout) && fs.existsSync(path.join(bare, ".sovereign", "node", "bin", "node")), added.stdout + added.stderr);
  const pasted = sh(line, { ...bareEnv, HOME: path.join(work, "bare2"), PATH: `${fake}:${path.dirname(process.execPath)}:/usr/bin:/bin` });
  check("the pasted line sets up with the answers", pasted.status === 0 && /✓ Your answers are saved/.test(pasted.stdout) && !/delete this folder/.test(pasted.stdout), pasted.stdout + pasted.stderr);

  // ---------- browser ----------
  const ext = path.join(home, "Sovereign Browser Extension"), { id } = require("../packaging/extension-key.json");
  const mf = path.join(ext, "manifest.json"), m = JSON.parse(fs.readFileSync(mf)); // the test can't click Chrome's permission prompt
  m.permissions.push("nativeMessaging"); delete m.optional_permissions; fs.writeFileSync(mf, JSON.stringify(m));
  const host = path.join(appData, MAC ? "Google/Chrome" : "google-chrome", "NativeMessagingHosts");
  fs.cpSync(host, path.join(profile, "NativeMessagingHosts"), { recursive: true });
  b = await launch(ext, id);
  check("extension gets the ID the installer linked", b.id === id, b.id);
  const page = await b.open(`chrome-extension://${id}/onboarding.html`);
  check("extension already has the answers", await until(() => page.js(`!document.querySelector("#survey") && document.querySelector("#start").className === "primary"`), "answers"));
  await page.click("#start"); await sleep(600);
  check("goals come from the survey", (await page.js(`[...document.querySelectorAll("input:checked")].filter((c) => c.dataset.key.startsWith("goal")).map((c) => c.dataset.key).sort().join()`)) === "goal-analyse_check,goal-code_computers,goal-find_learn,goal-write_create");
  let r = await site(b, "/report");
  await r.click("#report-ask");
  check("report explains itself when not connected", !!(await until(() => r.js(`document.getElementById("report-note").textContent.includes("Connect")`), "note")));
  check("connects", (await page.js(`chrome.runtime.sendMessage({ type: "bridgeConnect" })`)).ok === true);
  const c = await chat(b);
  await type(c, "write my essay about the french revolution for me"); await c.click("#send"); await sleep(300);
  await c.js(`window.dispatchEvent(new Event("blur"))`); await sleep(1200); await c.js(`window.dispatchEvent(new Event("focus"))`);
  await type(c, "what is the capital of France"); await c.click("#send");
  const last = await until(async () => { const q = await rows(page, "queries"); return q.length === 2 && q[1]; }, "messages");
  check("leaving the page and coming back is measured", last?.signals.switches >= 1 && last.signals.away >= 1 && last.signals.clicks >= 1, JSON.stringify(last?.signals));

  // ---------- report ----------
  await r.click("#report-ask");
  check("the report appears on the website", !!(await until(() => r.js(`!document.getElementById("report").hidden`), "report")), await r.js(`document.getElementById("report-note").textContent`));
  const text = await r.js(`document.getElementById("report").innerText`);
  check("it combines the browser and the apps", /ChatGPT \(browser\)/i.test(text) && /Antigravity/i.test(text), text.slice(0, 300));
  const local = JSON.parse(spawnSync(process.execPath, [path.join(data, "app", "bin", "sovereign.js"), "report", "--json"], { env, encoding: "utf8" }).stdout);
  check("same score as the command line", Number(await r.js(`document.querySelector(".number").firstChild.textContent`)) === local.reliance.score && local.total === 3 && local.notCounted === 1, JSON.stringify(local.reliance));
  check("no words from any message", !/french revolution|capital of france/i.test(text + JSON.stringify(local)));
  await r.shot("report-real.png", 1200, 900);
  await r.click("#report-example"); await sleep(300); await r.shot("report-example.png", 1200, 900);
  await mobile(r, true); check("report fits a phone", (await overflow(r)) <= 0, await overflow(r)); await r.shot("report-phone.png", 375, 850); await mobile(r, false);
  const share = path.join(work, "share.json"); spawnSync(process.execPath, [path.join(data, "app", "bin", "sovereign.js"), "share", "--out", share], { env });
  const doc = await r.s("DOM.getDocument"), { nodeId } = await r.s("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#report-file" });
  await r.s("DOM.setFileInputFiles", { nodeId, files: [share] });
  check("a report file works too", !!(await until(() => r.js(`document.querySelector(".number").firstChild.textContent === "${local.reliance.score}" && !document.getElementById("report").innerText.includes("This is an example")`), "file")));
  fs.writeFileSync(share, '{"schema":"sovereign-report/1","apps":[{"name":"<img src=x onerror=alert(1)>"}]}'); await r.s("DOM.setFileInputFiles", { nodeId, files: [share] });
  check("a bad file is refused", !!(await until(() => r.js(`document.getElementById("report-note").textContent.includes("isn't a Sovereign report")`), "refusal")));

  // ---------- changing the answers ----------
  const again = await site(b, "/setup"), next = P.encode({ ...P.decode(code), role: "developer", style: "off" });
  await again.js(`localStorage.setItem("sovereign-setup", ${JSON.stringify(next)})`); await again.s("Page.reload"); await sleep(900);
  await again.click("#extension-here button");
  check("new answers reach every app from the website", !!(await until(() => again.js(`document.getElementById("extension-note").textContent.includes("every connected app")`), "applied")) && skills.slice(0, 3).every((f) => /They are a developer/.test(read(...f))), await again.js(`document.getElementById("extension-note").textContent`));
  check("and take effect at once", (await agy.call("sovereign_log", { category: "write_create", task: "study" })).reason === "nudges_off");
  const evil = await chat(b); // any other site
  check("other websites can't ask for the report", (await evil.js(`typeof chrome === "undefined" || !chrome.runtime?.sendMessage`)));
  check("no errors, nothing fetched from elsewhere", [page, r, c, again].every((p) => !p.errors.length) && !outside.length, JSON.stringify([[page, r, c, again].map((p) => p.errors), outside]));
  agy.stop(); await b.close();

  // ---------- undo ----------
  for (const a of ["claude-desktop", "codex", "gemini-cli", "antigravity", "browser"]) spawnSync(process.execPath, [path.join(data, "app", "bin", "sovereign.js"), "uninstall", a], { env });
  check("uninstall leaves the apps as they were", read(".codex", "config.toml").trim() === toml.trim() && !/sovereign/i.test(read(".codex", "AGENTS.md") + read(".gemini", "config", "mcp_config.json")) && !fs.existsSync(path.join(home, ".gemini", "config", "rules", "sovereign.md")), read(".codex", "config.toml"));
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
