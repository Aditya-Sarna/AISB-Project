# Sovereign plugin: context for Claude Code

Sovereign notices when using AI shifts from support to dependency, in areas the user chooses. It never blocks anything. There are two parts:
- **Chrome extension** (separate folder, `sovereign-chrome-1.0.0`): classifies prompts on ChatGPT, Claude, Gemini, Copilot, Le Chat and DeepSeek with a local model, shows nudge toasts, and has a popup and a weekly-review dashboard. It was built for a cognitive sovereignty stage-2 application.
- **This repo**: the Claude plugin (repo root), plus a ChatGPT desktop plugin and a Gemini CLI extension built from the same sources. They cover the apps the extension can't see. All three share one data folder, so any of them can report on all of them.

## Layout
- `.claude-plugin/plugin.json`: manifest. `claude plugin validate .claude-plugin/plugin.json` passes.
- `.mcp.json`: runs `node ${CLAUDE_PLUGIN_ROOT}/servers/sovereign-mcp.js` (stdio) with `SOVEREIGN_SOURCE=claude`.
- `servers/sovereign-mcp.js`: zero-dependency MCP server (JSON-RPC over stdio, written by hand). The same file runs in every app; `SOVEREIGN_SOURCE` (claude, chatgpt, gemini) says which.
- `servers/sovereign-store.js`: the shared store. The planned central reader (merge all apps, export JSON/CSV for analysis) should use it too; not built yet.
- `packaging/chatgpt/`, `packaging/gemini/`: manifests, MCP config and hook config for the other apps. `node scripts/build.js` assembles `dist/chatgpt/sovereign` and `dist/gemini/sovereign` (gitignored) and takes the version from `.claude-plugin/plugin.json`. The skill is copied with "Claude" changed to "you"; for Gemini it becomes `GEMINI.md`.
- `skills/sovereign-check/SKILL.md`: tells Claude to label each request and call `sovereign_log` before answering, and to show a nudge in one line.
- `hooks/hooks.json` + `hooks/prompt-reminder.js`: a `UserPromptSubmit` hook that adds a short reminder to call `sovereign_log`, so logging doesn't depend on Claude loading the skill. It skips slash commands, messages under 12 characters, greetings/thanks, and everything while paused. It reads the prompt only for those checks and never stores it.

## Server behaviour
- Tools: `sovereign_log(category, own_attempt?, tried_first?)`, `sovereign_nudge_response(nudge_id, response)`, `sovereign_usage(period)`, `sovereign_settings(...)`.
- Categories: lookup, learning, substitution, delegation, emotional. It accepts labels only and never message text.
- Data lives in `~/.sovereign/` (override with `SOVEREIGN_DIR`):
  - `state.json`: settings, `installedAt`, snoozed categories. Written atomically, only when the user changes settings.
  - `events/<source>.<YYYY-MM>.jsonl`: append-only records, one JSON line each: `request` (category, ownAttempt, triedFirst), `nudge` (id, category), `nudge_response` (id, response), `app_time` (day, app, seconds). Files are never rewritten. Pruning deletes whole months older than 60 days, so it can't race an append.
  - `tracker.lock` (pid + source of the app-time owner), `.nudge.lock` and `.migrate.lock` (held for milliseconds).
- v0.1 kept everything in `state.json`. On start, the server moves those records into `events/claude.*.jsonl` once, under `.migrate.lock`.
- Nudge rules match the extension: 7-day baseline, only categories in goals (default substitution and delegation), max 2 a day, 2 h cooldown, snooze per category, turn off. Limits count nudges from all apps. The check and the write happen under `.nudge.lock`; without it, simultaneous logs from three apps showed 3 nudges against a limit of 2. A nudge shown in one app can be answered in another.
- `sovereign_usage` adds `by_app` (requests and hand-off score per app). Nudge text names the app it runs in ("Before ChatGPT writes this…").
- Hand-off score = (goal-category requests + 0.25 × other non-learning requests) / total.
- App time (macOS): every 15 s, reads the front app with `lsappinfo` and skips when HID idle is over 120 s. AI app names come from `SOVEREIGN_AI_APPS`. Only the server holding `tracker.lock` counts, so time isn't counted once per app. The others retry each tick and take over when the owner exits; a lock whose pid is dead is taken over. Seconds are written once a minute (`SOVEREIGN_FLUSH_MS`) and on exit. It runs only while at least one of the apps is open. Confirmed working on the user's Mac (2026-12-17, v0.1).
- Test overrides: `SOVEREIGN_FRONT_APP_CMD`, `SOVEREIGN_POLL_MS`, `SOVEREIGN_COOLDOWN_MS`, `SOVEREIGN_FLUSH_MS`.

## Known limits / open ideas
- The skill loads based on its description, so Claude can miss some requests. Confirmed on 2026-12-17: in a real Claude Code session the skill did not load by itself. The `UserPromptSubmit` hook (added 2026-12-17) is the fix. Claude still decides whether to call the tool, so the hook makes logging much more reliable but not guaranteed. Plugin hooks run in Claude Code; whether the desktop chat honours them is untested.
- It can't detect typed vs. pasted text. The browser extension or a desktop companion app would be needed for that.
- App time stops when none of the apps is open. A standalone menu-bar or launchd helper would fix this; it would then hold `tracker.lock`.
- ChatGPT desktop packaging follows OpenAI's own installed `codex-security` plugin (`.codex-plugin/plugin.json`, `.mcp.json` with paths relative to the plugin root and `"cwd": "."`), because OpenAI's docs only show remote servers. Plugins with a local server can't go in OpenAI's public directory unless you're an approved partner, and plugins with hooks can't at all, so it's install-by-hand. The hook must be trusted by the user (`/hooks`) before it runs.
- Gemini CLI was replaced by Antigravity CLI on 2026-06-18, per geminicli.com. The extension follows the Gemini CLI format (`gemini-extension.json`, `${extensionPath}`, `BeforeAgent` hook, timeout in ms). Whether Antigravity loads it is unknown. The user has `~/.gemini/antigravity` but no `gemini` command.
- GUI apps may not have `node` on their PATH (here it's in miniconda). If the server doesn't start in the ChatGPT app, set `command` to the absolute node path.
- Not yet tested in the real apps: ChatGPT desktop, Gemini/Antigravity CLI. Claude with v0.2 needs a reinstall.
- Tested end to end on 2026-12-17: a real Claude Code session called `sovereign_log`, `sovereign_usage` and `sovereign_settings` and got correct results.
- Not yet tested: the hook firing in a live session after a plugin reinstall.
- Directory submission would need a LICENSE (or `license` in plugin.json) and an icon of at least 512 px.
- Ideas discussed: a desktop companion app (Accessibility API for prompts, Cmd+V monitoring for pastes; heavy permissions, so make them opt-in), and adding paste detection and time-on-site to the extension.

## Testing
Spawn the server with `SOVEREIGN_DIR=/tmp/x SOVEREIGN_FRONT_APP_CMD="echo Claude"` and send newline-delimited JSON-RPC: `initialize`, then `tools/list`, then `tools/call`. To get past the baseline, set `installedAt` in state.json to more than 7 days ago.

Multi-app: `node tests/multi.js` runs three servers (claude, chatgpt, gemini) on one temp folder and checks no lost logs, per-app counts, shared nudge limit, one tracker, takeover after exit and after a crash, v0.1 migration, labels only, and delete. `node tests/client.js` is the single-server walk-through.

Hook: `echo '{"prompt":"write my cover letter"}' | SOVEREIGN_DIR=/tmp/x node hooks/prompt-reminder.js` prints the reminder JSON. With `"hook_event_name":"BeforeAgent"` (Gemini) it echoes that event name. Short, greeting, slash-command or malformed input, or `paused: true` in state.json, prints nothing.
