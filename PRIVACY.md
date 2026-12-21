# Privacy

Sovereign has no server, account, analytics or advertising. It makes no network requests. (The website's one-line install command downloads the installer; after that, nothing.)

**What is stored.** For each request: the time, the app or site, the kind of request (one of five labels), the kind of task (one of eight labels, plugins only), and whether you included your own attempt, tried first, or it was your first message. Also nudges and your answers to them, how often you copy from AI apps, and (macOS) minutes with an AI app in front.

**What you did before a request** is kept as six numbers: clicks, times you left the app or page, seconds away, seconds typing, pastes, and seconds since the last request. Never what you clicked, where you went or which keys you pressed. On macOS the numbers come from the system's click counter and the name of the app in front. Turn it off with the `track_activity` setting or in the extension's weekly review.

**Your survey answers** are stored as nine numbers and written as a few plain lines into each app's Sovereign skill file, so the assistant reads them.

**What is never stored.** Your messages, the AI's answers, or anything you copy. One exception, off by default: in the browser extension you can choose to keep your own message text for 7 days to check the labels. It stays in the browser and is never shared with the desktop apps. Exporting everything from the extension includes it.

**Where.** Plugins: `~/.sovereign/` on your computer, readable only by your account, kept for about 60 days (whole months are deleted once they are older than that). Browser extension: the browser's own storage, kept until you delete it or remove the extension.

**How requests are labelled.** In the plugins, the assistant you're already talking to picks the label. The prompt hook reads your message only to skip greetings and commands, and keeps nothing. In the browser, a small model inside the extension does it on your device.

**Connecting the browser and desktop apps** is optional. Chrome asks first. Labels then go straight from the browser to a Sovereign program on the same computer.

**The report on the website** is drawn in the page. The extension hands it the numbers when you click; the page doesn't send or keep them.

**Permissions.** The extension runs only on the AI sites it lists and on the Sovereign website's setup and report pages. `alarms` does hourly housekeeping. `nativeMessaging` is requested only if you connect the desktop apps.

**Your choices.** Pause, export or delete at any time. Browser: the weekly review. Plugins: ask Sovereign, or run `sovereign export` and `sovereign delete-data --yes`. The two are deleted separately.
