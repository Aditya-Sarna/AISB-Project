// Settings and records survive damage, bad values and many writers at once.
const { ROOT, check, tmp } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const dir = (process.env.SOVEREIGN_DIR = tmp());
const store = require("../servers/sovereign-store"), F = store.SETTINGS_FILE;
(async () => {
  store.updateSettings((s) => { s.settings.nudgeStyle = "reflect"; s.settings.setupDone = true; });
  const { installedAt } = store.readSettings();
  fs.writeFileSync(F, '{"settings": {"nudge');
  let s = store.readSettings();
  check("damaged settings: last good ones restored", s.settings.nudgeStyle === "reflect" && s.installedAt === installedAt);
  check("damaged file kept", fs.readdirSync(dir).some((f) => f.startsWith("state.damaged-")));
  fs.writeFileSync(F, JSON.stringify({ installedAt: "x", settings: { goals: ["nope", "lookup"], maxNudgesPerDay: 999, paused: "yes", nudgeStyle: 4 }, snoozed: "all" }));
  s = store.readSettings();
  check("goals from before 2.0 are carried over", (() => { const g = require("../servers/sovereign-labels").upgradeGoals(["substitution", "emotional", "explain_teach"]); return g.includes("code_computers") && g.includes("messages_people") && g.includes("explain_teach") && !g.includes("substitution"); })());
  check("bad values replaced", s.settings.goals.join() === "find_learn" && s.settings.maxNudgesPerDay === 2 && s.settings.paused === false && s.settings.nudgeStyle === "gentle" && s.snoozed.length === 0);
  if (process.platform !== "win32") {
    store.append("claude", { type: "copy", ts: Date.now(), app: "Claude", count: 1 });
    check("only this user can read the files", [dir, F, store.EVENTS_DIR, ...fs.readdirSync(store.EVENTS_DIR).map((f) => path.join(store.EVENTS_DIR, f))].every((p) => !(fs.statSync(p).mode & 0o077)));
  }
  fs.writeFileSync(F, JSON.stringify({ version: 2, installedAt: 1000, settings: { maxNudgesPerDay: 0 }, snoozed: [] }));
  const code = `const s=require(${JSON.stringify(path.join(ROOT, "servers", "sovereign-store.js"))});for(let i=0;i<20;i++)s.updateSettings(c=>{c.installedAt+=1});for(let i=0;i<200;i++)s.append("w",{type:"copy",ts:Date.now(),app:"x",count:1})`;
  await Promise.all([1, 2, 3, 4].map(() => new Promise((ok) => spawn(process.execPath, ["-e", code], { stdio: "inherit" }).on("exit", ok))));
  check("no settings change lost with 4 writers", store.readSettings().installedAt === 1080, store.readSettings().installedAt);
  check("no record lost with 4 writers", store.readAll(0, "w").length === 800);
  fs.writeFileSync(path.join(dir, ".settings.lock"), ""); fs.utimesSync(path.join(dir, ".settings.lock"), 1, 1);
  store.updateSettings(() => {});
  check("a lock left by a crash is taken over", !fs.existsSync(path.join(dir, ".settings.lock")));
  store.deleteAll();
  check("delete leaves nothing behind", fs.readdirSync(dir).length === 0, fs.readdirSync(dir).join());
  fs.rmSync(dir, { recursive: true, force: true });
})();
