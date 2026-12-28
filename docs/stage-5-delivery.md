# Stage 5 explained: the email and the notifications

## What happens
1. On an approved proposal, the salesperson clicks "Send to client" and reads the exact email first.
2. The database claims the send. Only then does the app hand the email to Gmail, once.
3. The proposal becomes "Sent", "Not sent" with a reason, or "Send not confirmed".

## Why claim the send before sending?
If the app sent first and wrote it down afterwards, a double click or a second tab could send twice. By claiming first, the second try finds it taken. The email is also written from the database's copy, not from what the browser says.

## Why is there a "not confirmed" state?
Sometimes the connection drops after Gmail got the email but before it answered. Nobody can tell from here whether it left. Guessing "failed" would send it twice, and guessing "sent" could leave a client waiting. So the app asks a person to look in the Sent folder, and never sends again by itself.

## Notifications
The bell shows each person what concerns them, and never their own actions.

| Who | Hears about |
| --- | --- |
| Approver | A proposal waiting for review, and one they approved that was sent |
| Salesperson | Approved, changes requested, and an email that needs checking |

The database writes the notification in the same step as the change it is about. If a colleague deals with a review first, the notice disappears for the others. The app looks for news every minute while the tab is in view. Live updates would be faster, but they need a connection that stays open for every person, and a minute is soon enough here.

News that arrives while someone is working pops up for eight seconds, and stays as long as the pointer or keyboard is on it. The first look after opening the app never pops up, because that news isn't new.

## Activity log
Every step on a proposal is listed on the Activity page, with a filter for problems only. Each problem has a reference number. The technical detail behind it stays in the database, where an admin can look it up by that number, so it never shows on screen.

## Edge cases covered

| Case | What happens |
| --- | --- |
| Double click, or two tabs sending at once | One email |
| Wrong address | "The mail server refused this address", and nothing left |
| Mail server busy, or can't be reached | "Try again in a few minutes" |
| The app stops halfway | "Not confirmed" after two minutes, as soon as anyone has the app open |
| The client wants a change after it was sent | A new version needs a new approval, and the old link closes |
| Someone signs in with the demo account and tries to email strangers | Refused: only addresses on a list can be emailed |
| The account is misused, or the app has a fault | At most 50 emails a day |
| A company name that tries to add another recipient | Turned into plain text on one line |
| A notification can't be made | The review still counts, and the problem is logged |

## Known limits
- "Sent" means that Gmail accepted the email. If it bounces later, the notice goes to the mail account, not to the app.
- Replies go to the shared mail account, not to the salesperson.
