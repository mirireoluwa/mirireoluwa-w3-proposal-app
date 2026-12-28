# Stage 1 explained: sign-in, database and intake

## What happens when a salesperson types
1. The form waits one second after the last keystroke, then sends the text to our server.
2. The server asks Supabase who is signed in, then calls one database function, `save_intake`.
3. That function checks the person's role, that they own the proposal, that it is still a draft, and that nobody else saved first. Only then does it write.
4. Next to the form, the same page checks the text and sorts problems into three groups. No Claude call is made, so this costs nothing.

| Group | Meaning | Example |
| --- | --- | --- |
| To add before drafting | Drafting can't start | No client email, a call date in the future |
| Will say "To confirm" | Drafting can start, and the proposal shows the gap | No price, or a price with no currency |
| Worth checking | Allowed, but a person should look | Scope says 3 months, timeline says 6 weeks |

## Decisions you may be asked about

**Why can't the app write to the tables directly?**
Every write goes through a database function that checks the rules. If a screen has a bug, or someone calls Supabase by hand, the rules still hold. The cost is that the rules are written in SQL, which takes longer than a plain update.

**How do two tabs not overwrite each other?**
Each proposal has a version number. A save says which number it started from. If the number has moved on, the save is refused and the person is told. The alternative, "last save wins", loses work silently.

**How is a double click or retry safe?**
Each new form gets its own random ID in its address. Saving the same new form five times at once still makes one proposal.

**Why are the checks plain code and not Claude?**
Missing fields and dates have right answers. Code is free, instant and gives the same answer every time. Claude is kept for the writing.

**What can the browser see?**
No keys. It talks only to our server, and the sign-in cookie can't be read by scripts on the page.

## Known limits
- The money and duration checks understand common formats, not every way of writing them. They warn, and a person decides.
- After being signed out mid-form, the text is kept only while the tab stays open.
