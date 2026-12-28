// The pilot's export: a PDF made on this computer. The pages are drawn as pictures, so every script works without shipping
// fonts. Categories aren't printed; the complete data goes along as two attached files (owner's decision, 23 Dec 2026: the pages say nothing about either).
import { AI_SITES, dayKey } from "./common.js";
import { deriveRows, METRICS, NUDGE_METRICS, toCsv, whyEmpty } from "./measures.js";

const W = 1240, H = 1754, EDGE = 110, BODY = "\"Plex Mono\", ui-monospace, Menlo, Consolas, monospace", HEAD = `"Sovereign Pixel", ${BODY}`; // A4 at 150 dots an inch
const deflate = async (data) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());

// Every printed metric of one message, in the list's order: { name, value, wide }. An empty one says why.
// The emotion metrics need a word list, which the extension doesn't have (owner's decision, 23 Dec 2026: left out for now).
const NO_LIST = ["word_match", "unmatched_token_share", "lexicon_language", "vad_polar_counts", "vad_mean"];
export const PRINTED = METRICS.filter(([name]) => ![...NO_LIST, ...NUDGE_METRICS].includes(name));
const UNITS = { seconds: "s", milliseconds: "ms", pixels: "px", "characters per second": "characters/s", "events per minute": "/min", characters: "characters", minutes: "min" };
export function metricList(row, t) {
  const say = (v, name) => (v === null || v === undefined ? (name ? t(`why_${whyEmpty(name, row, true)}`) : "–") : typeof v === "boolean" ? t(v ? "pdf_yes" : "pdf_no") : String(v));
  return PRINTED.map(([name, type, unit]) => {
    const v = row[name], wide = Array.isArray(type);
    return { name, wide, value: wide ? (v ? type.map((k) => `${k} ${say(v[k])}`).join(", ") : "–") : say(v, name) + (typeof v === "number" && UNITS[unit] ? ` ${UNITS[unit]}` : "") };
  });
}

// Breaks text into lines that fit. Words that are too long are cut between characters.
function linesOf(ctx, text, width) {
  const out = [], sizes = new Map(), words = new Intl.Segmenter(undefined, { granularity: "word" }), letters = new Intl.Segmenter();
  const size = (s) => { let n = sizes.get(s); if (n === undefined) sizes.set(s, n = ctx.measureText(s).width); return n; };
  for (const paragraph of text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(/[\u0000-\u0009\u000b-\u001f]/g, "").split("\n")) {
    let line = "", used = 0;
    const put = (piece) => {
      const n = size(piece);
      if (used + n > width && line) { out.push(line.trimEnd()); line = ""; used = 0; if (!piece.trim()) return; }
      line += piece;
      used += n;
    };
    for (const { segment } of words.segment(paragraph)) {
      if (size(segment) <= width) put(segment);
      else for (const l of letters.segment(segment)) put(l.segment);
    }
    out.push(line.trimEnd());
  }
  return out;
}

export async function dataPdf(db, t, lang) {
  const queries = await db.since("queries"), copies = await db.since("copies");
  await Promise.all([document.fonts.load(`16px ${BODY}`), document.fonts.load(`600 16px ${BODY}`), document.fonts.load(`16px ${HEAD}`)]).catch(() => {});
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext("2d", { willReadFrequently: true }), pages = [];
  let y = 0, drawn = false;
  const clean = () => { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); y = EDGE; drawn = false; };
  const finish = async () => { // grey levels only: a page of text takes about 50 KB
    ctx.fillStyle = "#555"; ctx.font = `20px ${BODY}`; ctx.fillText(String(pages.length + 1), W - EDGE - 30, H - 60);
    const px = ctx.getImageData(0, 0, W, H).data, grey = new Uint8Array(W * H);
    for (let i = 0; i < grey.length; i++) grey[i] = (px[4 * i] + px[4 * i + 1] + px[4 * i + 2]) / 3;
    pages.push(await deflate(grey));
    clean();
  };
  const write = async (text, { size = 23, font = BODY, weight = "", color = "#111", before = 0, keep = 1 } = {}) => {
    const set = () => { ctx.font = `${weight} ${size}px ${font}`.trim(); ctx.fillStyle = color; }, high = Math.round(size * 1.5);
    set();
    const lines = linesOf(ctx, text, W - 2 * EDGE);
    y += drawn ? before : 0;
    for (const [i, line] of lines.entries()) {
      if (y + high * (i ? 1 : keep) > H - EDGE) { await finish(); set(); }
      ctx.fillText(line, EDGE, y + size);
      y += high;
      drawn = true;
    }
  };

  // Two columns; the groups of numbers get the full width below them.
  const table = async (list) => {
    const size = 17, high = 26, column = (W - 2 * EDGE) / 2, small = list.filter((m) => !m.wide), half = Math.ceil(small.length / 2);
    y += 10;
    for (let i = 0; i < half; i++) {
      if (y + high > H - EDGE) await finish();
      for (const [c, m] of [small[i], small[i + half]].entries()) if (m) {
        const x = EDGE + c * column;
        ctx.font = `${size}px ${BODY}`; ctx.fillStyle = "#555"; ctx.fillText(m.name, x, y + size);
        ctx.font = `600 ${size}px ${BODY}`; ctx.fillStyle = "#111"; ctx.fillText(m.value, x + 262, y + size, column - 272);
      }
      y += high;
      drawn = true;
    }
    for (const m of list) if (m.wide) await write(`${m.name}: ${m.value}`, { size, color: "#333", before: 4 });
  };

  clean();
  const segments = await db.segments(), rows = deriveRows(segments), at = (ts, site) => `${ts} ${site}`; // a message and its metrics have the same time
  const measured = new Map(rows.map((r) => [at(Date.parse(r.UTC_time), r.site), r]));
  const day = (ts) => new Date(ts).toLocaleDateString(lang, { dateStyle: "long" });
  await write(t("pdf_title"), { size: 48, font: HEAD });
  await write(t("pdf_made", new Date().toLocaleString(lang, { dateStyle: "long", timeStyle: "short" })), { color: "#555", before: 16 });
  await write(queries.length ? t("pdf_sum", String(queries.length), String(copies.length), day(queries[0].ts), day(queries.at(-1).ts)) : t("pdf_none"), { before: 20 });
  for (const [site, a] of Object.entries(AI_SITES)) await write(`${a.name}: ${queries.filter((q) => q.site === site).length}`, { before: 4 });
  let shown = null;
  for (const q of queries) {
    if (dayKey(q.ts) !== shown) { shown = dayKey(q.ts); await write(day(q.ts), { size: 32, font: HEAD, before: 50, keep: 4 }); }
    const s = q.signals ?? {}, facts = [new Date(q.ts).toLocaleTimeString(lang, { timeStyle: "short" }), AI_SITES[q.site]?.name ?? q.site, t("pdf_length", String(q.length))];
    if (s.clicks) facts.push(t("pdf_clicks", String(s.clicks)));
    if (s.typing) facts.push(t("pdf_typing", String(Math.round(s.typing * 10) / 10)));
    if (s.pastes) facts.push(t("pdf_pastes", String(s.pastes)));
    await write(facts.join(" · "), { size: 19, weight: "600", color: "#555", before: 30, keep: 3 });
    if (q.text) await write(q.text, { before: 4 });
    const row = measured.get(at(q.ts, q.site));
    if (row) await table(metricList(row, t)); else await write(t("pdf_unmeasured"), { size: 17, color: "#555", before: 10 });
  }
  if (drawn || !pages.length) await finish();

  const parts = [], starts = [], enc = new TextEncoder();
  let length = 0;
  const add = (data) => { const b = typeof data === "string" ? enc.encode(data) : data; parts.push(b); length += b.length; };
  const object = (n, dict, stream) => { starts[n] = length; add(`${n} 0 obj\n${stream ? dict.replace(/>>$/, `/Length ${stream.length}>>`) : dict}\n`); if (stream) { add("stream\n"); add(stream); add("\nendstream\n"); } add("endobj\n"); };
  add("%PDF-1.7\n"); add(new Uint8Array([37, 226, 227, 207, 211, 10]));
  const files = [["sovereign-data.json", "application#2Fjson", JSON.stringify(await db.exportAll(), null, 1)], ["sovereign-metrics.csv", "text#2Fcsv", toCsv({ chrome: rows }, NUDGE_METRICS)]];
  const first = 3 + 2 * files.length, ids = pages.map((_, i) => first + 3 * i);
  object(1, `<</Type/Catalog/Pages 2 0 R/Names<</EmbeddedFiles<</Names[${files.map(([name], i) => `(${name})${3 + 2 * i} 0 R`).join("")}]>>>>>>`);
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${ids.map((n) => `${n} 0 R`).join(" ")}]>>`);
  for (const [i, [name, type, data]] of files.entries()) {
    object(3 + 2 * i, `<</Type/Filespec/F(${name})/UF(${name})/EF<</F ${4 + 2 * i} 0 R>>>>`);
    object(4 + 2 * i, `<</Type/EmbeddedFile/Subtype/${type}/Filter/FlateDecode>>`, await deflate(data));
  }
  for (const [i, picture] of pages.entries()) {
    const n = ids[i];
    object(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</P ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`);
    object(n + 1, "<<>>", enc.encode("q 595 0 0 842 0 0 cm /P Do Q"));
    object(n + 2, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/FlateDecode>>`, picture);
  }
  const index = length;
  add(`xref\n0 ${starts.length}\n0000000000 65535 f \n${starts.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${starts.length}/Root 1 0 R>>\nstartxref\n${index}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
