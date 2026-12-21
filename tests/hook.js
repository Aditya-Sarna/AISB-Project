// The prompt hook adds the reminder to real requests only, and writes nothing.
const { ROOT, check, tmp } = require("./helpers");
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const dir = tmp();
const run = (input) => spawnSync(process.execPath, [path.join(ROOT, "hooks", "prompt-reminder.js")], { input: typeof input === "string" ? input : JSON.stringify(input), env: { ...process.env, SOVEREIGN_DIR: dir }, encoding: "utf8" });
const out = JSON.parse(run({ prompt: "write my cover letter" }).stdout).hookSpecificOutput;
check("request gets the reminder", out.hookEventName === "UserPromptSubmit" && out.additionalContext.includes("sovereign_log"));
check("prompt text isn't repeated", !out.additionalContext.includes("cover letter"));
check("Gemini event name", JSON.parse(run({ prompt: "write my cover letter", hook_event_name: "BeforeAgent" }).stdout).hookSpecificOutput.hookEventName === "BeforeAgent");
for (const p of ["thanks", "/clear everything now", "short"]) check(`skips "${p}"`, run({ prompt: p }).stdout === "");
check("bad input is ignored", run("{").stdout === "" && run("{").status === 0);
check("writes nothing", fs.readdirSync(dir).length === 0);
fs.writeFileSync(path.join(dir, "state.json"), '{"settings":{"paused":true}}');
check("silent while paused", run({ prompt: "write my cover letter" }).stdout === "");
fs.rmSync(dir, { recursive: true, force: true });
