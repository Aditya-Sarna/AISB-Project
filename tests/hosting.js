// The two set-up scripts for the study server, with stand-ins for the system's commands; the server they install is really started.
process.env.PILOT = "1";
const { ROOT, check, tmp } = require("./helpers"), fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
if (process.platform === "win32") { console.log("SKIP needs bash"); process.exit(0); }
const dir = tmp(), bin = path.join(dir, "bin"), root = path.join(dir, "root"), log = path.join(dir, "log"), src = path.join(dir, "src");
for (const d of [bin, src, ...["etc/apt/apt.conf.d", "etc/systemd/system", "etc/caddy", "opt", "var/lib"].map((d) => path.join(root, d))]) fs.mkdirSync(d, { recursive: true });
fs.cpSync(path.join(ROOT, "central"), path.join(src, "central"), { recursive: true, filter: (f) => !f.endsWith("central/data") }); fs.cpSync(path.join(ROOT, "servers"), path.join(src, "servers"), { recursive: true });
const sh = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/bash\necho "${name} $*" >> "${log}"\n${body}\n`, { mode: 0o755 });
const NODE = "node-v24.9.0-linux-x64.tar.gz", port = 20000 + Math.floor(Math.random() * 20000);
fs.mkdirSync(path.join(dir, "n", "x", "bin"), { recursive: true }); fs.writeFileSync(path.join(dir, "n", "x", "bin", "node"), `#!/bin/bash\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
spawnSync("tar", ["-czf", path.join(dir, NODE), "-C", path.join(dir, "n"), "x"]);
const sum = require("crypto").createHash("sha256").update(fs.readFileSync(path.join(dir, NODE))).digest("hex");
fs.writeFileSync(path.join(dir, "sums"), `${"0".repeat(64)}  node-v24.9.0-linux-arm64.tar.gz\n${sum}  ${NODE}\n`);
for (const n of ["apt-get", "swapon", "mkswap", "useradd", "chown"]) sh(n, "exit 0");
sh("fallocate", 'touch "$3"'); sh("uname", "echo x86_64"); sh("sha256sum", 'exec shasum -a 256 "$@"'); sh("sleep", "exec /bin/sleep 0.2");
sh("id", 'if [ "$1" = -u ]; then echo ${AS:-0}; else [ -e "' + dir + '/user" ] || { touch "' + dir + '/user"; exit 1; }; fi');
sh("curl", `for a in "$@"; do case "$p" in -o) o="$a" ;; esac; p="$a"; case "$a" in *SHASUMS*) f=sums ;; *nodejs.org*) f=${NODE} ;; */health) exec /usr/bin/curl -fsS http://127.0.0.1:${port}/health ;; esac; done; cp "${dir}/$f" "$o"; [ -z "$DAMAGED" ] || [ "$f" = sums ] || echo x >> "$o"`);
sh("systemctl", `P="${dir}/pid"; case "$*" in "stop sovereign-study"|"restart sovereign-study") [ -e "$P" ] && kill $(cat "$P") 2>/dev/null; rm -f "$P" ;; esac
if [ "$*" = "restart sovereign-study" ] && [ -z "$BROKEN" ]; then set -a; . "${root}/etc/sovereign-study.env"; DATA_DIR="${root}/var/lib/sovereign-study"; PORT=${port}; "${root}/opt/sovereign-study/node/bin/node" "${root}/opt/sovereign-study/app/central/server.js" >/dev/null 2>&1 & echo $! > "$P"; fi; exit 0`);
const env = { ...process.env, PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, TEST_ROOT: root };
const install = (host, more = {}) => spawnSync("bash", [path.join(src, "central", "install.sh"), ...(host ? [host] : [])], { env: { ...env, ...more }, encoding: "utf8" });
const at = (...p) => path.join(root, ...p), text = (...p) => fs.readFileSync(at(...p), "utf8");
(async () => {
  check("needs an address and root", install().status === 1 && install("not an address").status === 1 && install("$(touch x).org").status === 1 && install("s.example.org", { AS: "501" }).status === 1);
  check("a damaged Node is refused", (() => { const r = install("s.example.org", { DAMAGED: "1" }); return r.status === 1 && /damaged/.test(r.stdout) && !fs.existsSync(at("opt/sovereign-study/node")); })());
  const a = install("s.example.org"), keys = text("etc/sovereign-study.env");
  check("installs, starts and answers", a.status === 0 && /It works/.test(a.stdout), a.stdout + a.stderr);
  check("three strong keys, shown once, private to root", /^ADMIN_KEY=[0-9a-f]{32}$/m.test(keys) && /^SIGNUP_KEY=study-[0-9a-f]{10}$/m.test(keys) && /^DATA_KEY=[0-9a-f]{64}$/m.test(keys) && a.stdout.includes(/DATA_KEY=.*/.exec(keys)[0]) && (fs.statSync(at("etc/sovereign-study.env")).mode & 0o077) === 0);
  const admin = /ADMIN_KEY=(.*)/.exec(keys)[1], url = `http://127.0.0.1:${port}`;
  const login = () => fetch(`${url}/admin/login`, { method: "POST", redirect: "manual", headers: { origin: url }, body: new URLSearchParams({ key: admin }) }).then((r) => [r.status, r.headers.get("set-cookie") ?? ""]);
  const [st, cookie] = await login(); check("the researchers' password works, with a cookie only for https", st === 303 && /Secure/.test(cookie) && /__Host-/.test(cookie));
  const db = fs.statSync(at("var/lib/sovereign-study/study.db")).ino, b = install("s.example.org");
  check("again: updates, keeps data and keys, doesn't show them", b.status === 0 && text("etc/sovereign-study.env") === keys && !b.stdout.includes("ADMIN_KEY=") && fs.statSync(at("var/lib/sovereign-study/study.db")).ino === db && (await login())[0] === 303, b.stdout + b.stderr);
  check("one swap file, one download of Node", text("etc/fstab").trim().split("\n").length === 1 && fs.readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("curl") && l.includes(NODE)).length === 2);
  const c = install("s.example.org", { BROKEN: "1" }); check("says so when it doesn't answer", c.status === 1 && /doesn't answer yet/.test(c.stdout));
  fs.unlinkSync(at("etc/sovereign-study.env")); const d = install("s.example.org"); check("won't make new keys for existing data", d.status === 1 && /Put that file back/.test(d.stdout) && !fs.existsSync(at("etc/sovereign-study.env")));
  check("https goes to the server; only this computer can reach it directly", text("etc/caddy/Caddyfile").includes("s.example.org {") && keys.includes("HOST=127.0.0.1") && keys.includes("TRUST_PROXY=1"));

  // Google
  fs.writeFileSync(log, "");
  sh("gcloud", `case "$*" in "config get-value"*) echo my-project ;; *"addresses describe"*format*) echo 203.0.113.7 ;; *describe*) [ -e "${dir}/made" ] ;; *"instances create"*) touch "${dir}/made" ;; *"compute scp"*) [ -f central/install.sh ] && [ -f central/server.js ] && [ -f servers/sovereign-store.js ] || exit 9 ;; esac`);
  sh("getent", `[ -e "${dir}/dns" ] && echo "203.0.113.7 STREAM" || { touch "${dir}/dns"; exit 2; }`);
  const google = (input) => spawnSync("bash", [path.join(src, "central", "google.sh")], { env, encoding: "utf8", input });
  check("google: refuses a wrong address", google("nonsense\n").status === 1);
  const g = google("https://My-Study.duckdns.org/\n\n"), said = fs.readFileSync(log, "utf8");
  check("google: makes the free server, waits for the address, installs", g.status === 0 && /instances create .*--machine-type=e2-micro.*--boot-disk-size=30GB --boot-disk-type=pd-standard/.test(said) && /zone=us-central1-a/.test(said) && said.includes("scp --recurse") && said.includes("install.sh my-study.duckdns.org"), g.stdout + g.stderr + said);
  if (fs.existsSync(path.join(ROOT, "dist", "study-server"))) { const p = spawnSync("bash", [path.join(ROOT, "dist", "study-server", "google.sh")], { env, encoding: "utf8", input: "my-study.duckdns.org\n" }); check("google: also from the finished package", p.status === 0, p.stdout + p.stderr); }
  const h = google("my-study.duckdns.org\n"), all = fs.readFileSync(log, "utf8"); check("google: again makes nothing twice", h.status === 0 && all.split("instances create").length === 2 && all.split("addresses create").length === 2 && all.split("firewall-rules create").length === 2, h.stdout + h.stderr);
  try { process.kill(Number(fs.readFileSync(path.join(dir, "pid"), "utf8"))); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { check("ran to the end", false, e.stack); process.exit(1); });
