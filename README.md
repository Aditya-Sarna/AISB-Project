# Sovereign

Sovereign helps you notice when using AI shifts from support to dependency, in the areas you care about. It never blocks anything. Everything stays on your computer, unless you take part in the pilot study.

| Part | Covers |
|---|---|
| Claude | Claude Code and the Claude desktop app (chat and Code) |
| ChatGPT | the ChatGPT desktop app and Codex |
| Cursor | the Cursor app, now called Grok Build |
| Gemini | Antigravity and Gemini CLI |
| Browser extension | ChatGPT, Claude and Gemini in Chrome, Edge, Brave and similar |
| `sovereign` command | one report over all of them, exports, installs |
| Study server | `central/`: brings together what each pilot participant sends from all their apps |

**The pilot version only records.** No survey, goals, nudges, scores or settings, whatever this page says about them below; those belong to the public version. People can pause, leave the study, and export or delete their data.

## What it does
- **Labels each request** as one of ten kinds of work, by what you're trying to get done. The AI you're using picks the label, in the plugins and in the browser. The pilot version also keeps your exact prompts for 31 days.
- **Nudges you, gently,** in the areas you choose: at most 2 a day by default, at least 2 hours apart, none in the first week.
- **Counts copies** from AI answers, and how many had no follow-up question within 3 minutes.
- **Counts minutes** in AI apps (macOS).
- **Notes what you did before each request:** clicks, times you left the app or page, time away, time typing, pastes. Counts only.
- **Fits you.** One survey on the website sets the goals, the nudges and the skill file of every app.
- **One score.** The reliance score (0–100) covers all apps: asking for what you want to keep doing 60%, straight to AI 25%, copies without a follow-up 15%. The weights are a judgement, not research.
- **Weekly review.** Ask "how's my AI use this week?", open the browser extension, or see everything together on the [report page](https://sovereign-ai-habits.vercel.app/report) or with `sovereign open`.

## Install
Answer the survey at [sovereign-ai-habits.vercel.app/setup](https://sovereign-ai-habits.vercel.app/setup), copy the line it gives you, and paste it in Terminal (on Windows, download and open the installer). It sets up every app it finds, then shows the last step for the browser. From a clone: `npm run build`, then `node dist/cli/bin/sovereign.js setup --code <your code>`.

### One app at a time
You need [Node.js](https://nodejs.org) 18 or later for everything except the browser extension; the Mac and Linux installer adds it if it's missing. Get the zips from a release, or run `npm run build` to make them in `dist/release/`.

**Browser.** Unzip `sovereign-browser-extension`, open `chrome://extensions`, turn on Developer mode, choose *Load unpacked* and pick the folder. To upgrade, replace the files in the same folder and press the reload button; a different folder starts with empty data.

Then, once for each AI you use, press *Copy and open settings* on the extension's page, paste, and save. ChatGPT, Claude and Gemini then label their own chats, in every new chat. Without it, messages are recorded but not labelled.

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

## The pilot study
The researchers run `central/` (see [its guide](central/README.md)) and build the packages with its address: `PILOT_SERVER=https://… npm run build`. Participants sign up on its page, get one personal code, and enter it in the installer and in the browser extension. From then on, all their apps send to the same person's record. `sovereign pilot status` shows whether that works.

## Your PDF (pilot)
Say "give pdf" in Claude, ChatGPT/Codex, Cursor or Antigravity (in Claude Code also `/sovereign:give-pdf`), or run `sovereign pdf`. It saves `sovereign-pilot-desktop.pdf` in Downloads: every message from the desktop apps on this computer with its metrics, and the complete data attached. The browser extension has its own button.

Say "give labels" (or `/sovereign:give-labels`, or run `sovereign labels`) for `sovereign-labels-desktop.csv`: each prompt from the desktop apps with its label's number, and nothing else. The number is empty if the AI gave no label.

## Analysis
`sovereign export --out records.csv` writes every record from every app: time, app, kind of request, task, own attempt, nudge and response. `--format json` does the same as JSON. `sovereign metrics on` records the detailed research metrics (one row per message, see `servers/sovereign-measures.js`), and `sovereign metrics --out metrics.csv` writes them. The extension's *Export a summary* gives numbers only, for studies.

## Limits
- In Claude Code, Codex, Cursor and Antigravity every message is recorded: if the AI forgets the label, it is asked once more, and otherwise the request counts as unlabelled. Codex runs the hooks only after you allow them (Settings > Hooks). Claude desktop chat has no hooks, so requests can be missed there.
- Browser requests have no task label. They show as "Other", and tasks you've chosen not to count don't apply to them.
- Browser nudges count toward the plugins' daily limit when connected, but not the other way round.
- The score inside the browser extension covers only the browser, and is only the share of what you want to keep doing. Compare each with itself.
- How well the AIs pick among the ten kinds has been checked only against other AIs' labels on public and made-up messages (`tests/labels/`), not against people.
- Minutes and desktop copy counting are macOS only. Linking the browser isn't available on Windows yet.
- When an AI site changes its page, the extension may miss messages or copies there until it's updated.

## Privacy
See [PRIVACY.md](PRIVACY.md).

## Development
No dependencies. `npm test` runs everything but the browser; `npm run test:browser` drives a real Chromium, and `SITE=<site-dist> npm run test:flow` does the whole journey from survey to report. After editing `extension/src` or `extension/lib`, or changing the version in `package.json`, run `npm run sync`. More in [CLAUDE.md](CLAUDE.md).
