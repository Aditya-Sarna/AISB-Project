// The plugins' PDF: the call in each package, what's on the pages, and the files inside. PILOT version only.
process.env.PILOT = "1";
const { ROOT, check, tmp } = require("./helpers");
const fs = require("fs"), path = require("path"), zlib = require("zlib"), { spawn, spawnSync } = require("child_process");
const dir = (process.env.SOVEREIGN_DIR = tmp()), out = (process.env.SOVEREIGN_PDF_DIR = tmp());
Object.assign(process.env, { SOVEREIGN_FRONT_APP_CMD: "true", SOVEREIGN_COPY_WATCH_CMD: "cat" });
const hook = (app, prompt, x) => spawnSync(process.execPath, [path.join(ROOT, "hooks", "prompt-reminder.js"), app], { input: JSON.stringify({ session_id: "s", hook_event_name: "UserPromptSubmit", prompt, ...x }), encoding: "utf8" });
const mcp = (server, calls, env = {}) => new Promise((done) => {
  const p = spawn(process.execPath, [server], { env: { ...process.env, ...env } }); let text = "";
  p.stdout.on("data", (d) => (text += d)); p.on("close", () => done(text.trim().split("\n").map((l) => JSON.parse(l))));
  p.stdin.end(calls.map((c, i) => JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...c })).join("\n") + "\n"); // closes at once: the PDF must still be saved
});
const call = (name, args = {}) => ({ method: "tools/call", params: { name, arguments: args } });
const chrome = (() => { try { return require("./chromium-path"); } catch { return null; } })();
// Reads a PDF by its indexes, newest first, as a viewer does.
function read(file) {
  const b = fs.readFileSync(file), s = b.toString("latin1"), at = new Map();
  let from = Number(/startxref\n(\d+)\n%%EOF\s*$/.exec(s)[1]), root, sound = true;
  while (from !== undefined) {
    const t = s.indexOf("trailer", from), lines = s.slice(from, t).split(/\r?\n/).slice(1), trailer = s.slice(t, s.indexOf("startxref", t));
    root ??= /\/Root\s+(\d+)/.exec(trailer)[1];
    for (let i = 0; i < lines.length && /^\d+ \d+/.test(lines[i]);) { const [a, n] = lines[i++].split(" ").map(Number); for (let k = 0; k < n; k++, i++) if (lines[i][17] === "n" && !at.has(a + k)) { const o = Number(lines[i].slice(0, 10)); at.set(a + k, o); if (!s.startsWith(`${a + k} 0 obj`, o)) sound = false; } }
    from = /\/Prev (\d+)/.exec(trailer)?.[1]; if (from !== undefined) from = Number(from);
  }
  const object = (n) => s.slice(at.get(Number(n)), s.indexOf("endobj", at.get(Number(n)))), names = /EmbeddedFiles<<\/Names\[(.*?)\]/.exec(object(root))[1], files = {};
  for (const [, name, n] of names.matchAll(/\((.*?)\)(\d+) 0 R/g)) { const o = object(/\/F (\d+) 0 R/.exec(object(n))[1]), start = at.get(Number(/\/F (\d+) 0 R/.exec(object(n))[1])) + o.indexOf("stream\n") + 7; files[name] = zlib.inflateSync(b.subarray(start, start + Number(/\/Length (\d+)/.exec(o)[1]))).toString(); }
  return { sound, files, pages: Number(/\/Count (\d+)/.exec(object(/\/Pages (\d+)/.exec(object(root))[1]))[1]), text: s };
}
(async () => {
  const words = ["plan my week, please", "हिन्दी में समझाओ 你好 مرحبا 🎻", "</p><script>document.title='x'</script> (brackets) \\ back", "long ".repeat(3000) + "END"];
  for (const [i, w] of words.entries()) { hook(["claude", "chatgpt", "cursor", "antigravity"][i], w, [{}, {}, { hook_event_name: "beforeSubmitPrompt" }, { conversationId: "s", rootConversationId: "s", hookEventName: "PreInvocation", lastUserInput: w, invocationNum: 0 }][i]); }
  hook("claude", "", { hook_event_name: "Stop", last_assistant_message: "ANSWER-TEXT" });
  hook("claude", "second message");
  const store = require("../servers/sovereign-store"), pdf = require("../servers/sovereign-pdf"), segments = require("../servers/sovereign-segments");
  store.append("claude", { type: "request", ts: Date.now(), category: "decide_plan", task: "work", ownAttempt: false, triedFirst: false });
  store.append("chrome", { type: "request", ts: Date.now(), category: "write_create", task: "work", site: "chatgpt" });
  const got = pdf.collect(), said = got.messages.map((m) => m.text).filter(Boolean);
  check("every message from every app, once, with its metrics", ["Claude", "ChatGPT", "Cursor", "Antigravity"].every((a) => got.apps[a]) && words.every((w) => said.filter((x) => x === w).length === 1) && got.messages.filter((m) => m.text === "plan my week, please" && m.metrics?.length === 56).length === 1, JSON.stringify([got.apps, said.map((x) => x.slice(0, 20))]));
  const ext = fs.readFileSync(path.join(ROOT, "extension", "lib", "pdf.js"), "utf8"), list = (s) => /NO_LIST = (\[.*?\])/.exec(s)[1];
  check("the same metrics as the extension's PDF", list(ext) === list(fs.readFileSync(path.join(ROOT, "servers", "sovereign-pdf.js"), "utf8")) && pdf.PRINTED.length === 56 && !/nudge_type|nudge_response|last_ntf_time/.test(got.files[1][2].split("\n")[0]));
  check("no dash without a reason", got.messages.every((m) => !m.metrics || (!m.metrics.some((x) => x.value === "–") && m.metrics.find((x) => x.name === "pasted_retention").value !== "")));
  // The labels: the reference in a prompt's reminder is what its label carries.
  const refs = Object.fromEntries(require("../servers/sovereign-prompts").readAll().map((p) => [p.prompt, [p.source, p.ref]]));
  for (const [w, category] of [["plan my week, please", "decide_plan"], [words[2], "code_computers"]]) store.append(refs[w][0], { type: "request", ts: Date.now(), category, task: "work", ownAttempt: false, triedFirst: false, ref: refs[w][1] });
  const l = pdf.labels(), cells = l.csv.slice(1).trimEnd().split("\r\n");
  check("labels: every desktop prompt once, only its number and its words", l.csv.startsWith("\uFEFFnumber,prompt\r\n") && l.messages === 5 && l.without === 3 && cells.length === 6 && cells.includes('45,"plan my week, please"') && cells.includes(`48,${words[2]}`) && cells.includes(`,${words[1]}`) && cells.includes(",second message") && !/decide_plan|ANSWER-TEXT/.test(l.csv), l.csv.slice(0, 300));
  const page = pdf.html(got);
  check("no categories on the pages, and no code from messages runs", !/decide_plan|write_create|Decid|categor/i.test(page.replace(/<style>[\s\S]*?<\/style>/, "")) && !page.includes("<script") && page.includes("default-src 'none'"));

  const server = path.join(ROOT, "servers", "sovereign-mcp.js"), pkgs = { claude: "claude", chatgpt: "chatgpt", cursor: "cursor", antigravity: "antigravity", gemini: "gemini" };
  const [tools, plain] = await mcp(server, [{ method: "tools/list" }, call("sovereign_pdf")], { SOVEREIGN_PDF_BROWSER: "" });
  const [t2, l1, l2] = await mcp(server, [{ method: "tools/list" }, call("sovereign_labels"), call("sovereign_labels")]), s1 = l1.result.structuredContent, s2 = l2.result.structuredContent;
  check("the labels call saves it, only for this account, never over an older one", t2.result.tools.some((t) => t.name === "sovereign_labels") && fs.readFileSync(s1.saved_to, "utf8") === l.csv && /sovereign-labels-desktop\.csv$/.test(s1.saved_to) && s2.saved_to !== s1.saved_to && s1.without_label === 3 && (process.platform === "win32" || !(fs.statSync(s1.saved_to).mode & 0o077)), JSON.stringify(s1));
  check("the pilot offers the call; the public version doesn't", tools.result.tools.some((t) => t.name === "sovereign_pdf") && !(await mcp(server, [{ method: "tools/list" }], { SOVEREIGN_EDITION: '{"recordAll":false}' }))[0].result.tools.some((t) => /^sovereign_(pdf|labels)$/.test(t.name)));
  const r = plain.result.structuredContent, a = read(r.saved_to);
  check("without a browser: a sound PDF, and it says what it couldn't write", a.sound && a.pages > 3 && !!r.note && r.messages === got.messages.length, JSON.stringify(r));
  const whole = (f) => { const d = JSON.parse(f["sovereign-data.json"]); return words.slice(0, 3).every((w) => d.prompts.some((p) => p.prompt === w)) && d.records.some((x) => x.category === "decide_plan") && !d.records.some((x) => x.source === "chrome") && f["sovereign-metrics.csv"].split("\n").length > 4 && !JSON.stringify(f).includes("ANSWER-TEXT"); };
  check("the complete data is inside", whole(a.files), Object.keys(a.files).join());
  check("only this account can read it", process.platform === "win32" || !(fs.statSync(r.saved_to).mode & 0o077));
  if (chrome) {
    const many = await Promise.all(Object.entries(pkgs).map(async ([name, d]) => [name, await mcp(path.join(ROOT, "dist", d, "sovereign", "servers", "sovereign-mcp.js"), [call("sovereign_pdf")], { SOVEREIGN_SOURCE: name, SOVEREIGN_PDF_BROWSER: chrome, SOVEREIGN_EDITION: "" })]));
    for (const [name, [m]] of many) { const x = m.result.structuredContent, p = x && read(x.saved_to); check(`${name} package: gives the PDF, made by the browser`, !!p && !x.note && p.sound && p.pages > 3 && whole(p.files) && /Skia/.test(p.text), JSON.stringify(m)); }
    check("never over an older one", new Set(many.map(([, [m]]) => m.result.structuredContent?.saved_to)).size === 5);
    if (process.env.SHOTS) for (const [to, from] of [["plugin.pdf", many[0][1][0].result.structuredContent.saved_to], ["plugin-plain.pdf", r.saved_to]]) fs.copyFileSync(from, path.join(process.env.SHOTS, to));
    for (const d of ["claude", "chatgpt", "cursor", "antigravity"]) check(`${d}: has the give-pdf skill`, /sovereign_pdf/.test(fs.readFileSync(path.join(ROOT, "dist", d, "sovereign", "skills", "give-pdf", "SKILL.md"), "utf8")));
  } else console.log("(no Chromium: the browser part wasn't tested)");
  if (chrome) {
    const many = { messages: Array.from({ length: 1500 }, (_, i) => ({ ...got.messages[0], ts: Date.now() - i * 3e6, text: `message ${i}` })), apps: { Claude: 1500 }, copies: 0, files: got.files }, t = Date.now();
    process.env.SOVEREIGN_PDF_BROWSER = chrome;
    const big = path.join(out, "big.pdf"); fs.writeFileSync(big, pdf.attach(await pdf.printed(chrome, many), many.files));
    const b = read(big); check(`1,500 messages: ${b.pages} pages in ${Date.now() - t} ms`, b.sound && b.pages > 300);
  }
  const [bad] = await mcp(server, [call("sovereign_pdf")], { SOVEREIGN_PDF_BROWSER: "/usr/bin/false" });
  check("a browser that fails doesn't lose the PDF", read(bad.result.structuredContent.saved_to).sound);
  const file = path.join(out, "mine.pdf"), line = spawnSync(process.execPath, [path.join(ROOT, "bin", "sovereign.js"), "pdf", "--out", file], { env: { ...process.env, SOVEREIGN_PDF_BROWSER: "" }, encoding: "utf8" });
  check("sovereign pdf --out", line.status === 0 && read(file).sound && line.stdout.includes("mine.pdf"), line.stderr);
  const own = path.join(out, "mine.csv"), typedIt = spawnSync(process.execPath, [path.join(ROOT, "bin", "sovereign.js"), "labels", "--out", own], { env: process.env, encoding: "utf8" });
  check("sovereign labels --out", typedIt.status === 0 && fs.readFileSync(own, "utf8") === l.csv && typedIt.stdout.includes("3 without a label"), typedIt.stderr);
  for (const d of ["claude", "chatgpt", "cursor", "antigravity"]) { const [m] = await mcp(path.join(ROOT, "dist", d, "sovereign", "servers", "sovereign-mcp.js"), [call("sovereign_labels")], { SOVEREIGN_SOURCE: d, SOVEREIGN_EDITION: "" }); check(`${d} package: gives the labels, and has the skill`, m.result.structuredContent?.messages === 5 && /sovereign_labels/.test(fs.readFileSync(path.join(ROOT, "dist", d, "sovereign", "skills", "give-labels", "SKILL.md"), "utf8")), JSON.stringify(m)); }
  const [empty] = await mcp(server, [call("sovereign_pdf")], { SOVEREIGN_DIR: tmp(), SOVEREIGN_PDF_BROWSER: "" });
  check("no messages yet: still a PDF", empty.result.structuredContent?.messages === 0 && read(empty.result.structuredContent.saved_to).sound, JSON.stringify(empty));
  const [no] = await mcp(server, [call("sovereign_pdf")], { SOVEREIGN_PDF_DIR: path.join(out, "missing") });
  check("a folder it can't write to gives an error, not a claim", no.result.isError === true);
  for (const d of [dir, out]) if (d.includes("sov-")) fs.rmSync(d, { recursive: true, force: true });
})();
