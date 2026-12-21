#!/usr/bin/env node
// Sovereign command line: one report over every app, exports for analysis, installs and health checks.
"use strict";
const { parseArgs } = require("util");
const fs = require("fs"), path = require("path");
const { execFile } = require("child_process");
const store = require("../servers/sovereign-store");
const { compute, daysBefore } = require("../servers/sovereign-metrics");
const { CATEGORIES, CATEGORY_NAMES } = require("../servers/sovereign-labels");
const { version } = require("../package.json");

const HELP = `Sovereign ${version}

  sovereign report [--days 7] [--json]            The combined numbers for every app
  sovereign open [--days 30]                      The same as a page in your browser
  sovereign export [--format csv|json] [--days 60] [--out file]
                                                  Every record, for analysis (labels only)
  sovereign setup [--code SV1-…] [--open]         Set up every app on this computer
  sovereign install|uninstall <app>               One app: claude-desktop, claude-code, codex, gemini-cli,
                                                  antigravity, browser
  sovereign share [--days 7] [--out file]         The report as a file for the website's report page
  sovereign doctor                                Check that everything works
  sovereign delete-data --yes                     Erase all records and settings on this computer
`;

const COLUMNS = ["time", "day", "source", "site", "type", "category", "task", "own_attempt", "tried_first", "first_message", "app", "seconds", "count", "clicks", "switches", "away_seconds", "typing_seconds", "pastes", "gap_seconds", "nudge_id", "response"];
const flat = (r) => ({
  time: new Date(r.ts).toISOString(), day: r.day || store.dayKey(r.ts), source: r.source, site: r.site, type: r.type, category: r.category, task: r.task,
  own_attempt: r.ownAttempt, tried_first: r.triedFirst, first_message: r.firstResort, app: r.app, seconds: r.seconds, count: r.count, clicks: r.signals?.clicks, switches: r.signals?.switches, away_seconds: r.signals?.away, typing_seconds: r.signals?.typing, pastes: r.signals?.pastes, gap_seconds: r.signals?.gap, nudge_id: r.id, response: r.response,
});
// Quoted where needed; a leading =, +, - or @ is defused so a spreadsheet can't run it as a formula.
const cell = (v) => { if (v == null) return ""; let s = String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };

function days(v, dflt) {
  if (v === undefined) return dflt;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > store.RETENTION_DAYS) throw new Error(`--days must be a whole number from 1 to ${store.RETENTION_DAYS}`);
  return n;
}
function load(n) {
  store.migrate();
  const now = Date.now(), cfg = store.readSettings();
  return { now, cfg, days: n, m: compute(cfg, { from: daysBefore(now, n - 1), now }) };
}
function printReport({ m, cfg, days: n }) {
  const line = (label, v) => console.log(`  ${label.padEnd(34)}${v ?? "–"}`);
  console.log(`Last ${n} day${n > 1 ? "s" : ""}, all apps\n`);
  line("Reliance score (0–100)", m.reliance.score);
  line("  handed over", m.reliance.parts.handedOver);
  line("  straight to AI", m.reliance.parts.straightToAI);
  line("  copied without a follow-up", m.reliance.parts.uncheckedCopies);
  line("Period before", m.previous);
  line("Clicks / times you left the app", m.behaviour.requests ? `${m.behaviour.clicks} / ${m.behaviour.switches}` : null);
  line("Requests", m.total + (m.notCounted ? ` (+${m.notCounted} on tasks you hand to AI)` : ""));
  line("Copies without a follow-up", `${m.copies.without_follow_up} of ${m.copies.total}`);
  line("Nudges shown / taken up", `${m.nudgesShown} / ${m.nudgesAccepted}`);
  console.log("\nWhat you asked for");
  for (const c of CATEGORIES) line(CATEGORY_NAMES[c] + (cfg.settings.goals.includes(c) ? " *" : ""), `${m.counts[c]}`);
  console.log("  * what you want to keep doing yourself\n\nBy app");
  for (const [a, v] of Object.entries(m.byApp)) line(a, `${v.requests} requests, score ${v.handoff_score}`);
  for (const [a, v] of Object.entries(m.minutes)) line(`${a}, minutes in front`, v);
}
function doctor() {
  const { targets, APP } = require("../cli/install");
  let bad = 0;
  const check = (name, fn) => { let r; try { r = fn(); } catch (e) { r = { bad: e.message }; } if (r?.bad) bad++; console.log(`${r?.bad ? "✗" : "✓"} ${name}: ${r?.bad || r}`); };
  check("Node", () => (Number(process.versions.node.split(".")[0]) >= 18 ? process.version : { bad: `${process.version} is too old; 18 or later is needed` }));
  check("Data folder", () => { store.ensureDir(store.DIR); fs.accessSync(store.DIR, fs.constants.W_OK); return store.DIR; });
  check("Settings", () => { store.migrate(); const s = store.readSettings().settings; return s.paused ? "paused" : s.setupDone ? "set up" : "defaults (setup not done yet)"; });
  check("Private to you", () => { store.securePermissions(); return process.platform === "win32" || !(fs.statSync(store.DIR).mode & 0o077) ? "yes" : { bad: "other accounts can read the data folder" }; });
  check("Records", () => { const by = {}; for (const r of store.readAll()) by[r.source] = (by[r.source] || 0) + 1; return Object.entries(by).map(([k, v]) => `${k} ${v}`).join(", ") || "none yet"; });
  check("Damaged settings files", () => { const n = fs.readdirSync(store.DIR).filter((f) => f.startsWith("state.damaged-")).length; return n ? `${n} kept in the data folder` : "none"; });
  if (fs.existsSync(APP)) check("Installed copy", () => { const v = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8")).version; return v === version ? v : { bad: `${v}, but this is ${version}. Run the install command again.` }; });
  for (const [name, t] of Object.entries(targets)) check(name, () => t.status());
  return bad ? 1 : 0;
}

function main() {
  const { values: o, positionals: [cmd, named, ...extra] } = parseArgs({ allowPositionals: true, options: {
    days: { type: "string" }, json: { type: "boolean" }, format: { type: "string" }, out: { type: "string" }, "extension-id": { type: "string" }, yes: { type: "boolean" }, code: { type: "string" }, open: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
  } });

  const target = named === "chatgpt" ? "codex" : named; // its name before 1.2  if (o.version) return console.log(version);
  if (!cmd || o.help || cmd === "help") return console.log(HELP);
  if (extra.length) throw new Error(`Unexpected: ${extra.join(" ")}`);
  switch (cmd) {
    case "report": {
      const r = load(days(o.days, 7));
      return o.json ? console.log(JSON.stringify({ days: r.days, goals: r.cfg.settings.goals, ...r.m }, null, 2)) : printReport(r);
    }
    case "open": {
      const file = path.join(store.DIR, "report.html");
      fs.writeFileSync(file, require("../cli/report")(load(days(o.days, 30))), { mode: 0o600 });
      console.log(file);
      if (!process.env.SOVEREIGN_NO_OPEN) {
        const [c, a] = process.platform === "darwin" ? ["open", [file]] : process.platform === "win32" ? ["explorer", [file]] : ["xdg-open", [file]];
        execFile(c, a, () => {});
      }
      return;
    }
    case "export": {
      const format = o.format || "csv";
      if (!["csv", "json"].includes(format)) throw new Error("--format must be csv or json");
      store.migrate();
      const rows = store.readAll(daysBefore(Date.now(), days(o.days, store.RETENTION_DAYS) - 1)).map(flat);
      const text = format === "json" ? JSON.stringify({ schema: "sovereign-records/1", exportedAt: new Date().toISOString(), records: rows }, null, 2) + "\n"
        : [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
      if (!o.out) return void process.stdout.write(text);
      fs.writeFileSync(o.out, text, { mode: 0o600 });
      return console.log(`${rows.length} records written to ${o.out}`);
    }
    case "share": {
      store.migrate();
      const file = o.out || "sovereign-report.json";
      fs.writeFileSync(file, JSON.stringify(require("../servers/sovereign-metrics").report(days(o.days, 7)), null, 2) + "\n", { mode: 0o600 });
      return console.log(`Saved ${file}. Open it on the website's report page; it stays in your browser.`);
    }
    case "setup": {
      const { setup, EXTENSION } = require("../cli/install");
      let code = o.code;
      if (!code) try { code = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "profile.json"), "utf8")).code; } catch {}
      const results = setup({ code }), browser = results.find((r) => r.name === "browser");
      if (browser.ok) {
        console.log(`\nLast step, in your browser (browsers don't let installers do this):\n  1. Open chrome://extensions and switch on Developer mode.\n  2. Click "Load unpacked" and choose the folder "${path.basename(EXTENSION)}" in your home folder.\n  3. On the page that opens, go to your weekly review and click Connect.`);
        if (o.open && process.platform === "darwin" && !process.env.SOVEREIGN_NO_OPEN) execFile("open", ["-R", EXTENSION], () => {});
      }
      if (results.some((r) => r.found && !r.ok)) process.exitCode = 1;
      return;
    }
    case "install": case "uninstall": {
      const { targets } = require("../cli/install");
      if (!Object.hasOwn(targets, target || "")) throw new Error(`Say which app: ${Object.keys(targets).join(", ")}`);
      return console.log(targets[target][cmd](o));
    }
    case "doctor": process.exitCode = doctor(); return;
    case "delete-data":
      if (!o.yes) throw new Error("This erases every record and setting on this computer and can't be undone. Add --yes to go ahead.");
      store.deleteAll();
      return console.log("All Sovereign data on this computer is deleted. Data in the browser extension is separate; delete it there.");
    default: throw new Error(`Unknown command "${cmd}". Run: sovereign help`);
  }
}
try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
