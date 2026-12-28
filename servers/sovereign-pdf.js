// The plugins' export: the same PDF as the browser extension's, for every desktop app on this computer. Each message with its
// metrics; categories aren't printed. The complete data goes along as two attached files, as in the extension.
// The Chromium browser that is already on the computer lays the pages out, in a throwaway profile and without scripts or
// network, because it can write every script. Without one, writePlain() does it with the PDF standard's own Latin letters.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), zlib = require("zlib"), { spawn } = require("child_process");
const store = require("./sovereign-store"), prompts = require("./sovereign-prompts"), segments = require("./sovereign-segments");
const { METRICS, NUDGE_METRICS, WHY_EMPTY, toCsv, whyEmpty } = require("./sovereign-measures"), { CATEGORY_NUMBERS, SOURCE_NAMES, cleanSignals } = require("./sovereign-labels");

const BROWSER = "chrome"; // records that came over from the extension: it makes its own PDF
const NO_LIST = ["word_match", "unmatched_token_share", "lexicon_language", "vad_polar_counts", "vad_mean"]; // as in extension/lib/pdf.js
const PRINTED = METRICS.filter(([name]) => ![...NO_LIST, ...NUDGE_METRICS].includes(name));
const UNITS = { seconds: "s", milliseconds: "ms", pixels: "px", "characters per second": "characters/s", "events per minute": "/min", characters: "characters", minutes: "min" };
const say = (v) => (v === null || v === undefined ? "–" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));
const metricList = (row) => PRINTED.map(([name, type, unit]) => {
  const v = row[name], wide = Array.isArray(type);
  return { name, wide, value: wide ? (v ? type.map((k) => `${k} ${say(v[k])}`).join(", ") : "–") : (v === null || v === undefined ? WHY_EMPTY[whyEmpty(name, row, false)] : say(v)) + (typeof v === "number" && UNITS[unit] ? ` ${UNITS[unit]}` : "") };
});
const day = (ts) => new Date(ts).toLocaleDateString("en", { dateStyle: "long" }), clock = (ts) => new Date(ts).toLocaleTimeString("en", { timeStyle: "short" });

// Every message once: its words (apps with a hook, 31 days) and its metrics, matched by their numbers.
function collect() {
  const records = store.readAll().filter((r) => r.source !== BROWSER), asked = new Map(records.filter((r) => r.type === "request" && r.ref).map((r) => [r.ref, r]));
  const measured = Object.fromEntries(Object.entries(segments.finished()).filter(([source]) => source !== BROWSER));
  const words = prompts.readAll().filter((p) => p.source !== BROWSER), key = (source, r) => `${source} ${r.session_id} ${r.segment_id}`;
  const text = new Map(words.filter((p) => Number.isInteger(p.segment_id)).map((p) => [key(p.source, p), p])), used = new Set();
  const messages = [];
  const add = (source, ts, prompt, row) => {
    const app = row?.chat ? "Claude chat" : SOURCE_NAMES[source] ?? source, s = cleanSignals(asked.get(prompt?.ref ?? String(row?.chat ?? "").replace("chat-", ""))?.signals) ?? {}, facts = [clock(ts), app];
    if (row?.chat && !prompt && row.user_text_length !== null) facts.push(`${row.user_text_length} characters`);
    if (prompt) facts.push(`${prompt.prompt.length} characters`);
    if (s.clicks) facts.push(`clicks before: ${s.clicks}`);
    if (s.typing) facts.push(`${Math.round(s.typing * 10) / 10} s typing`);
    if (s.pastes) facts.push(`pastes: ${s.pastes}`);
    messages.push({ ts, app, facts: facts.join(" · "), text: prompt?.prompt ?? null, metrics: row ? metricList(row) : null });
  };
  for (const [source, rows] of Object.entries(measured)) for (const row of rows) {
    const prompt = text.get(key(source, row));
    if (prompt) used.add(prompt);
    add(source, prompt?.ts ?? Date.parse(row.UTC_time), prompt, row);
  }
  for (const p of words) if (!used.has(p)) add(p.source, p.ts, p, null);
  messages.sort((a, b) => a.ts - b.ts);
  const apps = {};
  for (const m of messages) apps[m.app] = (apps[m.app] ?? 0) + 1;
  const copies = records.filter((r) => r.type === "copy").reduce((n, r) => n + (r.count ?? 1), 0);
  const files = [["sovereign-data.json", "application#2Fjson", JSON.stringify({ schema: "sovereign-plugin-export/1", exportedAt: new Date().toISOString(), records, prompts: words }, null, 1)], ["sovereign-metrics.csv", "text#2Fcsv", toCsv(measured, NUDGE_METRICS)]];
  return { messages, apps, copies, files };
}
const heading = ({ messages, copies, summary }) => (summary ? summary : messages.length ? `Messages: ${messages.length}. Copied answers: ${copies}. From ${day(messages[0].ts)} to ${day(messages.at(-1).ts)}.` : "No messages yet.");
const TITLE = "Your data in the Sovereign pilot";
const made = () => `Made on ${new Date().toLocaleString("en", { dateStyle: "long", timeStyle: "short" })}`;

// ---------- pages by the browser ----------
// The Chinese fonts are named because PingFang, the Mac's own choice, comes out blank in a PDF.
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function font(name) {
  for (const dir of [path.join(__dirname, "fonts"), path.join(__dirname, "..", "extension", "fonts")]) try { return fs.readFileSync(path.join(dir, name)).toString("base64"); } catch {}
  return "";
}
function html(data) {
  const face = (family, file, weight) => `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/${path.extname(file).slice(1)};base64,${font(file)})}`;
  let shown = null, out = "";
  for (const m of data.messages) {
    const small = m.metrics?.filter((x) => !x.wide) ?? [], half = Math.ceil(small.length / 2), column = (list) => `<table>${list.map((x) => `<tr><td>${esc(x.name)}<td><b>${esc(x.value)}</b>`).join("")}</table>`;
    if (store.dayKey(m.ts) !== shown) { shown = store.dayKey(m.ts); out += `<h2>${esc(day(m.ts))}</h2>`; }
    out += `<section><p class="facts">${esc(m.facts)}</p>${m.text === null ? "" : `<p class="text" dir="auto">${esc(m.text)}</p>`}${m.metrics ? `<div class="two">${column(small.slice(0, half))}${column(small.slice(half))}</div>${m.metrics.filter((x) => x.wide).map((x) => `<p class="wide">${esc(x.name)}: ${esc(x.value)}</p>`).join("")}` : `<p class="wide">No metrics were recorded for this message.</p>`}</section>`;
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${esc(data.title ?? TITLE)}</title><style>
${face("Pixel", "sovereign-pixel.woff", 400)}${face("Plex", "plex-mono-400.woff2", 400)}${face("Plex", "plex-mono-600.woff2", 600)}
@page{size:A4;margin:18mm 18mm 20mm;@bottom-right{content:counter(page);font:7.5pt Plex,monospace;color:#555}}
body{margin:0;font:8.6pt/1.5 Plex,Menlo,Consolas,"Hiragino Sans GB","Heiti SC","Microsoft YaHei","Noto Sans CJK SC",monospace;color:#111}
h1,h2{font-family:Pixel,Plex,monospace;font-weight:400;line-height:1.3;break-after:avoid}h1{font-size:23pt;margin:0 0 9pt}h2{font-size:15pt;margin:22pt 0 0}
p{margin:0}section{break-inside:avoid}.made{color:#555;margin-bottom:9pt}.facts{font-size:7.4pt;font-weight:600;color:#555;margin-top:13pt;break-after:avoid}.text{white-space:pre-wrap;overflow-wrap:anywhere;margin:2pt 0 5pt;orphans:2;widows:2}
.two{display:flex;gap:12pt;break-inside:avoid;font-size:6.6pt;line-height:1.5}table{flex:1 1 0;min-width:0;border-collapse:collapse;table-layout:fixed}td{padding:0;color:#555;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:51%}b{font-weight:600;color:#111}.wide{font-size:6.6pt;color:#333;margin-top:2pt;break-inside:avoid}
</style><h1>${esc(data.title ?? TITLE)}</h1><p class="made">${esc(made())}</p><p>${esc(heading(data))}</p>${Object.entries(data.apps).map(([a, n]) => `<p>${esc(a)}: ${n}</p>`).join("")}${out}</html>`;
}
function browsers() {
  if (process.env.SOVEREIGN_PDF_BROWSER !== undefined) return process.env.SOVEREIGN_PDF_BROWSER ? [process.env.SOVEREIGN_PDF_BROWSER] : [];
  const home = os.homedir(), e = process.env;
  const all = process.platform === "darwin" ? ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"].flatMap((n) => ["/Applications", path.join(home, "Applications")].map((d) => path.join(d, `${n}.app`, "Contents", "MacOS", n)))
    : process.platform === "win32" ? [e.PROGRAMFILES, e["PROGRAMFILES(X86)"], e.LOCALAPPDATA].filter(Boolean).flatMap((d) => ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"].map((f) => path.join(d, f)))
    : (e.PATH || "/usr/bin").split(":").flatMap((d) => ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"].map((n) => path.join(d, n)));
  return all.filter((f) => fs.existsSync(f)).slice(0, 2);
}
// Driven over a private pipe: --print-to-pdf never finishes in some versions (seen in Chrome for Testing 151, 23 Dec 2026).
async function printed(browser, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sovereign-pdf-")), page = path.join(dir, "page.html");
  let run, late;
  try {
    fs.writeFileSync(page, html(data), { mode: 0o600 });
    run = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain", `--user-data-dir=${path.join(dir, "profile")}`, "--remote-debugging-pipe", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true });
    const [, , , to, from] = run.stdio, waiting = new Map(), chunks = [];
    let id = 0, loaded;
    const load = new Promise((ok) => { loaded = ok; });
    const got = (text) => { const m = JSON.parse(text); if (m.method === "Page.loadEventFired") loaded(); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); } };
    from.on("data", (b) => { let i; while ((i = b.indexOf(0)) >= 0) { chunks.push(b.subarray(0, i)); got(Buffer.concat(chunks.splice(0)).toString()); b = b.subarray(i + 1); } if (b.length) chunks.push(b); });
    const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, [ok, no]); to.write(JSON.stringify({ id, method, params, sessionId }) + "\0"); });
    const failed = new Promise((_, no) => {
      late = setTimeout(() => no(new Error("the browser took too long")), 20000 + Math.min(25000, data.messages.length * 15));
      for (const s of [to, from, run]) s.on("error", no);
      run.on("exit", (code) => no(new Error(`the browser stopped (${code})`)));
    });
    failed.catch(() => {});
    return await Promise.race([failed, (async () => {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      await send("Page.enable", {}, sessionId);
      await send("Page.navigate", { url: require("url").pathToFileURL(page).href }, sessionId);
      await load;
      return Buffer.from((await send("Page.printToPDF", { preferCSSPageSize: true }, sessionId)).data, "base64");
    })()]);
  } finally {
    clearTimeout(late);
    if (run?.pid && run.exitCode === null && run.signalCode === null) { const gone = new Promise((r) => run.on("exit", r)); run.kill("SIGKILL"); await gone; }
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  }
}

// ---------- pages without a browser ----------
const WIN = { "€": 128, "‚": 130, "ƒ": 131, "„": 132, "…": 133, "†": 134, "‡": 135, "ˆ": 136, "‰": 137, "Š": 138, "‹": 139, "Œ": 140, "Ž": 142, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "˜": 152, "™": 153, "š": 154, "›": 155, "œ": 156, "ž": 158, "Ÿ": 159 };
function writePlain(data) { // Courier: every letter is 0.6 em wide. What it can't write becomes "?"; the attached file has the exact words.
  const pages = [[]], W = 595, H = 842, EDGE = 52;
  let y = H - EDGE, missing = false;
  const code = (s) => [...s.normalize("NFC")].map((c) => { const n = c.codePointAt(0), b = n === 9 ? 32 : (n >= 32 && n < 127) || (n >= 160 && n < 256) ? n : WIN[c]; if (!b) missing = true; const l = String.fromCharCode(b ?? 63); return /[\\()]/.test(l) ? `\\${l}` : l; }).join("");
  const put = (s, x, size, bold, grey) => pages.at(-1).push(`BT /${bold ? "B" : "R"} ${size} Tf ${grey} g ${x.toFixed(1)} ${y.toFixed(1)} Td (${code(s)}) Tj ET`);
  const room = (h) => { if (y - h < EDGE) { pages.push([]); y = H - EDGE; } y -= h; };
  const write = (text, { size = 8.6, bold = false, grey = 0.07, before = 0, keep = 0 } = {}) => {
    const wide = Math.floor((W - 2 * EDGE) / (size * 0.6));
    if (y - before - keep < EDGE) { pages.push([]); y = H - EDGE; } else y -= before;
    for (const part of text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").split("\n")) {
      let rest = [...part];
      do {
        let n = rest.length;
        if (n > wide) { n = wide; for (let i = wide; i > wide / 2; i--) if (rest[i] === " ") { n = i; break; } }
        room(size * 1.5);
        put(rest.slice(0, n).join(""), EDGE, size, bold, grey);
        rest = rest.slice(rest[n] === " " ? n + 1 : n);
      } while (rest.length);
    }
  };
  write(data.title ?? TITLE, { size: 20, bold: true });
  write(made(), { grey: 0.33, before: 8 });
  write(heading(data), { before: 8 });
  for (const [a, n] of Object.entries(data.apps)) write(`${a}: ${n}`);
  let shown = null;
  for (const m of data.messages) {
    if (store.dayKey(m.ts) !== shown) { shown = store.dayKey(m.ts); write(day(m.ts), { size: 14, bold: true, before: 20, keep: 60 }); }
    write(m.facts, { size: 7.4, bold: true, grey: 0.33, before: 12, keep: 40 });
    if (m.text !== null) write(m.text, { before: 2 });
    if (!m.metrics) { write("No metrics were recorded for this message.", { size: 6.6, grey: 0.33, before: 3 }); continue; }
    const small = m.metrics.filter((x) => !x.wide), half = Math.ceil(small.length / 2), column = (W - 2 * EDGE) / 2;
    y -= 4;
    for (let i = 0; i < half; i++) { room(9.9); for (const [c, x] of [small[i], small[i + half]].entries()) if (x) { put(x.name, EDGE + c * column, 6.6, false, 0.33); put(x.value, EDGE + c * column + 118, 6.6, true, 0.07); } }
    for (const x of m.metrics) if (x.wide) write(`${x.name}: ${x.value}`, { size: 6.6, grey: 0.2, before: 2 });
  }
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + 2 * i} 0 R`).join(" ")}]>>`, ...["Courier", "Courier-Bold"].map((f) => `<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`)];
  for (const [i, ops] of pages.entries()) {
    const body = zlib.deflateSync(Buffer.from([...ops, `BT /R 7.5 Tf 0.33 g ${W - EDGE - 15} 30 Td (${i + 1}) Tj ET`].join("\n"), "latin1"));
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</R 3 0 R/B 4 0 R>>>>/Contents ${6 + 2 * i} 0 R>>`, `<</Filter/FlateDecode/Length ${body.length}>>\nstream\n${body.toString("latin1")}\nendstream`);
  }
  let pdf = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
  const at = objects.map((o, i) => { const here = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return here; }), index = pdf.length;
  pdf += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${index}\n%%EOF\n`;
  return { pdf: Buffer.from(pdf, "latin1"), missing };
}

// Adds the files the way the PDF standard describes for changes: new objects and a new index after the old end.
function attach(pdf, files) {
  const old = pdf.toString("latin1"), prev = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(old)?.[1], tail = old.slice(old.lastIndexOf("trailer")), root = /\/Root\s+(\d+)\s+0\s+R/.exec(tail)?.[1], size = Number(/\/Size\s+(\d+)/.exec(tail)?.[1]);
  const catalog = root && new RegExp(`(?:^|[\\r\\n])${root} 0 obj\\s*<<([\\s\\S]*?)>>\\s*endobj`).exec(old)?.[1];
  if (!prev || !size || !catalog || !/\/Catalog/.test(catalog) || /\/Names\b/.test(catalog)) throw new Error("unexpected PDF");
  const keep = ["Info", "ID"].map((k) => (k === "ID" ? /\/ID\s*\[[^\]]*\]/ : /\/Info\s+\d+\s+0\s+R/).exec(tail)?.[0] ?? "").join("");
  const parts = [pdf, Buffer.from("\n")], at = [];
  let length = pdf.length + 1;
  const add = (n, dict, stream) => { at.push([n, length]); for (const b of [Buffer.from(`${n} 0 obj\n${dict}\n`, "latin1"), ...(stream ? [Buffer.from("stream\n"), stream, Buffer.from("\nendstream\n")] : []), Buffer.from("endobj\n")]) { parts.push(b); length += b.length; } };
  add(Number(root), `<<${catalog}/Names<</EmbeddedFiles<</Names[${files.map(([name], i) => `(${name})${size + 2 * i} 0 R`).join("")}]>>>>>>`);
  for (const [i, [name, type, data]] of files.entries()) {
    const body = zlib.deflateSync(Buffer.from(data));
    add(size + 2 * i, `<</Type/Filespec/F(${name})/UF(${name})/EF<</F ${size + 2 * i + 1} 0 R>>>>`);
    add(size + 2 * i + 1, `<</Type/EmbeddedFile/Subtype/${type}/Filter/FlateDecode/Length ${body.length}>>`, body);
  }
  parts.push(Buffer.from(`xref\n${at.map(([n, o]) => `${n} 1\n${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${size + 2 * files.length}/Root ${root} 0 R/Prev ${prev}${keep}>>\nstartxref\n${length}\n%%EOF\n`, "latin1"));
  return Buffer.concat(parts);
}

// Every prompt from the desktop apps, oldest first: its label's number (empty without one) and its words, as in the
// extension's labelsCsv(). A label counts only for the message whose reference it carries: one matched by time could be
// another chat's. An apostrophe goes in front of words that a spreadsheet would run as a formula.
function labels() {
  const given = new Map(store.readAll().filter((r) => r.type === "request" && r.ref && r.category).map((r) => [`${r.source} ${r.ref}`, CATEGORY_NUMBERS[r.category]]));
  const cell = (s) => { const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; };
  const mine = prompts.readAll().filter((p) => p.source !== BROWSER), had = new Set(mine.map((p) => p.ref));
  const first = Math.min(...mine.filter((p) => p.ref).map((p) => p.ts)); // from when prompts were saved with their reference
  // Chats in the cloud: their words aren't on this computer, only their label.
  const chats = store.readAll(Date.now() - prompts.DAYS * store.DAY).filter((r) => r.type === "request" && (r.chat === true || (/^claude/.test(r.source) && r.ts > first)) && r.ref && !had.has(r.ref) && had.add(r.ref)); // before 3.4.9 they weren't marked
  const inChat = new Set(store.readAll().filter((r) => r.chat === true).map((r) => r.ref));
  const list = [...mine.map((p) => ({ chat: inChat.has(p.ref), ts: p.ts, source: p.source, number: given.get(`${p.source} ${p.ref}`) ?? "", text: p.prompt })), ...chats.map((r) => ({ ts: r.ts, source: r.source, chat: true, number: CATEGORY_NUMBERS[r.category] ?? "", text: "[Claude chat message: its words aren't on this computer]" }))].sort((a, b) => a.ts - b.ts);
  const rows = list.map((p) => [p.number, cell(p.text)]);
  return { list, csv: `\uFEFF${["number,prompt", ...rows.map((r) => r.join(","))].join("\r\n")}\r\n`, messages: rows.length, without: rows.filter((r) => r[0] === "").length };
}
// The same as pages, for "give pdf".
function labelPages() {
  const l = labels(), messages = l.list.map((p) => ({ ts: p.ts, facts: `${p.number === "" ? "no label" : `Label ${p.number}`} · ${clock(p.ts)} · ${p.chat ? "Claude chat" : SOURCE_NAMES[p.source] ?? p.source}`, text: p.text, metrics: [] }));
  return { title: "Your labels in the Sovereign pilot", summary: `Messages: ${l.messages}. Without a label: ${l.without}.`, messages, apps: {}, files: [["sovereign-labels.csv", "text#2Fcsv", l.csv]] };
}
function saveLabels(wanted) {
  if (!store.EDITION.recordAll) throw new Error("The labels file is part of the pilot version. Here, use: sovereign export");
  const l = labels();
  return { saved_to: place(l.csv, wanted, "sovereign-labels-desktop", "csv"), messages: l.messages, without_label: l.without };
}

// Saves the file where downloads go, like the extension's, and never over another file.
function place(pdf, wanted, name = "sovereign-pilot-desktop", kind = "pdf") {
  if (wanted) { fs.writeFileSync(wanted, pdf, { mode: 0o600 }); return path.resolve(wanted); }
  let problem;
  for (const dir of process.env.SOVEREIGN_PDF_DIR ? [process.env.SOVEREIGN_PDF_DIR] : [path.join(os.homedir(), "Downloads"), os.homedir()]) {
    for (let i = 0; i < 1000; i++) {
      const file = path.join(dir, `${name}${i ? ` (${i})` : ""}.${kind}`);
      try { fs.writeFileSync(file, pdf, { mode: 0o600, flag: "wx" }); return file; } catch (e) { if (e.code !== "EEXIST") { problem = e; break; } }
    }
  }
  throw problem ?? new Error("The file couldn't be saved.");
}
async function savePdf(wanted) {
  if (!store.EDITION.recordAll) throw new Error("The PDF is part of the pilot version. Here, use: sovereign export");
  let missing = false;
  const make = async (data) => {
    for (const b of browsers()) try { return attach(await printed(b, data), data.files); } catch {}
    const plain = writePlain(data); missing ||= plain.missing;
    return attach(plain.pdf, data.files);
  };
  const data = collect(), saved_to = place(await make(data), wanted);
  let labelled = {};
  if (!wanted) try { const l = labelPages(); labelled = { labels_saved_to: place(await make(l), null, "sovereign-labels-desktop"), without_label: labels().without }; } catch (e) { labelled = { labels_problem: String(e.message) }; }
  return { saved_to, ...labelled, messages: data.messages.length, by_app: data.apps, ...(missing ? { note: "Some characters couldn't be written on the pages because there is no Chrome, Edge or Brave on this computer. They are complete in the attached file." } : {}) };
}
module.exports = { labelPages, savePdf, saveLabels, labels, PRINTED, collect, printed, attach, writePlain, html };
