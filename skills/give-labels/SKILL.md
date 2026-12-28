---
name: give-labels
description: Saves the user's Sovereign pilot labels as a table (a number for each prompt) in their Downloads folder. Use when the user says "give labels", "give me my labels", or asks to export their Sovereign labels or classification numbers.
---

# Give labels

Call the Sovereign tool `sovereign_labels` once, with no arguments. It covers every desktop AI app on this computer.

Then tell the user in one line where the file was saved (`saved_to`), how many messages it holds, and how many of them have no label (`without_label`), if any. Don't open, read or summarise the file, and don't say what the numbers stand for.

For messages sent on the ChatGPT, Claude or Gemini websites, the browser extension has its own button: "Save my labels".

If the tool isn't available, say that this version of Sovereign's plugin doesn't have it, and don't make a table yourself.
