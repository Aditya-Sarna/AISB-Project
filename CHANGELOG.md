# Changelog

## 3.5.7

- Browser: copying a code block with its own button could be logged as a copy of the whole reply (`is_code_block_copy` false, `copy_rate` 1). ChatGPT's signed-in page can draw code blocks without the usual `<pre>`, and a bar that stood apart from its code, or held a long file name, wasn't linked to it. On that page such a reply is also logged as having code again (`output_modality`), and the title above the code no longer counts in its length. The button under the reply still counts as copying the reply. Rows from before can't be corrected.

## 3.5.6

- Browser, ChatGPT: a name in a sentence that opens a card when clicked, such as "Narendra Modi", counts as part of the reply again. ChatGPT makes it a button, and buttons were left out: an 84-character reply was logged as 71 and 45 copied characters as 32. This also corrects the share copied and the reading rate. Copy buttons and source pills still don't count. Rows from before can't be corrected.

## 3.5.5

- Browser, ChatGPT: the text on a card beside the reply, such as the clock ChatGPT shows for the time, no longer counts as part of the reply. A 34-character reply was logged as 71, so the share copied was 0.225 instead of 0.471. This also corrects the reading rate. The card is known by its looks (a box with its own surface around a drawing). Rows from before can't be corrected.

## 3.5.4

- Browser: leaving the AI's tab was often counted twice, because the browser can say "back" for a moment while the user is leaving (`tab_switch_per_ten` said 8 for 4). Being away for less than a quarter of a second, or back for less than a tenth, no longer counts. The time away after opening a link (`tab_time_spent`) no longer stops at such a moment.
- Browser: opening Sovereign's own popup, and the report from it, no longer counts as leaving the AI.

## 3.5.3

- Browser, Claude: the reply's length no longer includes Claude's thinking and tool steps, a hidden heading and the time, which its page now keeps in the same block. A 34-character reply was logged as 260. This also corrects the reading rate, the share copied, the generation time, links, code and pictures (those of a tool step aren't the reply's), and copying (from a tool step isn't copying the reply). Rows from before can't be corrected.
- Browser, Claude: a label is read when a tool step follows it, and Try again is measured when the page draws a new block for the reply.

## 3.5.2

- Cursor now calls itself "Grok Build", and Sovereign only watched an app called "Cursor": typing, scrolling, clicks, copies and time there said "not measured". The app is now known by its ID, whatever its name.
- In Cursor, attachments, stopped replies and messages sent again are read from what Cursor tells its hooks and from its own record of the chat. Copied text is compared with that record. Pasted text (more words than keys) and cursor moves are estimated, as in Claude's ordinary chats.
- Code typed or copied in Cursor's editor isn't taken for the message or for a copy of the reply: a message starts at the click that led to its box.
- A first message in a Cursor chat that existed before Sovereign was installed counts as a follow-up.
- A message sent again in Claude Code has its paste and cursor values also when no message box was read that day.
- A reply that is still being written in another chat says "reply not finished yet", not "reply not measured".

## 3.5.1

- The first message of a new Claude Code session has its cursor and paste values, as estimates. It is typed before the session has started, so the message box couldn't be read ("message box couldn't be read").
- After a break of more than 30 minutes, the time spent on writing the next message no longer counts in the session before it (`session_length`, `total_time`).

## 3.5.0

- Messages in Claude's ordinary chats are saved word for word, as in Claude Code and the extension: Claude passes them on with the label. Length, capitals and marks are counted from those words. Before, text that the chat adds to a message was counted too (1276 characters for 51 keys); such counts are no longer shown.
- In those chats, attachments, stopped replies, sending the same message again, and pasted text (more words than keys) are measured.
- Claude Code and those chats now give the same values for the same conversation (`tests/parity.js`): the session no longer ends during a long chat reply, a message sent again isn't taken for a pasted one, and the cursor, kept pastes and copied code are estimated.
- A message that the Claude app sends itself after an approval has its attachment, stop and regenerate values.

## 3.4.9

- Claude's ordinary chats are in the report ("Claude chat"). They run in the cloud, where the hook's measurements stayed; now the hook puts them, as numbers only, in the reminder, and they come back with the label. A chat message soon after a Claude Code message was also taken for that one and got no row. The words of a chat message never reach this computer.
- A reply's numbers come with the next message of the chat. The labels a chat already has aren't asked for again.
- "give pdf" saves two PDFs: the metrics and the labels (`sovereign-labels-desktop.pdf`).

## 3.4.8

- A stopped reply is recorded as stopped also when the message was then edited, which goes on in a copy of the chat.
- `scrolled_to_end`: a scroll without a distance no longer drops an end that was already reached. Distances that came just before their scroll were lost.
- The PDF says "reply was stopped" and "message box couldn't be read" (an edited message) where that is the reason.

## 3.4.7

- The watcher starts with the app; it used to start 15 seconds later, so a message sent right after opening was missed.
- `edit_time` comes from the message box if nobody was watching yet.
- The PDF says "reply not finished yet" and "app was closed or just opened" where that is the reason, not "not measured".

## 3.4.6

- After an update without quitting the app, the old server's late "off" made every later message "not measured".
- Older servers still running (1.7.0 in Cursor, 1.8.1) took the message box's numbers and threw them away; the files have a new name.
- `tests/whole.js` runs next to older servers.

## 3.4.5
**Fixed, desktop** (the extension measures as before)
- Claude Code's message box (typing, pastes, cursor moves) wasn't measured when `state.json` had lost its settings, which an older Sovereign on the same computer can cause. The pilot version now goes by its own `pilot.json`, like the other parts.
- An export made within a minute after a message said "not measured" for much of it: the time in the app was only saved once a minute. What is going on now is in `metrics/now.json`, renewed every second, and exports read it.
- Two messages within five seconds: one could get the other's typing and pastes.
- `paste_length`, `pasted_length`: 0, not empty, for a typed message without a paste.
- `session_length`: left out visits to other apps.
- `tests/whole.js`: the built plugin with its real processes in four apps, every printed metric checked, and an export right after the last reply.
- A message sent without a key (an answer that was clicked) says "nothing typed" instead of "not measured".

## 3.4.4
**Changed, browser and desktop**: `copy_per_ten` and `copy_per_sixty` count copies only. Pastes used to count too, on the message before the one they were pasted into. Don't compare these two with values from earlier versions.
**Fixed**
- `session_length` could be shorter than `total_time`: reading without touching anything wasn't part of it.
- `type_speed_actual`, `type_speed_general`: empty instead of 0 when only Backspace was pressed.
- `total_time`, browser: up to a second was missing at the end of a visit, so a very short one could be 0.

## 3.4.3
**Fixed, browser**
- `session_length`, `session_id`, `break_timer_due`: opening an old tab again after more than 30 minutes made the old session last until then (9.5 hours in one export). Now it's a new visit.
- A save that the browser's worker never answers is tried again after 5 seconds, and one that hangs no longer holds up the next.

## 3.4.2
**Fixed, browser**: records could be lost. The browser stops an extension's worker now and then. When that, or any error in it, met a message being saved, the page took the missing answer for "recording is off": the rest of that message's metrics and all of the next one's were lost, and sometimes the message itself. Now the page goes on recording and sends it again, up to four times within about 14 seconds; what was already saved isn't stored twice. A storage connection closed by the browser is opened again, and an unreadable `pilot.json` no longer counts as "not a pilot". `tests/lost.js` makes these things happen on purpose.
**Changed, tests only**: times come from the page's own clock, the test browser tries another tab when one never loads, and a slow page must be slow at more than one change.

## 3.4.1
Random conversations (`tests/random.js`, `tests/random-desktop.js`; `SEED=<n>`), scored without any of Sovereign's own code, found what the written-out cases of 3.4.0 missed.
**Fixed, browser**
- `idle_before_prompt` was 0 when the tab was left in the middle of writing.
- `type_speed_actual`: a short visit to another tab between two letters counted as typing.
- `implied_reading_rate`: reading starts at the reply's first text, not when its empty place appears on the page.
- `ai_text_length`, `copy_rate`: the language's name above a code block isn't the reply's text (the desktop apps already left it out).
- `latency_to_first_action`: pressing Stop or Esc to end a reply isn't the first action after it; dictating is one.
- `tab_time_spent`: only the visit that followed the click on the link.
- `total_time` could be up to a second off for each visit to another tab.
- `copy_length`: a line break at the end of a copied part of a code block.
**Fixed, everywhere**
- `pasted_retention` of exactly a tenth.
**Changed**: a reply is only measured again when the page changed, so very long ones cost less.

## 3.4.0
Every detailed metric was doubted one at a time: `tests/doubts.js` (ChatGPT, Claude, Gemini) and `tests/doubts-desktop.js` (Claude, Codex, Gemini CLI, Cursor, Antigravity) act out the ways each could be wrong, with the right answer known beforehand. What that found is fixed here. Values recorded before this version can differ, so don't mix them in one analysis.
**Fixed, everywhere**
- `user_text_length`, `ai_text_length`, paste and copy lengths: an emoji or accented letter counts as one character. Line breaks in the site's editor no longer count twice.
- `caps_count_row` with accents. `q_mark_count` and `excl_mark_count` leave out links and `!=`, and count ❓ ❗ ‼ ⁉.
- `type_speed_actual`: the first key after a pause no longer counts; it has no time of its own, so short messages seemed fast.
- `typing_cursor`: only when something was changed after going back. Clicking in the box or looking around isn't editing.
- `edit_time` leaves out time with an empty box; in the browser also time in another tab.
- Pastes that were taken out again don't count. Windows line ends aren't extra characters.
- `copy_rate`: the same words copied twice count once.
**Fixed in the browser**
- `user_message_count`: Enter while the AI is still writing, or in a menu, was counted as a message.
- `idle_before_prompt`: clicking in the box restarted the clock, and the first message could be empty. It now counts from the end of the reply or from coming (back) to the page, as on the desktop.
- `ai_text_length`: formulas counted twice, names of icons, hidden parts and line breaks nobody sees.
- `copy_length`, `copy_rate`: a selection that began outside the reply was missed. `is_code_block_copy`: a code word in a sentence isn't a code block.
- `generation_stopped`: also with Esc, and before the first word. `scrolled_to_end`: not while the user is away. `link_opened`: only links of this reply.
- `implied_reading_rate`: without time in another tab. `latency_to_first_action`: pressing only Cmd or Shift isn't an action.
- `has_attachment`: a file that was removed again doesn't count. `pasted_retention`: a long paste the site turns into a file is unchanged, not gone. `followup_flag`: the first message of another chat sent right after the last one.
**Fixed in the plugins**
- `ai_text_length`, `generation_time`: when Sovereign asked once more for a missing label, that short extra turn replaced the real reply.
- `ai_text_length` left Markdown marks in, so it couldn't be compared with the browser. In Cursor, a reply in parts kept only the last part.
- `followup_flag`: also after a long break or a stopped reply. `output_modality`: pictures. `link_present`: not for addresses in code. `copy_per_ten`, `copy_per_sixty`: pastes in Claude's message box count, as in the browser.

## 3.3.8
**Fixed** (found on the real ChatGPT)
- A message sent with the Send button after ChatGPT had rewritten a text was saved with ChatGPT's text instead of the user's, with wrong `user_text_length`, `pasted_retention` and other values: the reply holds an editable box, which was taken for the message box. Boxes and Send buttons in replies, and documents open beside the chat, no longer count.
- `ai_text_length` counted the hidden "ChatGPT said:" heading (20 characters on every reply of ChatGPT's new page) and the title of an editable text.
- Copying an editable text with its own button counted as copying the whole reply.
**Changed**
- A paste that was deleted completely or replaced before sending no longer counts in `paste_length`, `pasted_length` and `pasted_retention`.

## 3.3.7
**Changed**
- The PDFs (extension and plugins) say why a metric is empty instead of showing "–": for example "nothing pasted", "no link opened" or "needs next message". "reply not measured" and "not measured" are the real failures. The attached table keeps these cells empty, so that averages stay right.

## 3.3.6
**Added**
- "give labels" in the desktop plugins (`sovereign_labels`, `/sovereign:give-labels`, `sovereign labels`): the same table as the browser extension's "Save my labels", for the desktop apps.

## 3.3.5
**Added**
- "Save my labels" on the pilot's page (browser extension): a table with only each prompt and its label's number, empty when the AI gave none.

## 3.3.4
**Changed**
- `nudge_type`, `nudge_response` and `last_ntf_time` are left out of the pilot's PDF and its attached table (extension, plugins and study server): nudges are off, so they were always empty.
- The opening film goes away after it has played, and only the page is left. A click, a key or scrolling ends it early.

## 3.3.3
**Fixed** (found on the real ChatGPT)
- The first message of a new chat had no reply metrics and no label: ChatGPT gives a new chat a temporary address (`local-chatgpt:…`) and then changes it, which was taken for another chat. An address change now only counts as another chat when the message is gone from the page too.

## 3.3.2
**Fixed** (found by checking every value against cases with known answers, `tests/known.js`)
- `generation_time`, `response_to_next_prompt` and `latency_to_first_action` were wrong when a site changed a reply soon after finishing it. 3.3.1 only caught changes after 10 seconds.
- `jump_size` was too large when the site had scrolled to the new message by itself.
- A space or arrow key typed into the message box no longer makes the site's own scrolling count as the user's.

## 3.3.1
**Fixed**
- Browser extension: ChatGPT rebuilt its signed-in page, so its replies weren't recognised and every metric about them stayed empty (length, copying, scrolling, links, reading and writing time). They are measured again.
- If a site changes its page again, a reply is now also found by its place after the message.
- `generation_time` could be far too long when a site redrew a finished reply later.
- An older reply is no longer taken for the newest one when ChatGPT draws only part of a long chat.

## 3.3.0
**Added**
- Pilot plugins: say "give pdf" (in Claude Code also `/sovereign:give-pdf`, or `sovereign pdf` in a terminal) to get the same PDF as the extension's, for all desktop AI apps on the computer.

## 3.2.4
**Changed**
- Pilot: the exported PDF no longer explains the metrics or mentions the categories and attached files. The files are still attached.

## 3.2.3
**Changed**
- Pilot: the opening animation runs at 60 pictures a second instead of 30, a little slower, and eases to a stop. The letters come in with the film, and the page moves on to the greeting more gently.
**Fixed**
- Pilot: the buttons in the three AI cards are on one line.

## 3.2.2
**Changed**
- Pilot: an AI's card says nothing about its state until there is a message or a problem.

## 3.2.1
**Changed**
- Pilot: the opening animation covers the whole window, cropped above the generator's mark. There is no Start button: the page moves on to the greeting after the animation.

## 3.2.0
**Added**
- Pilot: the page opens with the website's animation, with SOVEREIGN in the centre and a Start button.

## 3.1.0
**Changed**
- Ten categories instead of 38 (owner's decision), and a new instruction for the AIs' settings with the numbers 41 to 50.
- Earlier messages move into the ten when they are read, and the instruction from before still works: each of the 38 belongs to one of the ten.

## 3.0.8
**Changed**
- Pilot: the paragraph about what is recorded is gone from the page (owner's decision; it is in the document participants signed).

## 3.0.7
**Changed**
- Pilot: the page greets participants, reminds them of the ethical checklist and says whom to contact (`contact` in `servers/pilot.json` and `extension/pilot.json`).

## 3.0.6
Every printed metric was tested with real actions on stand-ins of the three sites (`tests/smoke.js`).
**Fixed**
- Typing time was up to 3 s too long for every message, and the click on Send counted for the next message.
- Copying code wasn't recognised as code on Claude and Gemini, and a reply with only code was called mixed.
- Copied and reply lengths included headings, button texts and icon names.
- Copying your own message on Claude counted as copying an answer.
- Gemini: Redo and attached files weren't noticed.

## 3.0.5
**Fixed**
- Claude's setup steps name the right tab, *Your Claude*.

## 3.0.4
**Changed**
- Pilot: the PDF prints 59 detailed metrics under each message, not only in the attached CSV. The five emotion metrics are left out for now: the extension has no word list for them.

**Fixed**
- Setup steps for Claude name both of its settings layouts.
- Typing time in the PDF is rounded, and "1 messages" is gone.

## 3.0.3
**Fixed**
- Pilot: the instruction is back on the page with a copy button, and every AI always has its steps and *Copy and open settings*, also once it works.
- After that button, the AI's own site shows a card with the steps and a copy button until you press Done, so a moved menu or a sign-in on the way doesn't leave you lost.

## 3.0.2
**Changed**
- Pilot: one export button, which saves a PDF with every message, its time and counts. Categories aren't printed. The complete data (JSON and metrics CSV, with categories) is attached inside the PDF for the research team.
- Pilot: the extension's page no longer shows label counts or the instruction's text, and the website's report gets no data.

**Fixed**
- The label at the end of a reply could be seen in older replies for a moment when a chat was reopened, when text came after it, and while Sovereign was paused. It is now hidden everywhere on the page, at once.

## 3.0.1
**Changed**
- The pilot version only records. The browser extension has one page: the instruction to paste, how much has been recorded, and your data. No welcome page, survey, goals, score, suggestions, settings, label check or connection to desktop apps. On the desktop, the setup, nudge and score parts are gone too, and recording can't be switched off piece by piece. Pausing, leaving the study and deleting stay. The public build keeps everything.
- The browser extension covers ChatGPT, Claude and Gemini. Copilot, Le Chat and DeepSeek are gone.
- Setting up the labels is one button per AI: it copies the instruction and opens that AI's settings. The page says when it works, and notices when the instruction was pasted into a chat, where it only works for that chat.
- The instruction no longer lets feelings and relationships count as "too private". Tested on made-up messages (`tests/labels/`); a little better, not proven. Save it in each AI's settings once, in place of the old one.

## 3.0.0
**Added**
- The pilot study: participants join with one personal code on every computer and browser, and their records, detailed metrics and exact prompts come together on the study's server. It keeps working offline and never counts anything twice.
- `sovereign-study-server`: a package that puts the server on Google Cloud's free server (`google.sh`) or any Debian computer (`install.sh`), with https and updates.
- `central/`: that server, with sign-up, a page per person over all platforms, CSV exports, an access log, encrypted prompts and daily backups.
- Plugins for Cursor and Antigravity with hooks, so every message is recorded there too. They replace the entries older versions wrote into those apps' settings.
- Codex: hooks as well. Allow them once in Settings > Hooks.

**Changed**
- The browser extension looks like the website: its pages, the toolbar window, the nudge card and the icon.
- In this pilot version, exact prompts and the detailed metrics are on from the first start, and prompts are kept for 31 days, also in the browser. The build for Claude's public directory keeps both off.
- Joining the study switches nudges off (`nudges` in `pilot.json`).
- Codex, Cursor and Antigravity are asked once more for a missing label, like Claude Code.

**Fixed**
- Browser: text typed into a site's own settings, feedback or sign-in windows is no longer taken for a message.
- Claude Code: the AI sees Sovereign's label tool at once, instead of having to search for it first.
- Browser: a message sent before the page had started measuring got no label while the detailed metrics were on.

## 2.0.2
**Changed**
- Every message is logged, also greetings, thanks and short follow-ups. A follow-up gets the category of the task it continues, is marked `follow_up`, and never gets a nudge.
- In Claude Code, a request Claude forgot to label is noticed when it finishes: Claude is asked once more. If there's still no label, the request is recorded without one, so none is lost.
- The browser instruction has a line about follow-ups. Paste it into each AI again.

## 2.0.1
**New**
- All 38 categories can be logged. 38, Suppressed, is for requests too private to categorise. Paste the new instruction into each AI again.
- Exports, reports and the usage summary show each category's number and full name, and list all 38, also those with no requests.

## 2.0.0
**Changed**
- New labels everywhere. The five old ones (looking things up, learning, AI does the work, AI makes the decision, emotional support) are gone. Each request now gets one of 38 kinds of work, based on O*NET's work activities, with one set of rules shared by the plugins and the browser.
- Browser extension: each AI labels its own chats (ChatGPT's, Claude's, Gemini's and so on). The built-in model is removed. **You need to paste the new instruction into each AI**, replacing any older one. Messages an AI gives no number stay unlabelled.
- Browser nudges come after the reply, because the label does. In the plugins, a request with your own attempt no longer gets a nudge to try first.
- The score's main part is the share of labelled requests in what you want to keep doing yourself. Other requests no longer count a quarter. Scores from before 2.0 can't be compared.
- Your goals and survey answers are carried over. Requests from before 2.0 count as unlabelled, because the old labels don't say what kind of work was asked for.
- The report for the website has a new format (`sovereign-report/2`), so the report page there needs an update. `sovereign open` works.

**Removed**
- The late-night emotional support setting and its message. The helpline link in the weekly review stays.

## 1.9.0
**New**
- Browser extension: every supported AI can now label its own requests, not only ChatGPT. One switch in the weekly review, off by default; paste one instruction into each AI you use. The review shows, per AI, how many messages it labelled and how often the built-in model agreed.

**Fixed**
- An old reply that a site draws again is no longer taken for a new one.

## 1.8.1
**Fixed**
- The summary and reports no longer show 0 for clicks, app switches or pastes that weren't measured; they're left empty. The summary also says how many requests each number is based on.
- Time typing and pastes from the detailed metrics now reach the summary for the plugins. Before, only the browser's did. In the plugins, pastes counts messages with a paste.

## 1.8.0
**New**
- Save your exact prompts, if you want to: `save_prompts`, off by default. They stay on this computer, unencrypted, and each is deleted after 20 days. Export or erase them with `sovereign prompts`.

## 1.7.0
**New**
- Detailed metrics in the plugins: how far you scrolled (`jump_size`) and a guess at whether you reached the end of the reply (`scrolled_to_end`), on macOS without extra permission.
- In Claude Code, cursor moves, typing and pastes are measured in the message box itself, including how much of a paste you kept. Only numbers are saved. This replaces 1.6.0's key detection, which didn't work.
- Emotion metrics work without setup, using a small starter list of English words (`english-starter`). It isn't validated: add a published list for research.

**Fixed**
- Claude Code's own background notices are no longer counted as your messages.

## 1.6.0
**New**
- Detailed metrics in the plugins: cursor moves while writing and, with the new `read_copied_text` setting (off by default), length of copied text, share of the reply copied, code copies and how much of a paste was kept. Text is compared in memory and never stored.

**Fixed**
- First action, reading rate and wait before writing are left empty when tracking started partway, instead of too long.
- Detailed metrics from macOS counts are rounded.

## 1.5.0
**New**
- Detailed metrics in the plugins (off by default): typing speed, writing time, waits, reading rate, scrolling, time in the app and links opened from macOS counts; attachments, stopped replies and resends from Claude Code's chat record; long pastes; the kind of nudge. Copied text is still never read.
- `sovereign metrics` marks estimated values in a new `estimated` column.

**Fixed**
- A newer version takes over tracking from an older one that is still running. Before, copies, clicks and app switches went uncounted until the older app was closed.
- Copies and app switches are left empty, not zero, when nothing was watching.

## 1.2.0
**New**
- One survey on the website for every app, and one download that sets up Claude (chat and Code), ChatGPT desktop, Codex, Gemini CLI, Antigravity and the browser extension: `sovereign setup`.
- Skill files are written for each person from the survey, and rewritten when the answers change.
- Behaviour before each request: clicks, leaving the app, time away, typing, pastes. Counts only; can be turned off.
- Reliance score over all apps, with the period before, and a report page on the website. `sovereign share` saves the report as a file.

**Changed**
- ChatGPT desktop and Codex are set up through `~/.codex/config.toml` and a user skill, not a local plugin. `install chatgpt` still works.
- The three setup questions inside the apps are replaced by the website survey.

## 1.1.0
One version for everything: the plugins (were 0.1–0.3) and the browser extension (was 1.0.0).

**New**
- `sovereign` command line: one report over all apps (text or a page), CSV and JSON export, installers, `doctor`.
- The browser extension can share its labels with the desktop apps (optional; off until you connect it).
- Plugins: three-question setup, task labels, nudge styles, copy counting, Claude desktop chat.
- The extension also counts the "copy" buttons on AI sites, which it missed before.

**Fixed**
- Extension: the research summary put messages on the wrong day east of UTC (e.g. India). Summaries are now `sovereign-pilot-summary/2`; day counts in older files are UTC days.
- Extension: copies were left out of "without a follow-up" if you sent nothing afterwards.
- Extension: messages sent from two tabs at once could show more nudges than your daily limit.
- Extension: an update now takes effect at once; before, the old background worker could keep running.
- Plugins: a damaged settings file resets to the last good settings, not to defaults. Bad values are ignored.
- Plugins: two apps changing settings at once no longer undo each other. Data files are private to your account.
- Plugins: dates such as "nudges start" use your local date.

**Changed**
- The extension's code is readable source again (rebuilt from the 1.0.0 build and tested against it), not minified.
