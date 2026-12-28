# Sovereign (AISB Project)

Sovereign records how people use AI assistants, for a research pilot on over-reliance on AI. This pilot version only records: it shows no scores or nudges and never blocks anything.

## Parts

| Part | Covers |
|---|---|
| Browser extension | ChatGPT, Claude and Gemini, in Chrome and similar browsers |
| Desktop plugins | Claude, ChatGPT/Codex, Cursor and Antigravity |
| Study server (`central/`) | Optional: brings together what participants send |

## What it records

- **Every message:** its exact text, kept for 31 days, and which of ten kinds of work it is. The AI you're using picks the kind.
- **About 60 metrics per message,** such as typing time, copying, pasting, scrolling, reply length and time between messages.

Everything stays on your computer unless you join a study that uses the server. You can pause recording, or export or delete your data, at any time. See [PRIVACY.md](PRIVACY.md).

## Install

You need [Node.js](https://nodejs.org) 18 or later. Build the packages first:

```bash
npm run build
```

The zips are then in `dist/release/`.

**Browser extension**
1. Unzip `sovereign-browser-extension`.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click **Load unpacked** and choose the unzipped folder.
4. Reload any ChatGPT, Claude or Gemini tabs that were already open.
5. On Sovereign's page, follow the one-time step for each AI, so that its messages get labels.

**Claude Code:** install `sovereign-claude-plugin` in the app's plugin settings.

**Other desktop apps:** unzip `sovereign-setup` and follow `READ ME FIRST.txt`.

## Get your data

- **Browser:** use the export button on Sovereign's page.
- **Desktop apps:** say "give pdf" or "give labels" in the chat. The files are saved in Downloads.

## Limits

- Typing, scrolling and app-switching in the desktop apps are measured on macOS only, and some values are estimates.
- When an AI site changes its page, the extension may miss or miscount things until it's updated.
- The labels have been checked against other AIs' labels, not against people's.

## Development

There are no dependencies. Run `npm run sync` after changing the extension or the version.

```bash
npm test
```

```bash
npm run test:browser
```

More in [CLAUDE.md](CLAUDE.md) and [CHANGELOG.md](CHANGELOG.md). Licence: [MIT](LICENSE).
