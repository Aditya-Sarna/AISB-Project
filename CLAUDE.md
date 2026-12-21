# Sovereign: context for Claude Code

Notices when AI use shifts from support to dependency. Never blocks. Started for a cognitive sovereignty stage-2 application. README.md says what it does and how to install it; this file is for working on it.

## Rules
- Zero dependencies. Never store or send message text: only the labels in `servers/sovereign-labels.js`.
- `package.json` holds the version. `npm run sync` copies it everywhere and rebuilds the extension's worker. `npm run check` verifies.
- Run `npm test`, plus `npm run test:browser` for extension changes. Test on a copy, never on `~/.sovereign`: set `SOVEREIGN_DIR`.

## Layout
- `servers/`: `sovereign-mcp.js` (MCP server, one per app; `SOVEREIGN_SOURCE` says which), `sovereign-store.js` (files, locks, settings, v0.1 migration), `sovereign-metrics.js` (all numbers), `sovereign-labels.js` (vocabulary), `sovereign-profile.js` (survey questions, `SV1-` codes, personalised skill text; also runs on the website), `sovereign-bridge.js` (native messaging host for the browser).
- `bin/sovereign.js`, `cli/`: command line, installers, report page. Installs run from a copy in `~/.sovereign/app`.
- `extension/`: MV3 extension. Pages are ES modules. `content.js` stands alone. `worker-<version>.js` is generated from `src/worker.js` + `lib/`: don't edit it.
- Repo root is the Claude plugin (`.claude-plugin`, `.mcp.json`, `hooks`, `skills`). `packaging/` has the ChatGPT and Gemini manifests. `npm run build` makes `dist/`; the skill is copied with "Claude" → "you", and becomes `GEMINI.md`.
- `tests/fixtures/`: the original 0.1 server and 1.0.0 extension scripts. New code is compared with them.

## Website (separate repo: `sovereign`, `extension/site`)
- `npm run build` here makes `dist/web`; `node site/sync-product.mjs <this folder>` there copies it in. The survey and labels come from this repo: don't edit `site/product`.
- `extension/site.js` answers only real clicks on `/setup` and `/report`. `packaging/extension-key.json` fixes the extension's ID for the download, not for the store zip.
- `SITE=<site-dist> npm run test:flow` runs survey → download → install → report → uninstall in Chromium with a throwaway HOME. `TEST_CLAUDE_BIN` adds Claude Code.

## Data (`~/.sovereign`, or `SOVEREIGN_DIR`)
- `state.json`: settings, `installedAt`, snoozed. Changed under `.settings.lock`, written atomically, copied to `state.backup.json`. Unreadable → kept as `state.damaged-*.json`, backup restored.
- `events/<source>.<YYYY-MM>.jsonl`: append-only `request`, `nudge`, `nudge_response`, `app_time`, `copy`. Whole months are pruned after 60 days, so pruning can't race an append. Browser records have `site` and a `uid`, which makes retries harmless.
- Locks: `.settings.lock`, `.nudge.lock` (check-and-write of the shared nudge limit), `.bridge.lock`, `tracker.lock` (pid of the one server counting app time and copies; others take over when it exits).
- v0.1 servers keep everything in `state.json`. Their records are moved over at start and before each call and tick, because one may still be running. While it counts app time, we don't.

## Things learned the hard way
- **Worker file name.** When the extension's files were replaced under the same worker name, Chromium kept running the old worker, even after restarts. Hence the version in the name plus `skipWaiting()`. `OLD_EXTENSION=<1.0.0 folder> npm run test:browser` covers it.
- The CJK ranges in `classifier.js` are escape codes because U+F900 turns into another character when copied. Features must match training exactly.
- Use local calendar dates (`dayKey`), never `toISOString().slice(0, 10)`.
- Claude doesn't reliably load the skill by itself; the `UserPromptSubmit` hook is the fix. Desktop chat has no hook.
- Desktop apps and browsers don't see the terminal's PATH: installers write the absolute path to node.
- Copy watcher: one `osascript` polls the clipboard's change counter and front app, never the contents; it quits when its parent dies. A terminal isn't an AI app, so copies from Claude Code in a terminal aren't counted.
- OpenAI's public directory doesn't take plugins with hooks, or local servers unless you're an approved partner. Gemini CLI was replaced by Antigravity CLI on 2026-06-18; whether that loads the extension is unknown.

## Not verified yet
- Live AI sites with the new content script (selectors for copy buttons especially), Chrome's own permission prompt for Connect, ChatGPT desktop, Gemini/Antigravity, a Web Store update, Windows, the hook in a live session after reinstalling.
- Before publishing: a LICENSE, a privacy policy URL, store screenshots, and an icon of 512 px for directories.

## Test overrides
`SOVEREIGN_FRONT_APP_CMD`, `SOVEREIGN_COPY_WATCH_CMD`, `SOVEREIGN_POLL_MS`, `SOVEREIGN_FLUSH_MS`, `SOVEREIGN_COOLDOWN_MS`, `SOVEREIGN_FOLLOW_UP_MS`, `SOVEREIGN_AI_APPS`, `SOVEREIGN_NO_OPEN`.
