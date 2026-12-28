# Testing log

Environment for tests 1 to 7: this app against a local copy of Supabase (its own Auth and API software, PostgreSQL 16), 28 Dec 2026.

| # | Test | Expected | Actual | Result | Fix made |
| --- | --- | --- | --- | --- | --- |
| 1 | Intake rules, 33 cases: missing fields, bad emails, 30 February, future date, TBD prices, no currency, fields that disagree | Each problem lands in the right group with a clear message | 33 of 33 | Pass | None |
| 2 | The same new proposal saved five times at once | One proposal | One proposal | Pass | None |
| 3 | Two edits of the same version at once | One wins, the other is refused | One saved, one "stale" | Pass | None |
| 4 | Access: signed out, no role, approver, another salesperson, direct table writes (such as setting "approved") | All refused; drafts visible only to their owner and the admin | All refused | Pass | None |
| 5 | Start a proposal, then click New proposal | An empty form | The first client's text was still there, so typing would have overwritten the first proposal | Fail, then pass | Each new form now has its own address. The database also refuses a late "create" that would replace newer text |
| 6 | Save problems in the browser: offline, signed out mid-form, second tab, Back button | Text stays on screen, the reason is shown, and it can be saved again | As expected | Pass | None |
| 7 | Script code typed as a company name | Shown as plain text | Shown as plain text | Pass | None |
