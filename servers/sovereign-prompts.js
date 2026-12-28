// The exact words of your prompts, in prompts/<source>.jsonl, with `save_prompts` on (the default in the pilot version);
// the only place where Sovereign keeps message text. Each prompt is removed 31 days after it was sent, by the next prompt, the server's
// start or its hourly check. Kept apart from the metrics, so no other export or report includes it.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const store = require("./sovereign-store");
const DIR = path.join(store.DIR, "prompts"), DAYS = 31, LOCK = ".prompts.lock";

const isOn = () => { try { const s = store.readSettings().settings; return s.promptText && !s.paused; } catch { return false; } };
const files = () => { try { return fs.readdirSync(DIR).filter((n) => /^[a-z0-9][a-z0-9-]{0,31}\.jsonl$/.test(n)); } catch { return []; } };
const parse = (line) => { try { const r = JSON.parse(line); return Number.isFinite(r?.ts) && typeof r.prompt === "string" ? r : null; } catch { return null; } };
const lines = (name) => fs.readFileSync(path.join(DIR, name), "utf8").split("\n").filter(Boolean);

// Call with the lock held. A line that can't be read has no known age, so it goes too.
function removeOld(now) {
  for (const name of files()) {
    const all = lines(name), keep = all.filter((l) => parse(l)?.ts > now - DAYS * store.DAY), file = path.join(DIR, name);
    if (keep.length === all.length) continue;
    if (!keep.length) { fs.unlinkSync(file); continue; }
    fs.writeFileSync(`${file}.tmp`, keep.join("\n") + "\n", { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }
}
const prune = (now = Date.now()) => { if (files().length) store.withLock(LOCK, 1000, () => removeOld(now), null); };
// row: { segment_id, session_id } of the same message in the detailed metrics, if they're on
// ref: the message's reference, which its label carries too. id: for sending it to the study without counting it twice.
function save(source, prompt, row, ts = Date.now(), ref = null) {
  if (!prompt.trim()) return;
  store.withLock(LOCK, 1000, () => {
    store.ensureDir(DIR);
    removeOld(ts);
    fs.appendFileSync(path.join(DIR, `${store.normaliseSource(source)}.jsonl`), JSON.stringify({ ts, id: crypto.randomBytes(8).toString("hex"), ...(ref ? { ref } : {}), ...(row ? { session_id: row.session_id, segment_id: row.segment_id } : {}), prompt }) + "\n", { mode: 0o600 });
  }, null);
}
const readAll = (now = Date.now()) => files().flatMap((n) => lines(n).map(parse).filter((r) => r && r.ts > now - DAYS * store.DAY).map((r) => ({ ...r, source: n.slice(0, -6) }))).sort((a, b) => a.ts - b.ts);
const deleteAll = () => fs.rmSync(DIR, { recursive: true, force: true });
module.exports = { DAYS, isOn, save, prune, readAll, deleteAll };
