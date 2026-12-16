# Sovereign plugin: context for Claude Code

Sovereign notices when using AI shifts from support to dependency, in areas the user chooses. It never blocks anything. There are two parts:
- **Chrome extension** (separate folder, `sovereign-chrome-1.0.0`): classifies prompts on ChatGPT, Claude, Gemini, Copilot, Le Chat and DeepSeek with a local model, shows nudge toasts, and has a popup and a weekly-review dashboard. It was built for a cognitive sovereignty stage-2 application.
- **This Claude plugin**: covers the Claude desktop app and Claude Code, where the extension can't see anything.

## Layout
- `.claude-plugin/plugin.json`: manifest. `claude plugin validate .claude-plugin/plugin.json` passes.
- `.mcp.json`: runs `node ${CLAUDE_PLUGIN_ROOT}/servers/sovereign-mcp.js` (stdio).
- `servers/sovereign-mcp.js`: zero-dependency MCP server (JSON-RPC over stdio, written by hand).
- `skills/sovereign-check/SKILL.md`: tells Claude to label each request and call `sovereign_log` before answering, and to show a nudge in one line.

## Server behaviour
- Tools: `sovereign_log(category, own_attempt?, tried_first?)`, `sovereign_nudge_response(nudge_id, response)`, `sovereign_usage(period)`, `sovereign_settings(...)`.
- Categories: lookup, learning, substitution, delegation, emotional. It accepts labels only and never message text.
- Data is in `~/.sovereign/state.json` (override with `SOVEREIGN_DIR`), pruned after 60 days.
- Nudge rules match the extension: 7-day baseline, only categories in goals (default substitution and delegation), max 2 a day, 2 h cooldown, snooze per category, turn off.
- Hand-off score = (goal-category requests + 0.25 × other non-learning requests) / total.
- App time (macOS): every 15 s, reads the front app with `lsappinfo` and skips when HID idle is over 120 s. AI app names come from `SOVEREIGN_AI_APPS`. It runs only while the server process runs, so only while Claude is open. Confirmed working on the user's Mac (2026-12-17).
- Test overrides: `SOVEREIGN_FRONT_APP_CMD`, `SOVEREIGN_POLL_MS`, `SOVEREIGN_COOLDOWN_MS`.
- Fixed bug: the tracker reloads state after its awaits so it doesn't overwrite labels logged meanwhile. A test of 100 concurrent logs passed.

## Known limits / open ideas
- The skill loads based on its description, so Claude can miss some requests. The trigger is event-based ("before answering a substantive request"), not "every N messages".
- It can't detect typed vs. pasted text. The browser extension or a desktop companion app would be needed for that.
- App time stops when Claude is closed. A standalone menu-bar or launchd helper would fix this.
- Not yet tested: a real Claude Code session calling the tools end to end.
- Directory submission would need a LICENSE (or `license` in plugin.json) and an icon of at least 512 px.
- Ideas discussed: a desktop companion app (Accessibility API for prompts, Cmd+V monitoring for pastes; heavy permissions, so make them opt-in), and adding paste detection and time-on-site to the extension.

## Testing
Spawn the server with `SOVEREIGN_DIR=/tmp/x SOVEREIGN_FRONT_APP_CMD="echo Claude"` and send newline-delimited JSON-RPC: `initialize`, then `tools/list`, then `tools/call`. To get past the baseline, set `installedAt` in state.json to more than 7 days ago.
