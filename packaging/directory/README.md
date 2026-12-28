# Sovereign

Sovereign helps you notice when using AI shifts from support to dependency, in the areas you care about. It counts the *kinds* of things you ask for, now and then suggests trying something yourself first, and gives you a weekly review. It never blocks anything.

It runs in Claude Code (the terminal and the desktop app's Code tab) and in Cowork sessions on your own computer. It doesn't run in chat on the web or on phones, because it keeps your data on your computer.

## Install

```
/plugin install sovereign --marketplace Aditya-Sarna/sovereign
```

You need [Node.js](https://nodejs.org) 18 or later. Start a new session after installing. Optional: answer the one-minute survey at https://sovereign-ai-habits.vercel.app/setup and paste the code it gives you (it starts with `SV1-`) into Claude.

## Try it

- "How's my AI use this week?" shows how much you handed over, how often you tried first, and how that compares with the week before.
- "Decide for me: should I take the job in Oslo or stay?" is logged as a decision. After the first week, if you want to keep making decisions yourself, you may see one line asking what you'd choose first. You still get the answer.
- "Don't count admin emails, and at most one nudge a day" changes your settings.
- "Pause Sovereign" stops all counting and nudges. "Delete all my Sovereign data" erases everything, after asking you to confirm.

## What it does on your computer

- **A reminder with each message.** A hook adds a short note asking Claude to pick a label for your request and call `sovereign_log`. Each message gets a random reference; if it has no label when Claude finishes, the hook asks once more, and otherwise records the request without a label. The hook reads your message only to skip Claude's own commands such as /clear, and keeps none of it, unless you turn on the detailed metrics or saving prompts below.
- **Labels.** For each request it stores the time, one of ten kinds of work (such as finding information, making something original or deciding), one of eight topics, and whether you included your own attempt or tried first. **Never the words of your message or the answer**, unless you turn on saving prompts below.
- **Nudges.** One short line, only for the kinds you chose, at most 2 a day by default, and none in the first week.
- **Activity counts (macOS only).** While the plugin runs, it checks every few seconds which app is in front, using the system tools `lsappinfo`, `ioreg` and `osascript`. It counts minutes in AI apps, how many times you copied while in one, and between requests, your clicks and the times you left the app. It never stores what you clicked or copied, which other apps you used, or which keys you pressed. Say "turn off Sovereign activity tracking" or "turn off copy tracking" to stop those counts; pausing Sovereign stops the minutes too.
- **Detailed metrics for research (off unless you turn them on).** The hook then also measures each message and Claude's reply (lengths, punctuation, emotion-word counts, times) and stores those numbers with your time zone. In Claude Code it also reads the app's own record of the chat to see whether a file was attached, the reply was stopped, or the message was sent again. On macOS, while an AI app is in front, it also counts key presses (how many, never which keys), scrolling (how often and how far) and clicks, with their times, and notes when a click was followed by a switch to a browser. In Claude Code it also watches the message box while you write: the text stays in memory until you send, and only numbers are saved (characters typed, time spent, cursor moves, paste length and how much of the paste you kept). If you also turn on `read_copied_text` (off by default), it reads text you copy in an AI app, compares it in memory with the reply, and saves only its length, the share that matched and whether it was code. Never the text.
- **Your exact prompts (off unless you turn them on).** With `save_prompts` on, the hook also saves the full text of each prompt you send, including what you pasted, in `~/.sovereign/prompts`. It isn't encrypted, and each prompt is deleted after 20 days. Claude's answers aren't saved. Say "stop saving my prompts" to turn it off.
- **Your survey answers**, if you give them. Claude sees them as a few plain lines in each session, so it can fit the nudges to you.

It makes no network requests, has no account and no server, installs no packages, and changes no Claude settings.

## Your data

Everything is in `~/.sovereign` on your computer, readable only by your account, and removed after about 60 days (saved prompts after 20). If you also use Sovereign's optional tools for other AI apps, they share this folder. The full privacy policy is in [PRIVACY.md](https://github.com/Aditya-Sarna/sovereign/blob/main/claude-plugin/PRIVACY.md).

## If something isn't working

- **"I never see a nudge."** That's expected in the first week. After that, nudges cover only the kinds you chose, up to the daily limit. Ask "what are my Sovereign settings?" to check.
- **"Nothing is counted."** Check that `node --version` shows 18 or later, then start a new session. Claude picks the labels, so it can miss some requests.
- **Anything else:** open an issue at https://github.com/Aditya-Sarna/sovereign/issues.

## What it can't tell you

The reliance score is a rough guide, not a measurement. Its weights are a judgement, not research. Sovereign isn't medical or psychological advice.

MIT licence.
