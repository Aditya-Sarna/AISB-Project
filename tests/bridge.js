// Browser labels reach the shared store once, and nothing but labels can get in.
const { check, tmp, bridge } = require("./helpers");
const fs = require("fs"), path = require("path");
const dir = (process.env.SOVEREIGN_DIR = tmp()), now = Date.now(), I = "abcdef0123456789";
const recs = [
  { uid: `${I}-q1`, ts: now - 600000, type: "request", site: "chatgpt", category: "substitution", ownAttempt: true, firstResort: true, text: "SECRET", lang: "en" },
  { uid: `${I}-c1`, ts: now - 580000, type: "copy", site: "chatgpt", text: "SECRET" },
  { uid: `${I}-c2`, ts: now - 400000, type: "copy", site: "chatgpt" },
  { uid: `${I}-q2`, ts: now - 390000, type: "request", site: "chatgpt", category: "learning" },
  { uid: `${I}-n1`, ts: now - 600000, type: "nudge", category: "substitution" },
  { uid: `${I}-r1`, ts: now - 590000, type: "nudge_response", nudge: `${I}-n1`, response: "accepted" },
];
check("hello", bridge(dir, { type: "hello" })[0].ok);
let [a, b] = bridge(dir, { type: "records", records: recs }, { type: "records", records: recs });
check("saved, and a retry adds nothing", a.added === 6 && b.added === 0, JSON.stringify([a, b]));
const bad = [{ ...recs[0], uid: "../x" }, { ...recs[0], uid: `${I}-q9`, site: "evil" }, { ...recs[0], uid: `${I}-q8`, site: "constructor" }, { ...recs[0], uid: `${I}-q7`, category: "SECRET" }, { ...recs[0], uid: `${I}-q6`, ts: 5 }, { ...recs[5], uid: `${I}-r6`, response: "SECRET" }, { uid: `${I}-q5`, ts: now, type: "SECRET" }, null, 7];
check("anything else is dropped", bridge(dir, { type: "records", records: bad })[0].added === 0);
check("bad messages are refused", bridge(dir, "{", { type: "x" }, { type: "records", records: "x" }).every((r) => !r.ok));
const text = fs.readdirSync(path.join(dir, "events")).map((f) => fs.readFileSync(path.join(dir, "events", f), "utf8")).join("");
check("no message text stored", !text.includes("SECRET") && !text.includes('"lang"'));
const { compute } = require("../servers/sovereign-metrics"), store = require("../servers/sovereign-store");
const m = compute(store.readSettings(), { from: now - store.DAY, now });
check("counted under the site's name", m.byApp["ChatGPT (browser)"]?.requests === 2, JSON.stringify(m.byApp));
check("copies: one followed up, one not", m.copies.total === 2 && m.copies.without_follow_up === 1, JSON.stringify(m.copies));
check("nudge and its answer", m.nudgesShown === 1 && m.nudgesAccepted === 1);
fs.rmSync(dir, { recursive: true, force: true });
