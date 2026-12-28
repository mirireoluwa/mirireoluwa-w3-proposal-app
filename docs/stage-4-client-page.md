# Stage 4 explained: the client's page and the PDF

## What happens
1. Once a proposal is approved, its salesperson clicks "Make client link". The server makes the PDF once, to prove that it works, and then the database makes the link.
2. The client opens the link without signing in. They see the approved text and one button: Download PDF.
3. The link works for 30 days. It stops early if the salesperson closes it, or if the approval is cancelled.

## Why is a link without a sign-in safe enough?
Clients won't make an account to read a proposal. The link holds 244 random bits, so nobody can guess it. Anyone who is given it can open it, like a shared document, so there are limits:

- It shows the proposal only: no notes, email addresses, comments or history.
- It runs out, and it can be closed if it went to the wrong person.
- Search engines are told not to list it, and the page doesn't pass its address on to other sites.
- A wrong, closed or old link always gets the same answer, so nobody can learn which ones were real.

## Could a client ever see text that wasn't approved?
The database compares the approved fingerprint with the saved text every time the link is opened, not only when it was made. If anything the client would see has changed, the link shows nothing.

## Why is the PDF made each time instead of being stored?
A stored file can fall behind the text. This one is made from the same approved text as the page, so there is nothing to keep in step. The trade-off is a short wait at each download.

## Edge cases covered

| Case | What happens |
| --- | --- |
| "Make client link" is clicked twice | The same link comes back |
| The text has an emoji or a script the PDF fonts don't have | Caught when the salesperson submits, naming the character |
| Yoruba names and ₦ | Print correctly |
| A very long proposal | Headings stay with their text, and every page is numbered |
| The PDF can't be made | No link is made, and the salesperson is told |

## Known limits
- Names in scripts such as Arabic or Chinese can't be used yet, because the PDF fonts don't cover them.
- The app doesn't record whether the client opened the link. Email scanners open links too, so a count would mislead.
