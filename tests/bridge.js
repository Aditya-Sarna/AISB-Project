// Browser labels reach the shared store once, and nothing but labels can get in.
const { check, tmp, bridge } = require("./helpers");
const fs = require("fs"), path = require("path");
const dir = (process.env.SOVEREIGN_DIR = tmp()), now = Date.now(), I = "abcdef0123456789";
const recs = [
  { uid: `${I}-q1`, ts: now - 600000, type: "request", site: "chatgpt", category: "write_create", ownAttempt: true, firstResort: true, text: "SECRET", lang: "en" },
  { uid: `${I}-c1`, ts: now - 580000, type: "copy", site: "chatgpt", text: "SECRET" },
  { uid: `${I}-c2`, ts: now - 400000, type: "copy", site: "chatgpt" },
  { uid: `${I}-q2`, ts: now - 390000, type: "request", site: "chatgpt", category: "interpreting_for_others" },
  { uid: `${I}-n1`, ts: now - 600000, type: "nudge", category: "write_create" },
  { uid: `${I}-r1`, ts: now - 590000, type: "nudge_response", nudge: `${I}-n1`, response: "accepted" },
];
{ // a browser message is saved before its AI has labelled it; the label follows
  const d2 = tmp(), uid = `${I}-q77`, q = { uid, ts: now, type: "request", site: "gemini", category: null };
  bridge(d2, { type: "records", records: [q] }, { type: "records", records: [{ uid: `${I}-l77`, ts: now, type: "label", request: uid, category: "decide_plan" }] });
  const read = require("child_process").execFileSync(process.execPath, ["-e", `console.log(require(${JSON.stringify(path.join(__dirname, "..", "servers", "sovereign-store.js"))}).readAll(0).find((r) => r.type === "request").category)`], { env: { ...process.env, SOVEREIGN_DIR: d2 }, encoding: "utf8" });
  check("a label that comes later is used", read.trim() === "decide_plan", read);
  fs.rmSync(d2, { recursive: true, force: true });
}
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
