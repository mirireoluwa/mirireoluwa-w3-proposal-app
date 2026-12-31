# Stage 7 explained: fill the notes from a document

## What happens
1. The salesperson chooses a PDF, Word or text file at the top of the notes, or pastes the text.
2. Our server turns it into plain text. A file that is empty, damaged, scanned, locked, over 4 MB or over 30,000 characters stops here, before anything is paid for.
3. Claude looks for each of the 11 details and copies the words it found them in. It writes nothing of its own.
4. Plain code checks every detail against the document. What can't be backed up is left blank, and the form says why.
5. The form fills only the fields that are still blank. The words each one came from show under it, and Undo clears them again.

## Decisions you may be asked about

**What if Claude reads something wrong?**
Each detail must come with words that are really in the document. Names, emails and companies must be written there exactly. A price or a timeline must have its figures in the quoted words, so last year's fuel bill can't become our price. A date needs its day, month and year. A person still checks everything, because a detail can be copied correctly and still be the wrong one.

**What if the document tells the AI what to do?**
The document is sent as data, apart from the instructions, and Claude is told to ignore orders in it. The checks above still apply if it doesn't. The form also points out the sentence, so a person can ask where the file came from.

**Why does it never replace what I typed?**
The person was on the call and the document wasn't. Fields are checked when the answer arrives, not when the file is chosen, so typing during the wait is safe too.

**What if the document is about two clients?**
Nothing is filled in. Mixing two clients in one proposal is worse than typing the notes.

**Where does the document go?**
Its text goes to Claude, including any names and email addresses in it. The file isn't kept. When Claude writes a proposal, the client's email address is still never sent.

**What does it cost?**
One Claude request each time, recorded with its cost and counted in the same daily limits as writing.
