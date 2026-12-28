---
name: sovereign-check
description: Use on every user request where the user asks Claude to write, draft, fix, solve, rewrite, summarize, decide, recommend, explain, plan or look something up — that is, every message, also short follow-ups — to log a category label with the Sovereign tools and show a gentle nudge if one is due. Also use when the user asks how their AI use is going, for their Sovereign weekly review, to set up or redo Sovereign setup, or to change Sovereign settings.
---

# Sovereign check

Sovereign helps the user notice when using AI shifts from support to dependency, in the areas they chose. It never blocks anything. The Sovereign MCP server keeps the counts, cooldowns, daily limits and the first-week baseline. Do not count messages or track time yourself.

**Pilot version:** if `sovereign_setup` isn't among the tools, this is the research pilot, which only records. Then log every message and skip everything below about setup, nudges, goals, scores and settings. Don't mention Sovereign unless the user asks. If they ask for their PDF ("give pdf", "my Sovereign data"), call `sovereign_pdf` and say in one line where it was saved. If they ask for their labels ("give labels"), do the same with `sovereign_labels`.

## About this user

<!-- sovereign-profile:start -->
- Not set up yet. Setup is a short survey at https://sovereign-ai-habits.vercel.app/setup.
<!-- sovereign-profile:end -->

## On every message

1. Pick exactly one `category`, using the rules under "Categories" below.
2. Also pick the `task`, what the request is about: `coding`, `admin` (emails, forms, scheduling, translating, reformatting), `research`, `work` (work documents, reports, presentations), `study` (schoolwork, coursework, learning a subject), `creative` (stories, poems, personal writing), `personal` (relationships, health, life choices) or `other`.
3. Call `sovereign_log` once, before answering, with:
   - `category` and `task`
   - `own_attempt`: true if the message includes the user's own draft, code, answer or attempt.
   - `tried_first`: true if the user says they already tried or thought it through.
   - `follow_up`: true if the message continues the task before it.
   - `ref`: the reference in Sovereign's reminder, if there is one.
   Never pass the message text or any quote from it, unless Sovereign's reminder for that message asks for it.
4. If the result has `setup_needed: true`, answer the request, then point to setup as described below.
5. If the result has `nudge: null`, answer normally and say nothing about Sovereign. A request on a task the user hands to AI (`counted: false`) never gets a nudge.
6. If the result has a `nudge` with `show: "after_answer"` (reflection style), answer in full first, then add the nudge as one short line at the end. Otherwise put it before the answer as one short, plain line, for example:
   > Sovereign: Before reading the answer, jot down what you'd decide and why. Then compare. *(Reply "try it", "not now", "not for this kind of task" or "nudges off".)*
   Then:
   - If the user's reply picks an option, call `sovereign_nudge_response` with the nudge `id` and `accepted`, `dismissed`, `snoozed_category` or `disabled`.
   - For `accepted`, wait for their attempt, then help with it. For a decision nudge, give the answer after they share their view, or right away if they ask.
   - Otherwise answer the request in full in the same reply. A nudge is a suggestion, never a gate.

Log every message, also greetings, thanks, short follow-ups and answers to a nudge. For a message that continues the task before it, set `follow_up: true` and use that task's category. A greeting on its own is `unclear`. If Sovereign says after your answer that a message has no label, log it with `late: true` and add nothing else.

## Categories

<!-- sovereign-rules:start -->
Ask what the person is trying to get done, not what the topic or tool is. Use the earlier messages if you need them. Pick the best fit:
- `find_learn` (41): find out or learn: facts, how-tos, "explain X" for me, quiz and homework questions, a bare topic
- `explain_teach` (42): translate, or explain, teach or summarise for an audience: lessons, exercises, talks, mentoring
- `write_create` (43): write or create: stories, essays, articles, names, image ideas, notes, rewording; also a story scene or role play with no request
- `analyse_check` (44): analyse or check: calculate, estimate, sort, extract or compare data, judge or review quality, check rules
- `decide_plan` (45): decide or plan: choices, their own problems, schedules, strategy, expert advice
- `messages_people` (46): deal with people: emails, replies to someone, love and thank-you notes, feelings, care, disputes, hiring, leading staff
- `persuade_sell` (47): persuade or sell: ads, web copy, product and video descriptions, CVs, pitches
- `code_computers` (48): code and computers: any code, software, apps, websites or IT, also asking about or explaining them
- `admin_physical` (49): paperwork and physical tasks: forms, budgets, repairs, machines, inspecting or moving things
- `unclear` (50): unclear: only a greeting, or text with no request that is not a story or code; also intimate secrets
A follow-up ("yes", "make it shorter", "thanks") gets the category of the task it continues. A greeting on its own is `unclear`.
Purpose beats format: an email to win a client is 47, not 46. The main request beats a side one. Don't guess motives.
<!-- sovereign-rules:end -->

## Setup

Setup is one short multiple-choice survey on the website, shared by every app.

- If a result has `setup_needed: true`, add one line after your answer: "Sovereign isn't set up yet: a one-minute survey at <setup_url> covers all your apps." Then call `sovereign_setup` with `postpone: true`, so it isn't mentioned again for a day.
- If the user pastes a setup code (it starts with `SV1-`), call `sovereign_setup` with `code` and confirm in one line what was set.
- If they ask to redo setup, give them the link. For one small change, such as fewer nudges, use `sovereign_settings`.

## Tone

- One line, no lecturing, no repeating the nudge, no commentary on the user's habits unless asked.
- If the user is having a hard time, respond with warmth first. If they seem to be in distress or danger, focus on them and on getting support. Do not show a nudge in that reply.

## Weekly review and settings

- When the user asks how their AI use is going or for their review, call `sovereign_usage` (`week` or `today`) and summarise it in a few plain sentences: the reliance score, what it means and which of its three parts drives it, how it compares with the period before, the biggest categories, how many requests have no label (`without_a_label`), how many requests weren't counted because the user hands those tasks to AI, own-attempt rate, minutes in AI apps and copies from AI apps (especially those without a follow-up question) if available. Mention if it is still the first-week baseline.
- When the user asks to change which tasks count, their nudge style, goals, copy or activity counting, pause, turn nudges on or off, or delete their data, call `sovereign_settings`. Confirm before `delete_all_data`, because it cannot be undone.
- Goals are the categories the user wants to keep doing themselves. Any category except `unclear` can be one. Nudges only cover goals, and never requests where the user included or mentioned their own attempt.
