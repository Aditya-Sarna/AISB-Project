# How the browser instruction was tested (23 Dec 2026)

`messages.jsonl` holds 377 made-up messages with a reference label (the category's number). Nobody's real messages are in it. An AI wrote them; the labels are what AIs agreed on using the full rules, **not people's judgement**: two of three (the writer, Opus 5.x and Sonnet 5.x) for the first 279, both Opus and Sonnet for the 98 in `new`.

Each instruction was given to smaller models in batches: they read it and wrote down a number per message. That isn't the same as adding a tag at the end of a chat reply, and ChatGPT and Gemini weren't tested.

| Messages | Model | Old (3.0.0) | Full rewrite (dropped) | Corrected (3.0.1) |
|---|---|---|---|---|
| rewriting, 93 | Haiku | 89% | 97% | |
| validation, 93 | Haiku | 83% | 88%, 86% | |
| unseen, 93 | Haiku | 86%, 87% | 84%, 86% | |
| unseen, 93 | Sonnet | 94% | 90% | |
| new, 98 | Haiku | 66%, 73% | | 81%, 74% |
| new, 98 | Sonnet | 91% | | 88% |

- The rewrites were made the GEPA way: read the mistakes, rewrite, score, keep the best. The best one did well on the messages it was rewritten for and no better on unseen ones, so it was dropped.
- What held up was one mistake: feelings and relationships marked 38, "too private" (6 of 651 answers with the old text, 0 of 744 with the rewrites). The 3.0.1 text corrects that and adds two examples.
- On the 98 new messages the corrected text got 238 of 294 right, the old one 226. That difference is small and mostly from Haiku; treat it as "a bit better", not proven.
- Opus and Sonnet agreed on only 98 of the 119 new messages. Many everyday messages fit two categories, so no wording will reach 100%.

## Second try, on real messages (23 Dec 2026)

400 random messages from WildChat-1M (public; not kept here), labelled by Opus and Sonnet with the full rules. They agreed on 345: 173 for rewriting, 172 held back. The rewrite (`tried/common-first.txt`) puts the common categories first. **Not shipped: no better on held-back messages.**

| Messages | Model | Current (3.0.1) | Rewrite |
|---|---|---|---|
| rewriting, 173 | Haiku | 87%, 82% | 92%, 92% (before one last small edit) |
| held back, 172 | Haiku | 84%, 85% | 84%, 84% |
| held back, 172 | Sonnet | 95% | 94% |
| unseen + new from above, 191 | Haiku | 76% | 81% (19 better, 11 worse; could be chance) |

The rewrite's most common mistake was marking real requests 8, "unclear", because that check came first. The held-back messages have now been used: a new try needs fresh ones.

## Ten categories (3.1.0, 23 Dec 2026)

The 38 became ten by the owner's decision. The old instruction's answers are turned into the ten here, so both can be compared. Reference: Opus and Sonnet agreeing under the 38 rules.

| Messages | Model | Old instruction | New instruction |
|---|---|---|---|
| fresh from WildChat, 109 | Haiku | 86%, 88% | 89%, 88% |
| fresh from WildChat, 109 | Sonnet | 90% | 91% |
| unseen + new from above, 191 | Haiku | 80% | 82% |

So: as good as before, not clearly better. A first, shorter version did better on the messages used for writing it (92% against 88%) and worse on the held-back 172 (Haiku 82% against 86%, Sonnet 81% against 97%): it sent "thanks" to people, had no place for greetings and called story scenes unclear. The shipped version fixes that; the 172 were used for it. Of 240 fresh messages, only the second 120 count: a safety filter stopped one labeller in the first half.

Next step for real accuracy: have two people label some of the pilot's own messages.
