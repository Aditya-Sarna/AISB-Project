// Where the test browser is, or null.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const base = path.join(os.homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) for (const f of fs.readdirSync(path.join(base, d), { recursive: true })) if (/(MacOS\/(Chromium|Google Chrome for Testing)|chrome-linux(64)?\/chrome)$/.test(f)) return path.join(base, d, f);
  return null;
}
module.exports = findChromium();
