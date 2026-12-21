// Storage in this browser (IndexedDB). Same database and layout as version 1.0.0, so existing data carries over.
import { DAY, DEFAULTS } from "./common.js";
const STORES = ["queries", "copies", "nudges"];
const TEXT_RETENTION = 7 * DAY;

const result = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });
const done = (tx) => new Promise((ok, fail) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => fail(tx.error); });

export class Store {
  #db = null;
  open() {
    this.#db ??= new Promise((ok, fail) => {
      const req = indexedDB.open("sovereign", 1);
      req.onupgradeneeded = () => {
        for (const s of STORES) req.result.createObjectStore(s, { keyPath: "id", autoIncrement: true }).createIndex("ts", "ts");
        req.result.createObjectStore("kv");
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => { this.#db = null; fail(req.error); };
    });
    return this.#db;
  }
  async #tx(stores, mode) { return (await this.open()).transaction(stores, mode); }

  async add(store, row) { const tx = await this.#tx(store, "readwrite"); const id = result(tx.objectStore(store).add(row)); await done(tx); return id; }
  async since(store, ts = 0) { const tx = await this.#tx(store, "readonly"); return result(tx.objectStore(store).index("ts").getAll(IDBKeyRange.lowerBound(ts))); }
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
  async settings() { return { ...DEFAULTS, ...(await this.#get("settings") ?? {}) }; }
  saveSettings(change) { return this.#merge("settings", DEFAULTS, change); }
  // The link to Sovereign on this computer: { connected, installId, sent: {queries, copies, nudges}, lastSync, error }
  async bridge() { return await this.#get("bridge") ?? {}; }
  saveBridge(change) { return this.#merge("bridge", {}, change); }

  // Removes kept message text after 7 days, or all of it at once if the user turns the option off.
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
  }
  async exportAll() {
    return {
      exportedAt: new Date().toISOString(),
      settings: await this.settings(),
      queries: await this.since("queries"), copies: await this.since("copies"), nudges: await this.since("nudges"),
    };
  }
}
