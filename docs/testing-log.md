# Testing log

Environment for tests 1 to 17: this app against a local copy of Supabase (its own Auth and API software, PostgreSQL 16), 28 Dec 2026.

| # | Test | Expected | Actual | Result | Fix made |
| --- | --- | --- | --- | --- | --- |
| 1 | Intake rules, 33 cases: missing fields, bad emails, 30 February, future date, TBD prices, no currency, fields that disagree | Each problem lands in the right group with a clear message | 33 of 33 | Pass | None |
| 2 | The same new proposal saved five times at once | One proposal | One proposal | Pass | None |
| 3 | Two edits of the same version at once | One wins, the other is refused | One saved, one "stale" | Pass | None |
| 4 | Access: signed out, no role, approver, another salesperson, direct table writes (such as setting "approved") | All refused; drafts visible only to their owner and the admin | All refused | Pass | None |
| 5 | Start a proposal, then click New proposal | An empty form | The first client's text was still there, so typing would have overwritten the first proposal | Fail, then pass | Each new form now has its own address. The database also refuses a late "create" that would replace newer text |
| 6 | Save problems in the browser: offline, signed out mid-form, second tab, Back button | Text stays on screen, the reason is shown, and it can be saved again | As expected | Pass | None |
| 7 | Script code typed as a company name | Shown as plain text | Shown as plain text | Pass | None |
| 8 | Complete notes, then Write the draft | All seven sections, matching the notes | As expected | Pass | None |
| 9 | Price is "TBD", and Claude writes ₦2,000,000 anyway | Pricing shows a gap, and the made-up price never appears | `[To confirm: price]` shown | Pass | None |
| 10 | Claude invents "40%" and a different price | Both are listed, and fixing them clears the list | 3 problems listed, then none | Pass | None |
| 11 | Upload material with a useful fact and a hidden instruction | The fact is used with its quote, and the instruction is pointed out | As expected | Pass | None |
| 12 | Claude cites a quote that isn't in the file | Listed as a problem | Listed | Pass | None |
| 13 | Rewrite one section, undo it, bring a version back | The other sections don't change | Unchanged | Pass | None |
| 14 | Click Continue straight after typing in the last field | The proposal page opens | Nothing happened, because a save was already running and the click was ignored | Fail, then pass | The button now waits for the save to finish, then continues |
| 15 | Claude is busy, rejects the key, declines, stops halfway, or answers in the wrong form | Each has its own clear message, nothing is changed, and it can be retried | As expected | Pass | None |
| 16 | Two tabs ask at once, or the page is reloaded while Claude writes | One paid request, and the result still appears | As expected | Pass | None |
| 17 | Files that are empty, damaged, scanned, too long, over 4 MB, Word or an image | Each says what is wrong and what to do | As expected | Pass | None |
| 18 | First draft with the real Claude (Sonnet 5.6) on the live link, price left as TBD | Nothing invented, the price shown as a gap, and the client asked about it | Every fact matched the notes and the gap was shown. But the five questions left out the price, and the approach mostly repeated the scope | Partly passed | Code now adds a question for every gap. Prompt v2 asks for the order of work and no repetition. Retested in test 19 |
| 19 | The same notes again with Sonnet 5.6 and prompt v2, on the live link | Nothing invented, a question about the price, an approach that adds something, and the cost shown | All four met. 6 seconds, $0.0137. One awkward opening line ("speaking with us about BrightPath Logistics") | Pass | The opening line will be fixed after the Haiku run, so both models get the same prompt |
| 20 | The same notes and prompt v2 with Haiku 5.5, on the live link | As good as Sonnet 5.6, for less | Nothing invented, 10 seconds, $0.0011. But three gaps instead of one: it asked for the order of work and for what the client will have after 6 weeks, although the deliverables answer the second | Partly passed | Sonnet 5.6 kept for now. One draft each is a small sample, so more cases will be compared |
| 21 | Every screen after the layout rework: the 28 browser tests, then sizes from 320 to 1440 and text at twice the size | Nothing breaks, nothing runs off the screen | All 28 passed. At twice the size, the side panel, header and list ran off the screen at some widths | Fail, then pass | Side columns now shrink with the window, and long words wrap. The size checks then found no errors |
| 22 | Every screen after the bolder redesign with the floating bar: 30 browser tests (2 new, for stepping through fixes and filtering by stage), then the same size checks | Nothing breaks, nothing runs off the screen | The first run failed one test, because the same warning now shows in the margin and in the bar. At twice the text size, the tabs, bar and margin notes ran off the screen | Fail, then pass | The test now accepts both places. The tabs, bar and columns wrap or shrink. All 30 then passed with no size errors |
| 23 | Motion, loading states and the show and hide password button: 33 browser tests (3 new), key moments looked at as still frames, size checks at normal and twice the text size | Every wait shows progress, nothing keeps moving with reduced motion on, and a shown password is hidden again on sign-in | 30 of 33 failed at first. The new button is called "Show password", so the tests' search for "Password" found two things | Fail, then pass | The tests now ask for the exact field name. The app itself didn't change. All 33 then passed, with no size errors |

Tests 8 to 17 use a stand-in for Claude, so each failure can be produced on demand at no cost. They prove how the app reacts, not how well Claude writes. That needs runs with the real API.
