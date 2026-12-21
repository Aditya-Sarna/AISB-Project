# Changelog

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
