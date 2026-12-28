// The pilot study, in the browser. Someone who has joined with their code sends their messages, labels and detailed metrics
// to the study's server. pilot.json (written by the build) names that server. Nobody else's data is sent.
// The uids are the ones the link to the computer uses, so data that arrives both ways counts once.
import { CATEGORIES } from "./activities.js";
import { DAY, pilotConfig } from "./common.js";
import { toLabel, toRecord, toResponse } from "./bridge.js";
import { storedFields } from "./measures.js";
const PILOT_HISTORY = 60 * DAY, PILOT_BATCH = 100, PILOT_BYTES = 1024 * 1024, PILOT_PROMPT = 400000; // what the server keeps of one message

async function askStudy(server, route, { method = "POST", token, body } = {}) {
  let r;
  try { r = await fetch(server + route, { method, signal: AbortSignal.timeout(30000), headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) }); } catch { throw new Error("unreachable"); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error || `error ${r.status}`), { status: r.status });
  return out;
}
export async function pilotJoin(db, code) {
  const { server, nudges } = await pilotConfig(), before = await db.pilot();
  if (before.token) return { ok: true };
  if (!server) return { ok: false, error: "no_server" };
  let r;
  try { r = await askStudy(server, "/v1/join", { body: { code: String(code), kind: "browser", platform: navigator.userAgentData?.platform || "browser", zone: Intl.DateTimeFormat().resolvedOptions().timeZone } }); } catch (e) { return { ok: false, error: e.message }; }
  const { installId } = await db.bridge();
  await db.saveBridge({ installId: installId ?? crypto.randomUUID().replaceAll("-", "").slice(0, 16) });
  const again = before.participant === r.participant;
  await db.savePilot({ server, participant: r.participant, token: r.token, joinedAt: again ? before.joinedAt : Date.now(), sent: again ? before.sent : {}, error: null });
  // Participants have agreed to all of this in writing before they get a code.
  await db.saveSettings({ keepText: true, researchMetrics: true, trackCopies: true, trackActivity: true, paused: false, ...(nudges === false ? { nudgesEnabled: false } : {}) });
  return { ok: true };
}
export async function pilotLeave(db) {
  const p = await db.pilot();
  if (p.token) await askStudy(p.server, "/v1/device", { method: "DELETE", token: p.token }).catch(() => {});
  await db.savePilot({ token: null, error: null });
  return { ok: true };
}

let pilotRunning = null, pilotAgain = false;
export function pilotSync(db) {
  if (pilotRunning) { pilotAgain = true; return pilotRunning; }
  pilotRunning = (async () => {
    try { do { pilotAgain = false; await pilotPass(db); } while (pilotAgain); }
    finally { pilotRunning = null; }
  })();
  return pilotRunning;
}
async function pilotPass(db) {
  const p = await db.pilot();
  if (!p.token) return;
  const { installId } = await db.bridge(), since = Math.max(p.joinedAt, Date.now() - PILOT_HISTORY), sent = { queries: 0, copies: 0, nudges: 0, ...p.sent };
  const event = (data) => ({ kind: "event", id: data.uid, ts: data.ts, source: "chrome", data });
  let items = [], after = [], bytes = 0;
  const flush = async () => {
    if (items.length) await askStudy(p.server, "/v1/items", { token: p.token, body: { items } });
    for (const f of after) await f();
    items = []; after = []; bytes = 0;
  };
  const add = async (list, then) => {
    const size = JSON.stringify(list).length * 2; // at most: a character is two bytes or more only outside English
    if (items.length + list.length > PILOT_BATCH * 2 || (items.length && bytes + size > PILOT_BYTES)) await flush();
    items.push(...list); bytes += size; after.push(then);
  };
  try {
    for (const store of ["queries", "copies", "nudges"]) {
      for (const r of (await db.since(store, since)).filter((x) => x.id > sent[store]).sort((a, b) => a.id - b.id)) {
        const rec = toRecord(store, r, installId), list = [event({ ...rec, ...(store === "nudges" ? { id: rec.uid } : store === "copies" ? { app: "browser", count: 1 } : {}) })];
        if (store === "queries" && r.text) list.push({ kind: "prompt", id: rec.uid, ts: r.ts, source: "chrome", data: { prompt: r.text.slice(0, PILOT_PROMPT), ...(r.text.length > PILOT_PROMPT ? { cut: true } : {}), uid: rec.uid, site: r.site } });
        await add(list, async () => { sent[store] = r.id; });
      }
      await flush();
      await db.savePilot({ sent: { ...sent } });
    }
    for (const n of (await db.since("nudges", since)).filter((r) => r.response && !r.pilotResponse)) await add([event({ ...toResponse(n, installId), id: `${installId}-n${n.id}` })], () => db.update("nudges", n.id, { pilotResponse: true }));
    for (const q of (await db.since("queries", since)).filter((r) => r.labelledBy === "ai" && !r.pilotLabel && CATEGORIES.includes(r.category))) await add([event(toLabel(q, installId))], () => db.update("queries", q.id, { pilotLabel: true }));
    for (const r of (await db.segments(since)).filter((x) => x.rev !== x.pilotRev)) await add([{ kind: "segment", id: `chrome:${r.key}`, ts: r.ts, source: "chrome", data: { key: r.key, ...storedFields(r) } }], () => db.markSegment(r.key, r.rev));
    await flush();
    await db.savePilot({ lastSync: Date.now(), error: null });
  } catch (e) {
    if ((await db.pilot()).token !== p.token) return; // left, or joined again, in the meantime
    await db.savePilot({ error: String(e?.message ?? e).slice(0, 200), ...(e?.status === 401 ? { token: null } : {}) }); // 401: removed from the study
  }
}
