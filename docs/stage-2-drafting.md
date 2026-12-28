# Stage 2 explained: drafting, fact check and rewriting

## What happens when a salesperson clicks "Write the draft"
1. The server asks the database to claim the proposal. The database says no if Claude is already writing it, if a daily limit is reached, or if the person doesn't own it.
2. The server sends Claude the notes and any supporting material, once. Claude must answer with one text per section.
3. Code cleans the answer. If the notes have no price or timeline, code puts `[To confirm: price]` there, whatever Claude wrote.
4. The database saves the text as a new version, with what the call cost.
5. Every time the page opens, code compares the text with the notes and lists what doesn't match.

## Why check Claude's text with code?
A prompt can ask Claude not to invent figures, but it can't prove that it didn't. The code finds every amount, percentage, date, length of time, number and address in the proposal and looks for it in the notes and material. It treats "₦4.5m" and "₦4,500,000" as the same.

| Check | Example it catches |
| --- | --- |
| Figure isn't in the notes or material | "This cuts delays by 40%" |
| Price comes from somewhere other than the pricing notes | An old quote inside an uploaded file |
| Notes have a figure the proposal left out | The price is missing from Pricing |
| Quote isn't really in the file | Claude cites words that aren't there |
| Gap still open | `[To confirm: price]` |
| Promise the notes don't make (a warning only) | "We guarantee" |

A new fact is fixed by adding it to the notes, so there is always a record of where it came from.

**What it can't do:** it checks that a figure exists in the notes, not that the sentence around it is true. "120 deliveries a week" would pass if the notes say "120 a day". That is why a person still approves every proposal.

## Decisions you may be asked about

**How does rewriting one section keep the rest safe?**
The database copies the newest version and swaps in one section only. Even if Claude sent back other sections, they would be ignored. If someone edited that same section while Claude was writing, their edit wins.

**Can anything be lost?**
No. Versions are only added. "Bring back" makes a copy of an old version as the newest one.

**What if someone clicks twice, or two tabs ask at once?**
The database allows one running request per proposal, so only one is paid for.

**What if the page is closed or reloaded while Claude writes?**
The server carries on, and the page picks up the result. If the server itself stops, the claim is released after 5 minutes.

**What about hidden instructions in an uploaded file?**
There are four layers. Material is sent as data, separate from the instructions. The app points out text that reads like orders to an AI. The figure and address checks catch a changed price or an added link. Then a person approves it.

**What limits the cost?**
30 requests a day per person and 80 for the team, set in the database. Each call's tokens and cost are stored. Checking and hand edits are free.

**Which model?**
Sonnet 5.6 for now. On the same notes and prompt, one draft each, Sonnet cost $0.0137, took 6 seconds and left one real gap (the price). Haiku 5.5 cost $0.0011, took 10 seconds and left three gaps, two of them unnecessary. Neither invented anything. Haiku saves about one cent per proposal, but the salesperson has more to fix. One draft each is a small sample, so more cases will be compared before this is final.

## Known limits
- Word files aren't read yet. The app asks for a PDF or pasted text.
- Scanned PDFs have no text to read, and the app says so.
- Numbers written as words ("forty percent") aren't checked, except lengths of time up to twelve.
