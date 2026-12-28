# Sovereign: context for Claude Code

Notices when AI use shifts from support to dependency. Never blocks. Started for a cognitive sovereignty stage-2 application. README.md says what it does and how to install it; this file is for working on it.

## Rules
- Zero dependencies. This is the pilot version (owner's decision, 23 Dec 2026: participants signed an agreement): exact prompts and the detailed metrics are recorded from the first start (`recordAll` in `servers/pilot.json` and `extension/pilot.json`). They leave the computer only for someone who has joined with a code, only to the study's server. AI answers and copied text are never stored or sent. The directory build has `recordAll: false`.
- The pilot only records (owner's decision, 23 Dec 2026): no survey, goals, nudges, scores, options or label check, and only ChatGPT, Claude and Gemini in the browser. `recordAll` switches this on: `forEdition()` in the store, `PILOT_TOOLS` in the MCP server, `PILOT_SETTINGS` and `lib/pilot-page.js` in the extension. The full version stays in the code. Tests run as the public version unless they set `PILOT=1` (`SOVEREIGN_EDITION` replaces `pilot.json`).
- `package.json` holds the version. `npm run sync` copies it everywhere and rebuilds the extension's worker. `npm run check` verifies.
- Run `npm test`, plus `npm run test:browser` for extension changes. Test on a copy, never on `~/.sovereign`: set `SOVEREIGN_DIR`.

## Layout
- `servers/`: `sovereign-mcp.js` (MCP server, one per app; `SOVEREIGN_SOURCE` says which), `sovereign-store.js` (files, locks, settings, v0.1 migration), `sovereign-metrics.js` (all numbers), `sovereign-labels.js` (vocabulary), `sovereign-profile.js` (survey questions, `SV1-` codes, personalised skill text; also runs on the website), `sovereign-bridge.js` (native messaging host for the browser).
- `bin/sovereign.js`, `cli/`: command line, installers, report page. Installs run from a copy in `~/.sovereign/app`.
- `extension/`: MV3 extension. Pages are ES modules. `content.js` stands alone. `worker-<version>.js` is generated from `src/worker.js` + `lib/`: don't edit it.
- Repo root is the Claude plugin (`.claude-plugin`, `.mcp.json`, `hooks`, `skills`). `packaging/` has the ChatGPT and Gemini manifests. `npm run build` makes `dist/`; the skill is copied with "Claude" → "you", and becomes `GEMINI.md`.
- `tests/fixtures/`: the original 0.1 server and 1.0.0 extension scripts. The upgrade tests use them.

## Pilot
- `servers/sovereign-pilot.js` (plugins) and `extension/lib/pilot.js` (browser) send to `central/`. Ids are fixed (`uid`, `<epoch>:<byte offset>`, a prompt's `id`, `<source>:<segment key>`), so resending is harmless; browser records that arrive both directly and through the desktop count once. Only data from after `joinedAt` is sent.
- `pilot.json` in the data folder holds the token and how far sending got. It is separate from `state.json` because older versions still running would drop unknown settings. Hooks and `sovereign_log` start sending in a detached process, at most every 30 s.
- `PILOT_SERVER=https://… npm run build` puts the address into every package and into the extension's `connect-src`. The server allows requests from extensions by CORS, so no host permission is needed.
- `central/`: Node 24, `node:sqlite`, no scripts on any page (CSP `default-src 'none'`). It reuses `resolve()` and `fold()`, so labels are worked out the same way as on the computer.
- Hooks: `hooks/prompt-reminder.js` has one table (`APPS`) with what each app sends and expects. Cursor's docs say `beforeSubmitPrompt` can't add context; the installed app (3.35.4) reads `additional_context`. Cursor also runs Claude Code's plugins, so that hook stays quiet when the input has `cursor_version`, and the server files under `cursor` when the client says so. Antigravity has no event for a new message: `isNew()` works it out from the model calls.
- `segments.current()` rows must keep their `key`: without it, each app's rows overwrote each other on the server.
- `tests/real-apps.js` runs the real Claude Code and Codex programs with a stand-in AI in a made-up home folder. `sovereign_log` has `_meta["anthropic/alwaysLoad"]`: without it, Claude Code hides the tool behind a search.
- Not verified in the real apps: Cursor and Antigravity hooks (tested with the documented inputs; Antigravity isn't installed here), signed-in AI sites, Docker image, Windows.

## Website (separate repo: `sovereign`, `extension/site`)
- `npm run build` here makes `dist/web`; `node site/sync-product.mjs <this folder>` there copies it in. The survey and labels come from this repo: don't edit `site/product`.
- `extension/site.js` answers only real clicks on `/setup` and `/report`. `packaging/extension-key.json` fixes the extension's ID for the download, not for the store zip.
- `SITE=<site-dist> npm run test:flow` runs survey → download → install → report → uninstall in Chromium with a throwaway HOME. `TEST_CLAUDE_BIN` adds Claude Code.

## Data (`~/.sovereign`, or `SOVEREIGN_DIR`)
- `state.json`: settings, `installedAt`, snoozed. Changed under `.settings.lock`, written atomically, copied to `state.backup.json`. Unreadable → kept as `state.damaged-*.json`, backup restored.
- `events/<source>.<YYYY-MM>.jsonl`: append-only `request`, `nudge`, `nudge_response`, `app_time`, `copy`. Whole months are pruned after 60 days, so pruning can't race an append. Browser records have `site` and a `uid`, which makes retries harmless.
- Locks: `.settings.lock`, `.nudge.lock` (check-and-write of the shared nudge limit), `.bridge.lock`, `tracker.lock` (`pid source version` of the one server counting app time, copies and input; others take over when it exits, and a newer version takes over from an older one at once).
- v0.1 servers keep everything in `state.json`. Their records are moved over at start and before each call and tick, because one may still be running. While it counts app time, we don't.

## Things learned the hard way
- **Worker file name.** When the extension's files were replaced under the same worker name, Chromium kept running the old worker, even after restarts. Hence the version in the name plus `skipWaiting()`. `OLD_EXTENSION=<1.0.0 folder> npm run test:browser` covers it.
- Use local calendar dates (`dayKey`), never `toISOString().slice(0, 10)`.
- Claude doesn't reliably load the skill by itself; the `UserPromptSubmit` hook is the fix. Desktop chat has no hook.
- Desktop apps and browsers don't see the terminal's PATH: installers write the absolute path to node.
- Copy watcher: one `osascript` polls the clipboard's change counter and front app, never the contents unless `copiedText` is on; it quits when its parent dies. A terminal isn't an AI app, so copies from Claude Code in a terminal aren't counted.
- OpenAI's public directory doesn't take plugins with hooks, or local servers unless you're an approved partner. Gemini CLI was replaced by Antigravity CLI on 2026-06-18; whether that loads the extension is unknown.

## Not verified yet
- Live AI sites with the new content script (selectors for copy buttons especially), Chrome's own permission prompt for Connect, ChatGPT desktop, Gemini/Antigravity, a Web Store update, Windows, the hook in a live session after reinstalling.
- Before publishing: a LICENSE, a privacy policy URL, store screenshots, and an icon of 512 px for directories.

## Look of the extension
- `extension/ui.css` follows the website's `theme.css`. The website's Minecraftia is free for personal use only and must not be shipped: `scripts/pixel-font.py` draws our own capitals (`extension/fonts/sovereign-pixel.woff`; sharp at multiples of 8 px). The nudge card on AI sites uses the system's monospace, because loading our fonts there would let sites detect the extension.

- The pilot page opens with the website's animation (`extension/media`, from the website's `media/`; `scripts/smooth-film.swift` made its film 60 frames a second), put before `#app` once: `#app` is redrawn after every change.

- The plugins' PDF (`servers/sovereign-pdf.js`, since 3.3; tool `sovereign_pdf`, skill `give-pdf`, `sovereign pdf`; pilot only) follows the extension's `lib/pdf.js`: change both together. Chrome, Edge or Brave lays it out; without one, `writePlain()` writes Latin letters only. Its answer to the AI holds no messages and no categories. `SOVEREIGN_PDF_BROWSER` and `SOVEREIGN_PDF_DIR` replace the browser and the folder in tests. The labels file (`sovereign_labels`, skill `give-labels`, `sovereign labels`) is `labels()` there and `labelsCsv()` in `lib/pilot-page.js`: change both together.

## Labels (since 2.0)
- `servers/sovereign-labels.js` is the only definition: ten categories since 3.1 (owner's decision, 23 Dec 2026; numbered 41 to 50), the rules in full (`RULES`: tool description and skill) and short (`TAG_INSTRUCTION`: what users paste into each AI, at most 1,500 characters because of ChatGPT). `npm run sync` generates `extension/lib/activities.js` and the rules in `SKILL.md`. Before 3.1 there were 38 (O*NET's work activities, numbered 1 to 38). `was` says which of the ten each is now: old numbers, names and records are still accepted and become one of the ten when read; files keep what was written. That's why the new numbers don't start at 1.
- Before 2.0 there were five labels. `BEFORE_2` carries over goals and survey answers only; old requests count as unlabelled. The survey codes (`SV1-`) didn't change.
- Every message is logged (owner's decision, 23 Dec 2026). `servers/sovereign-asked.js`: the prompt hook gives each message a `ref`, `sovereign_log` stores it, the Stop hook looks for refs without a record. Claude is asked once more (`decision: "block"`); then, and in other apps at once, the request is recorded with `category: null`. If asking didn't help, it isn't repeated for an hour. `view()` drops a `null` record once its ref has a label.
- Browser: no built-in model. The user pastes `TAG_INSTRUCTION` into each site's permanent instructions; `AI_SITES` says where those are (the instruction sent as a message is left out of the count: `INSTRUCTION` in `content.js`). A message is saved with `category: null`; `content.js` reads `[sov:N]` at the end of the newest reply and the worker fills in the label. A `label` record brings it to the desktop store. No tag: it stays unlabelled, never guessed.
- Label nudges therefore come after the reply. `verify_one_claim` needs no label and comes when a message is sent.
- Replies without a `data-message-id` or an id: `marks()` compares the text too, or an old reply drawn again would count as new.
- Reply selectors are tested on stand-in pages only (`tests/sites.js`), not on the live sites.
- The tag is only a number: seeing a label could change what people do next. `hideAtOnce()` runs in the MutationObserver, before the browser draws, on every changed block, and `hideAll()` checks the whole page; both also while paused. In the pilot no page of ours shows a label (owner's decision, 23 Dec 2026): the export is a PDF (`lib/pdf.js`: pages as pictures, complete data as attached files) and `siteReport` answers `pilot`. Letters (the codes before 2.0) are still hidden.
- The tag is hidden with a CSS highlight (`tag.css`), never by editing the page: React owns that text. In `content.js`, `CSS` is the nudge's stylesheet, so use `globalThis.CSS`.
- First real try (22 Dec 2026, old codes): 0 of 4 messages got a tag. The instruction had been sent as a message; signed-out chatgpt.com uses `data-message-role`. The signed-in page has not been inspected. `aiProblem` in settings says why a tag was missed.
- The website (separate repo) still reads `sovereign-report/1` and describes the five labels; it needs changing before the next deploy.

## Detailed metrics (always on in the pilot, off in the public version: `researchMetrics`, separately in the extension and the plugins)
- `extension/lib/measures.js` is the only definition: the list (`METRICS`), allowed fields, text measures, `deriveRows()`, CSV. `servers/sovereign-measures.js` is generated from it. Only raw fields are stored; rates, session totals and scores are worked out when read.
- `SCORING` is a draft: points, window, threshold and gap were not given with the metric list. Replace them with the team's values and change `SCORING_VERSION`.
- `null` or an empty cell means "couldn't be measured", never zero. The fourth column of `METRICS` says what plugins can measure.
- Browser: `extension/segments.js` measures, the worker stores in the `sovereign-metrics` database, the bridge copies changed rows to `metrics/chrome.*.jsonl`. Plugins: the prompt hook also runs on Stop/AfterAgent and writes `metrics/<source>.*.jsonl` (lines with the same `key` are one segment; later values win). Apps without hooks get a row from `sovereign_log`.
- `entry_tip` and `break_reflection` messages don't exist in Sovereign; their fields stay empty or false. `verify_check` is the browser's `verify_one_claim` nudge. We added `try_first`, `decide_first` and `signpost` to the list's nudge types, for Sovereign's own nudges. Affect and VAD use `servers/lexicon-starter.json` until the user adds a real list: 262 English words with values we chose ourselves, not validated, marked `english-starter` in `lexicon_language`. The NRC lexicons can't be redistributed.
- macOS counts for the plugins: with the metrics and `trackActivity` on, the watcher starts in `detail` mode and reads the key and scroll counters. `servers/sovereign-input.js` turns them into `metrics/input.*.jsonl` (kinds `front`, `keys`, `scroll`, `click`, `link`) and matches them to messages when read. A message the watcher didn't see stays empty.
- `servers/sovereign-transcript.js` reads attachments, stopped replies and resends from Claude Code's chat record (`transcript_path`). That format isn't documented and may change; unreadable means empty.
- `estimate` in `METRICS`: app-wide counts, long pastes only (`<pasted_content>` tags), or a guess (`link_opened`: a click, then a browser in front within 3 s). The CSV's `estimated` column names them.
- Scroll distance: the watcher adds an `NSEvent` global monitor (no permission needed) and reads its own event queue instead of `delay()`; with `delay()` no events arrive. `jump_size` is the furthest one movement got. `scrolled_to_end` is a guess: the chat is at its end when a message is sent, and scrolling up must be undone.
- Message box: `hooks/register.mjs` (a Claude Code hooks module, `modules` in `hooks.json`; it has no Node) hears `prompt.edit` and `prompt.submit`, `hooks/draft.mjs` does the sums, and one `metrics/draft.*.json` of numbers per message is picked up by `takeDrafts()`. Claude doesn't say what was a paste: 20 characters or more at once counts as one. Apps without it fall back to macOS counts, where only a click between typing shows a cursor move.
- Doesn't work, tried 22 Dec 2026 in the desktop app: `onScreen` on `AssistantMessage` isn't reported, and `CGEventSourceKeyState` doesn't see key presses.
- `copiedText` (`read_copied_text`, off by default): the watcher starts in `detail text` mode. `servers/sovereign-copied.js` compares in memory and writes `copied` records with numbers only. `open.*.json` then also holds the chat record's path.
- `promptText` (`save_prompts`, off by default, the owner's decision of 22 Dec 2026): the prompt hook writes exact prompts to `prompts/<source>.jsonl` through `servers/sovereign-prompts.js`. Deleted 31 days after sending. Never include them in metrics, exports, reports or the browser bridge; `sovereign prompts` and, in the pilot, the PDF are the only ways out.
- `on` and `off` records say when somebody was watching. Values that need the whole stretch (first action, reading rate, wait before writing) stay empty if watching began partway.
- In the browser, regenerate, stop and attachments are read from English button names and page events, not checked on the live sites.

## Test overrides
`SOVEREIGN_FRONT_APP_CMD`, `SOVEREIGN_COPY_WATCH_CMD`, `SOVEREIGN_POLL_MS`, `SOVEREIGN_FLUSH_MS`, `SOVEREIGN_COOLDOWN_MS`, `SOVEREIGN_FOLLOW_UP_MS`, `SOVEREIGN_AI_APPS`, `SOVEREIGN_NO_OPEN`.
