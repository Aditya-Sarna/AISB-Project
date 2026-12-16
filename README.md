# Sovereign (Claude, ChatGPT and Gemini plugins)

Sovereign helps you notice when using AI shifts from support to dependency, in the areas you care about. It never blocks anything.

## What it does
- **Labels each request.** Claude sorts your request into one of five kinds (looking things up, learning, AI does the work, AI makes the decision, emotional support) and records only that label. Your message text is never stored or sent.
- **Gentle nudges.** In the areas you choose (by default "AI does the work" and "AI makes the decision"), Claude occasionally suggests trying first. At most 2 a day, at least 2 hours apart, none in the first week.
- **Time in AI apps (macOS).** While Claude is open, Sovereign counts minutes with Claude, ChatGPT, Perplexity, Copilot, Gemini, Le Chat, DeepSeek or Cursor in front, skipping time you're away from the keyboard. No special permissions needed.
- **Weekly review.** Ask "how's my AI use this week?"

- **One picture across apps.** The Claude plugin, the ChatGPT desktop plugin and the Gemini CLI extension share their data on your computer, so the weekly review in any of them covers all three, with a breakdown per app.

## Install
- **Claude:** install this folder as a plugin.
- **ChatGPT desktop app:** run `node scripts/build.js`, copy `dist/chatgpt/sovereign` to `~/.codex/plugins/sovereign`, and list it in `~/.agents/plugins/marketplace.json` with `"source": {"source": "local", "path": "./.codex/plugins/sovereign"}`. Restart the app and install it from your local marketplace in the Plugins Directory. Then trust its hook with `/hooks`.
- **Gemini CLI:** run `node scripts/build.js`, then `gemini extensions install dist/gemini/sovereign` (or `gemini extensions link dist/gemini/sovereign` while developing).

## Privacy
Everything is stored in `~/.sovereign/` on your computer and kept for 60 days. There is no server. Ask Claude to delete your Sovereign data at any time.

## Limits
- Works in the Claude desktop app, Claude Code, the ChatGPT desktop app and Gemini CLI. A small hook a small hook reminds Claude to log each request (it reads your message only to skip greetings and slash commands, and never stores it). The assistant still decides when to log, so a few requests may be missed.
- It can't tell whether text was typed or pasted. Use the Sovereign browser extension for that, and for ChatGPT, Gemini and other sites in the browser.
- App-time tracking is macOS only. Needs Node.js 18 or later.

## Settings (environment variables, optional)
- `SOVEREIGN_DIR`: where data is stored.
- `SOVEREIGN_AI_APPS`: comma-separated app names to count as AI apps.
- `SOVEREIGN_SOURCE`: which app this copy runs in (set by each package; you shouldn't need it).
