# Sovereign

Sovereign helps you notice when using AI shifts from support to dependency, in the areas you care about. It never blocks anything, and everything stays on your computer.

| Part | Covers |
|---|---|
| Claude | Claude Code and the Claude desktop app (chat and Code) |
| ChatGPT | the ChatGPT desktop app and Codex |
| Gemini | Gemini CLI and Antigravity |
| Browser extension | ChatGPT, Claude, Gemini, Copilot, Le Chat and DeepSeek in Chrome, Edge, Brave and similar |
| `sovereign` command | one report over all of them, exports, installs |

## What it does
- **Labels each request** as looking things up, learning, AI does the work, AI makes the decision, or emotional support. Only the label is kept, never your message.
- **Nudges you, gently,** in the areas you choose: at most 2 a day by default, at least 2 hours apart, none in the first week.
- **Counts copies** from AI answers, and how many had no follow-up question within 3 minutes.
- **Counts minutes** in AI apps (macOS).
- **Notes what you did before each request:** clicks, times you left the app or page, time away, time typing, pastes. Counts only.
- **Fits you.** One survey on the website sets the goals, the nudges and the skill file of every app.
- **One score.** The reliance score (0–100) covers all apps: handed over 60%, straight to AI 25%, copies without a follow-up 15%. The weights are a judgement, not research.
- **Weekly review.** Ask "how's my AI use this week?", open the browser extension, or see everything together on the [report page](https://sovereign-ai-habits.vercel.app/report) or with `sovereign open`.

## Install
Answer the survey at [sovereign-ai-habits.vercel.app/setup](https://sovereign-ai-habits.vercel.app/setup), download, and open the installer inside. It sets up every app it finds, then shows the last step for the browser. From a clone: `npm run build`, then `node dist/cli/bin/sovereign.js setup --code <your code>`.

### One app at a time
You need [Node.js](https://nodejs.org) 18 or later for everything except the browser extension. Get the zips from a release, or run `npm run build` to make them in `dist/release/`.

**Browser.** Unzip `sovereign-browser-extension`, open `chrome://extensions`, turn on Developer mode, choose *Load unpacked* and pick the folder. To upgrade, replace the files in the same folder and press the reload button; a different folder starts with empty data.

**Claude Code.** Install `sovereign-claude-plugin` in the app's plugin settings, or run `claude --plugin-dir <unzipped folder>`.

**Everything else** uses the command line. Unzip `sovereign-cli`, then in that folder:

```bash
node bin/sovereign.js install claude-desktop
```
```bash
node bin/sovereign.js install codex
```
```bash
node bin/sovereign.js install browser --extension-id YOUR_EXTENSION_ID
```

The last one links the browser to the desktop apps. The extension's weekly review has a Connect button and shows this command with your ID filled in. To type just `sovereign`, run `npm link` in that folder. Undo any of them with `uninstall`.

**Gemini CLI.** `gemini extensions install <unzipped sovereign-gemini-extension folder>` (the folder must be called `sovereign`).

Check everything with `sovereign doctor`.

## Analysis
`sovereign export --out records.csv` writes every record from every app: time, app, kind of request, task, own attempt, nudge and response. `--format json` does the same as JSON. The extension's *Export a summary* gives numbers only, for studies.

## Limits
- In the plugins the assistant decides when to log, so some requests are missed. Claude desktop chat has no prompt hook, so it misses more.
- Browser requests have no task label. They show as "Other", and tasks you've chosen not to count don't apply to them.
- Browser nudges count toward the plugins' daily limit when connected, but not the other way round.
- The score inside the browser extension covers only the browser and leaves out lookups; the combined report counts them a quarter. Compare each with itself.
- Minutes and desktop copy counting are macOS only. Linking the browser isn't available on Windows yet.
- When an AI site changes its page, the extension may miss messages or copies there until it's updated.

## Privacy
See [PRIVACY.md](PRIVACY.md).

## Development
No dependencies. `npm test` runs everything but the browser; `npm run test:browser` drives a real Chromium, and `SITE=<site-dist> npm run test:flow` does the whole journey from survey to report. After editing `extension/src` or `extension/lib`, or changing the version in `package.json`, run `npm run sync`. More in [CLAUDE.md](CLAUDE.md).
