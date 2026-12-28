---
name: give-pdf
description: Saves the user's Sovereign pilot data as two PDFs in their Downloads folder: the metrics and the labels. Use when the user says "give pdf", "give me my PDF", or asks to export or download their Sovereign data or metrics.
---

# Give PDF

Call the Sovereign tool `sovereign_pdf` once, with no arguments. It takes a few seconds and covers every desktop AI app on this computer.

It makes two PDFs. Tell the user in one line where both were saved (`saved_to`: the metrics; `labels_saved_to`: the labels) and how many messages they hold. If there is `labels_problem` instead of the second, say that the labels PDF couldn't be saved. Pass on `note` if there is one. Don't open, read or summarise the PDFs, and don't say what the numbers stand for.

For messages sent on the ChatGPT, Claude or Gemini websites, the browser extension has its own button: "Save my data as a PDF".

If the tool isn't available, say that Sovereign's plugin isn't running in this app, and don't make a PDF yourself.
