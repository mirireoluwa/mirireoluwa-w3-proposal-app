# Stage 3 explained: approval by a colleague

## What happens
1. The salesperson clicks "Submit for review". Code checks the text against the notes one more time. If anything still needs fixing, it can't be submitted.
2. The text, notes and material are locked.
3. An approver reads it. They approve it, or ask for changes with a comment, with notes beside sections, or both.
4. If changes are asked for, the salesperson sees the notes beside each section, edits, and submits again. The approver sees which sections changed.
5. Once approved, the proposal stays locked. Reopening it cancels the approval.

## How does an approval stay tied to the exact text?
When a proposal is submitted, the database makes a fingerprint (a SHA-256 hash) of the version, every section, the client's name and email, the company, the salesperson and the call date. Changing one character gives a different fingerprint.

The approver's click carries the fingerprint of what was on their screen. If it doesn't match what is saved now, the database refuses it. So nobody can approve text they haven't seen, or have an approved proposal quietly changed or redirected to another address.

## Who can do what

| | Salesperson | Approver | Admin |
| --- | --- | --- | --- |
| Submit or take back | Their own | No | Their own |
| Approve or ask for changes | No | Any submitted one | Any except their own |
| Reopen after approval | Their own | No, but can ask for changes | Their own |

The database enforces these rules, so going around the page doesn't go around them.

## Edge cases covered

| Case | What happens |
| --- | --- |
| Approve is clicked twice, or the request is retried | It counts once |
| The salesperson takes it back while the approver is reading | The approver is told it changed, and must read it again |
| The approver decides just before the salesperson clicks "Take it back" | The decision stands, and the salesperson is told |
| Changes are requested with no comment or note | Refused, because the salesperson wouldn't know what to do |
| Claude is still writing | It can't be submitted yet |
| The approver has written notes | "Approve" is hidden, so the notes aren't lost |
| The approver changes their mind | They can ask for changes until it is sent |

Every step is saved with the person, the time and the version. The app only adds to that history.

## Decisions you may be asked about

**Why does a person approve at all, if code checks the text?**
Code can tell that a figure exists in the notes. It can't tell whether the sentence is true, the price is sensible or the tone is right.

**Why can't people approve their own proposals?**
A second reader catches what the writer has stopped seeing. The trade-off is that a one-person team would need a second account.

**Why cancel the approval for even a small edit?**
Deciding which edits are "small" is itself a judgement that could be wrong. Asking for a second approval is cheap. Sending the wrong price isn't.

## Known limits
- Approvers aren't emailed yet when something is waiting. They see it on their dashboard.
- Someone with direct access to the database could still change anything. The rules cover everyone who signs in to the app.
