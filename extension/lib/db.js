// Storage in this browser (IndexedDB). Same database and layout as version 1.0.0, so existing data carries over.
import { CATEGORY_NAMES, CATEGORY_NUMBERS } from "./activities.js";
import { DAY, DEFAULTS, nowIs, upgradeGoals, PILOT_SETTINGS, pilotConfig } from "./common.js";
const STORES = ["queries", "copies", "nudges"];
const TEXT_RETENTION = 31 * DAY;

const result = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });
const done = (tx) => new Promise((ok, fail) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => fail(tx.error); });

export class Store {
  #db = null;
  #metrics = null;
  open() {
    this.#db ??= new Promise((ok, fail) => {
      const req = indexedDB.open("sovereign", 1);
      req.onupgradeneeded = () => {
        for (const s of STORES) req.result.createObjectStore(s, { keyPath: "id", autoIncrement: true }).createIndex("ts", "ts");
        req.result.createObjectStore("kv");
      };
      req.onsuccess = () => { req.result.onclose = () => { this.#db = null; }; ok(req.result); }; // closed by the browser: opened again when needed
      req.onerror = () => { this.#db = null; fail(req.error); };
    });
    return this.#db;
  }
  // The detailed metrics have a database of their own, so adding them didn't mean upgrading the one above.
  async #rows(mode) {
    this.#metrics ??= new Promise((ok, fail) => {
      const req = indexedDB.open("sovereign-metrics", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("segments", { keyPath: "key" }).createIndex("ts", "ts");
      req.onsuccess = () => { req.result.onclose = () => { this.#metrics = null; }; ok(req.result); };
      req.onerror = () => { this.#metrics = null; fail(req.error); };
    });
    return (await this.#metrics).transaction("segments", mode);
  }
  async segments(ts = 0) { return result((await this.#rows("readonly")).objectStore("segments").index("ts").getAll(IDBKeyRange.lowerBound(ts))); }
  async segment(key) { return result((await this.#rows("readonly")).objectStore("segments").get(key)); }
  async lastSegment() { return (await result((await this.#rows("readonly")).objectStore("segments").index("ts").openCursor(null, "prev")))?.value ?? null; }
  // rev goes up with every change, so the link to the computer knows what to send again.
  async saveSegment(key, change, create = false) {
    const tx = await this.#rows("readwrite"), os = tx.objectStore("segments"), finished = done(tx), old = await result(os.get(key));
    if (old || create) os.put({ ...old, ...change, key, rev: "sentRev" in change ? old.rev : (old?.rev ?? 0) + 1 });
    await finished;
    return !!old;
  }
  async markSegment(key, rev) { // this version reached the study; not a change of the row itself
    const tx = await this.#rows("readwrite"), os = tx.objectStore("segments"), finished = done(tx), row = await result(os.get(key));
    if (row) os.put({ ...row, pilotRev: rev });
    await finished;
  }
  async lexicons() { return await this.#get("lexicons") ?? {}; }
  saveLexicons(all) { return this.#merge("lexicons", {}, all); }
  async #tx(stores, mode) { return (await this.open()).transaction(stores, mode); }

  async add(store, row) { const tx = await this.#tx(store, "readwrite"); const id = result(tx.objectStore(store).add(row)); await done(tx); return id; }
  async since(store, ts = 0) { const tx = await this.#tx(store, "readonly"); const rows = await result(tx.objectStore(store).index("ts").getAll(IDBKeyRange.lowerBound(ts))); return rows.map((r) => (r.category ? { ...r, category: nowIs(r.category) } : r)); }
  async update(store, id, change) {
    const tx = await this.#tx(store, "readwrite"), os = tx.objectStore(store), finished = done(tx);
    const row = await result(os.get(id));
    if (row) os.put({ ...row, ...change });
    await finished;
    return !!row;
  }

  async #get(key) { const tx = await this.#tx("kv", "readonly"); return result(tx.objectStore("kv").get(key)); }
  // Read and write in one transaction, so two pages saving at once can't undo each other.
  async #merge(key, base, change) {
    const tx = await this.#tx("kv", "readwrite"), kv = tx.objectStore("kv"), finished = done(tx);
    const next = { ...base, ...(await result(kv.get(key)) ?? {}), ...change };
    kv.put(next, key);
    await finished;
    return next;
  }
  async settings() { const s = { ...DEFAULTS, ...(await this.#get("settings") ?? {}) }; return { ...s, goals: upgradeGoals(s.goals), ...((await pilotConfig()).recordAll ? PILOT_SETTINGS : {}) }; }
  saveSettings(change) { return this.#merge("settings", DEFAULTS, change); }
  // The link to Sovereign on this computer: { connected, installId, sent: {queries, copies, nudges}, lastSync, error }
  async bridge() { return await this.#get("bridge") ?? {}; }
  saveBridge(change) { return this.#merge("bridge", {}, change); }

  // The pilot study: { server, participant, token, joinedAt, sent, lastSync, error }
  async pilot() { return await this.#get("pilot") ?? {}; }
  savePilot(change) { return this.#merge("pilot", {}, change); }

  // Removes kept message text after 31 days, or all of it at once if the user turns the option off.
  async purgeText(all = false, now = Date.now()) {
    const tx = await this.#tx("queries", "readwrite"), os = tx.objectStore("queries"), finished = done(tx);
    for (const row of await result(os.getAll())) {
      if (row.text !== undefined && (all || now - row.ts > TEXT_RETENTION)) { delete row.text; os.put(row); }
    }
    await finished;
  }
  async deleteAll() {
    const all = [...STORES, "kv"], tx = await this.#tx(all, "readwrite");
    for (const s of all) tx.objectStore(s).clear();
    await done(tx);
    const m = await this.#rows("readwrite");
    m.objectStore("segments").clear();
    await done(m);
  }
  async exportAll() {
    return {
      exportedAt: new Date().toISOString(),
      settings: await this.settings(),
      queries: (await this.since("queries")).map((q) => ({ ...q, category_number: CATEGORY_NUMBERS[q.category] ?? null, category_name: CATEGORY_NAMES[q.category] ?? null })), copies: await this.since("copies"), nudges: await this.since("nudges"), segments: await this.segments(),
    };
  }
}
