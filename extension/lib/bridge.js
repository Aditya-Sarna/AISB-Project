// Optional link to Sovereign on this computer, over Chrome's native messaging (a local process, not the network).
// Sends labels only: toRecord() lists every field that can leave the browser.
import { DAY } from "./common.js";
import { settingsFrom } from "./profile.js";
export const HOST = "com.sovereign.bridge";
const HISTORY = 60 * DAY;
const BATCH = 200;

export function toRecord(store, row, installId) {
  const base = { uid: `${installId}-${store[0]}${row.id}`, ts: row.ts };
  if (store === "queries") return { ...base, type: "request", site: row.site, category: row.category, ownAttempt: !!row.hasDraft, firstResort: !!row.firstResort, ...(row.signals ? { signals: row.signals } : {}) };
  if (store === "copies") return { ...base, type: "copy", site: row.site };
  return { ...base, type: "nudge", category: row.category ?? null };
}
const toResponse = (row, installId) => ({ uid: `${installId}-r${row.id}`, ts: row.respondedAt ?? row.ts, type: "nudge_response", nudge: `${installId}-n${row.id}`, response: row.response });

export async function send(message) {
  const reply = await chrome.runtime.sendNativeMessage(HOST, message);
  if (!reply?.ok) throw new Error(reply?.error || "no reply");
  return reply;
}

let running = null, again = false;
// Sends everything not sent yet. Safe to call at any time: calls during a sync cause one more pass, and the other
// side ignores records it already has, so a retry never counts anything twice.
export function sync(db) {
  if (running) { again = true; return running; }
  running = (async () => {
    try { do { again = false; await pass(db); } while (again); }
    finally { running = null; }
  })();
  return running;
}
async function pass(db) {
  const link = await db.bridge();
  if (!link.connected) return;
  try {
    const since = Date.now() - HISTORY, sent = { queries: 0, copies: 0, nudges: 0, ...link.sent };
    for (const store of ["queries", "copies", "nudges"]) {
      const rows = (await db.since(store, since)).filter((r) => r.id > sent[store]).sort((a, b) => a.id - b.id);
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        await send({ type: "records", records: batch.map((r) => toRecord(store, r, link.installId)) });
        sent[store] = batch.at(-1).id;
        await db.saveBridge({ sent: { ...sent } });
      }
    }
    for (const n of (await db.since("nudges", since)).filter((r) => r.response && !r.responseSent && r.id <= sent.nudges)) {
      await send({ type: "records", records: [toResponse(n, link.installId)] });
      await db.update("nudges", n.id, { responseSent: true });
    }
    await db.saveBridge({ lastSync: Date.now(), error: null });
  } catch (e) {
    await db.saveBridge({ error: String(e?.message ?? e).slice(0, 200) });
  }
}

export async function connect(db) {
  let hello;
  try { hello = await send({ type: "hello" }); } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
  const shared = hello.profile && settingsFrom(hello.profile); // the survey answers this computer already has
  if (shared && shared.setupCode !== (await db.settings()).setupCode) await db.saveSettings(shared);
  const { installId } = await db.bridge();
  await db.saveBridge({ connected: true, installId: installId ?? crypto.randomUUID().replaceAll("-", "").slice(0, 16), error: null });
  await sync(db);
  return { ok: true };
}
export const disconnect = async (db) => { await db.saveBridge({ connected: false, error: null }); return { ok: true }; };
