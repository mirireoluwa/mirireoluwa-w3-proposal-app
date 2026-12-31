# Sample logs

Both files are `logs/app.log` as the app wrote it on 31 December 2026, unedited, from a fresh copy set up with the README's steps. Claude, the mail server and the database were local stand-ins, so every failure could be caused on purpose. That is why the token counts repeat and the answers take a third of a second. All people and companies are made up.

| File | What was done |
| --- | --- |
| `normal-run.log` | Two people signed in. The salesperson saved notes, had a draft written and submitted it. The approver approved it, the client's email went out, and the client opened the page and downloaded the PDF |
| `failed-run.log` | A wrong password, then an account with no role. Claude too busy, then Claude refusing the key. A client link that doesn't exist. An email address the mail server refused. Last, the database switched off |
