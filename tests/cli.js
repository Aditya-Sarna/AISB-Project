// The command line: report, export, installs into a throwaway home folder, delete.
const { check, tmp, cli, bridge } = require("./helpers");
const fs = require("fs"), path = require("path");
const home = tmp(), dir = path.join(home, ".sovereign"), env = { HOME: home, USERPROFILE: home, APPDATA: path.join(home, "AppData"), SOVEREIGN_DIR: dir };
const run = (...a) => cli(env, ...a), json = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const now = Date.now();
bridge(dir, { type: "records", records: [{ uid: "abcdef0123456789-q1", ts: now, type: "request", site: "claude", category: "decide_plan" }] });
const r = JSON.parse(run("report", "--json").stdout);
check("report", r.total === 1 && r.score === 100 && r.daily.length === 7);
{ // recorded before 3.1, when there were 38 categories
  const f = fs.readdirSync(path.join(dir, "events")).find((n) => n.startsWith("chrome")); fs.appendFileSync(path.join(dir, "events", f), JSON.stringify({ type: "request", ts: now, uid: "abcdef0123456789-q9", site: "gemini", category: "teaching", task: "other" }) + "\n");
  check("an older category is one of the ten now", run("export").stdout.includes(",gemini,request,explain_teach,other,"));
}
check("a day's records are in the export", run("export").stdout.split("\n")[1].includes(",chrome,claude,request,decide_plan,other,"));
check("json export", JSON.parse(run("export", "--format", "json").stdout).records.length === 2);
fs.appendFileSync(path.join(dir, "events", fs.readdirSync(path.join(dir, "events"))[0]), JSON.stringify({ type: "app_time", ts: now, app: '=HYPERLINK("x")', seconds: 60 }) + "\n" + JSON.stringify({ type: "app_time", ts: now, day: "2999-01-01", app: "<script>alert(1)</script>", seconds: 60 }) + "\n");
check("spreadsheet formulas are defused", run("export").stdout.includes(`"'=HYPERLINK(""x"")"`));
check("page report", run("open").status === 0 && !fs.readFileSync(path.join(dir, "report.html"), "utf8").includes("<script"));
for (const [a, why] of [[["report", "--days", "0"], "days"], [["nope"], "command"], [["delete-data"], "delete without --yes"], [["install", "constructor"], "app"], [["export", "--format", "xml"], "format"]]) check(`refuses a bad ${why}`, run(...a).status === 1);

if (process.platform !== "win32") {
  const data = process.platform === "darwin" ? path.join(home, "Library", "Application Support") : path.join(home, ".config");
  const conf = path.join(data, "Claude", "claude_desktop_config.json");
  fs.mkdirSync(path.dirname(conf), { recursive: true });
  const before = { mcpServers: { other: { command: "x" } }, keep: { me: 1 } };
  fs.writeFileSync(conf, JSON.stringify(before), { mode: 0o600 });
  check("install into Claude desktop", run("install", "claude-desktop").status === 0);
  const s = json(conf).mcpServers;
  check("other settings kept, server exists", s.other && json(conf).keep.me === 1 && fs.existsSync(s.sovereign.args[0]) && path.isAbsolute(s.sovereign.command));
  check("file stays private, backup made", !(fs.statSync(conf).mode & 0o077) && fs.existsSync(conf.replace(".json", ".before-sovereign.json")));
  run("uninstall", "claude-desktop");
  check("uninstall restores it", JSON.stringify(json(conf)) === JSON.stringify(before));
  fs.writeFileSync(conf, "{ broken");
  check("a broken config is left alone", run("install", "claude-desktop").status === 1 && fs.readFileSync(conf, "utf8") === "{ broken");
  fs.rmSync(conf);

  const br = path.join(data, process.platform === "darwin" ? "Google/Chrome" : "google-chrome"), id = "a".repeat(32), id2 = "b".repeat(32);
  check("browser needs an ID", run("install", "browser").status === 1 && run("install", "browser", "--extension-id", "../../x").status === 1);
  fs.mkdirSync(br, { recursive: true });
  run("install", "browser", "--extension-id", id); run("install", "browser", "--extension-id", id2);
  const host = json(path.join(br, "NativeMessagingHosts", "com.sovereign.bridge.json"));
  check("browser linked for both IDs", host.allowed_origins.join() === `chrome-extension://${id}/,chrome-extension://${id2}/`);
  const { spawnSync } = require("child_process"), { frame } = require("./helpers");
  const launch = () => spawnSync(host.path, [], { env: {}, input: frame({ type: "hello" }) });
  check("launcher works with an empty environment", launch().stdout.includes('"ok":true'), String(launch().stderr));
  run("install", "claude-desktop");
  check("another install keeps the launcher", launch().stdout?.includes('"ok":true'));
  check("doctor is happy", run("doctor").status === 0, run("doctor").stdout);
  run("uninstall", "browser");
  check("browser unlinked", !fs.existsSync(path.join(br, "NativeMessagingHosts", "com.sovereign.bridge.json")));
}
check("delete", run("delete-data", "--yes").status === 0 && !fs.existsSync(path.join(dir, "events")));
fs.rmSync(home, { recursive: true, force: true });
