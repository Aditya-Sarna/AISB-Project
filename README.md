# Sovereign (Claude plugin)

Sovereign helps you notice when using AI shifts from support to dependency, in the areas you care about. It never blocks anything.

## What it does
- **Labels each request.** Claude sorts your request into one of five kinds (looking things up, learning, AI does the work, AI makes the decision, emotional support) and records only that label. Your message text is never stored or sent.
- **Gentle nudges.** In the areas you choose (by default "AI does the work" and "AI makes the decision"), Claude occasionally suggests trying first. At most 2 a day, at least 2 hours apart, none in the first week.
- **Time in AI apps (macOS).** While Claude is open, Sovereign counts minutes with Claude, ChatGPT, Perplexity, Copilot, Gemini, Le Chat, DeepSeek or Cursor in front, skipping time you're away from the keyboard. No special permissions needed.
- **Weekly review.** Ask "how's my AI use this week?"

## Privacy
Everything is stored in `~/.sovereign/state.json` on your computer and kept for 60 days. There is no server. Ask Claude to delete your Sovereign data at any time.

## Limits
- Works in the Claude desktop app and Claude Code. Claude decides when to log, so a few requests may be missed.
- It can't tell whether text was typed or pasted. Use the Sovereign browser extension for that, and for ChatGPT and other sites in the browser.
- App-time tracking is macOS only. Needs Node.js 18 or later.

## Settings (environment variables, optional)
- `SOVEREIGN_DIR`: where data is stored.
- `SOVEREIGN_AI_APPS`: comma-separated app names to count as AI apps.
