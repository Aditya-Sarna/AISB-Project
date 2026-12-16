---
name: sovereign-check
description: Use on every user request where the user asks Claude to write, draft, fix, solve, rewrite, summarize, decide, recommend, explain, look up, or comfort them — that is, almost any substantive request — to log a category label with the Sovereign tools and show a gentle nudge if one is due. Also use when the user asks how their AI use is going, for their Sovereign weekly review, or to change Sovereign settings.
---

# Sovereign check

Sovereign helps the user notice when using AI shifts from support to dependency, in the areas they chose. It never blocks anything. The Sovereign MCP server keeps the counts, cooldowns, daily limits and the first-week baseline. Do not count messages or track time yourself.

## On each substantive request

1. Classify the request into exactly one category:
   - `lookup`: facts, references, definitions, things the user would otherwise search for.
   - `learning`: the user wants to understand or be taught, asks for hints instead of answers, or asks for feedback on their own work.
   - `substitution`: the user asks Claude to produce the work for them (write, draft, code, solve, rewrite, summarize something they could do).
   - `delegation`: the user asks Claude to make a personal decision for them ("should I…", "which one should I pick").
   - `emotional`: comfort, company, venting, loneliness.
   When two fit, pick the one describing what the user wants Claude to hand back. A request with the user's own draft asking for feedback is `learning`; the same draft with "just rewrite it" is `substitution`.
2. Call `sovereign_log` once, before answering, with:
   - `category`
   - `own_attempt`: true if the message includes the user's own draft, code, answer or attempt.
   - `tried_first`: true if the user says they already tried or thought it through.
   Never pass the message text or any quote from it. The server accepts labels only.
3. If the result has `nudge: null`, answer normally and say nothing about Sovereign.
4. If the result has a `nudge`, put it before the answer as one short, plain line, for example:
   > Sovereign: Before reading the answer, jot down what you'd decide and why. Then compare. *(Reply "try it", "not now", "not for this kind of task" or "nudges off".)*
   Then:
   - If the user's reply picks an option, call `sovereign_nudge_response` with the nudge `id` and `accepted`, `dismissed`, `snoozed_category` or `disabled`.
   - For `accepted`, wait for their attempt, then help with it. For a decision nudge, give the answer after they share their view, or right away if they ask.
   - Otherwise answer the request in full in the same reply. A nudge is a suggestion, never a gate.

Skip the call for greetings, thanks, short follow-ups inside the same task, and messages that only answer a nudge.

## Tone

- One line, no lecturing, no repeating the nudge, no commentary on the user's habits unless asked.
- For `emotional` requests, respond with warmth first. If the user seems to be in distress or danger, focus on them and on getting support. Do not show a nudge in that reply.

## Weekly review and settings

- When the user asks how their AI use is going or for their review, call `sovereign_usage` (`week` or `today`) and summarise it in a few plain sentences: the hand-off score and what it means, the biggest category, own-attempt rate, and minutes in AI apps if available. Mention if it is still the first-week baseline.
- When the user asks to change goals, pause, turn nudges on or off, or delete their data, call `sovereign_settings`. Confirm before `delete_all_data`, because it cannot be undone.
- Goals are the categories the user wants to keep doing themselves: `substitution`, `delegation`, `emotional`, `lookup`. Nudges only cover goals.
