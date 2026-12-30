# Mirireoluwa — AI Proposal App (Koya Week 3)

A salesperson enters call notes, Claude drafts the proposal, a second person approves it, and only the approved version can reach the client.

**Built so far:** sign-in with roles, intake form with checks, supporting material, drafting with Claude, fact check, section edits and rewrites, version history, approval by a colleague, a private client page, a PDF, the email to the client, notifications, an activity log, and an email to an admin when something breaks.

## Try it
Open **https://mirireoluwa-w3-proposal-app.netlify.app** with the demo sign-ins, which are shared privately with the graders. All clients in it are made up.

1. As the salesperson, press **New proposal**, fill in the notes and press **Write the draft**.
2. Fix what the panel lists, then submit it for review.
3. As the approver, open it from the bell or the list and approve it. Nobody can approve their own.
4. As the salesperson again, open the client's private link or download the PDF. Emails go only to addresses on an allowed list.

## Run it
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in. `.env.local` is never committed.
3. In Supabase, run `supabase/migrations/*.sql` in number order, then follow `supabase/assign-roles.sql`.
4. `npm run dev`

## Publish it
- **Vercel** publishes every push to `main`.
- **Netlify** publishes the `release` branch only, because each publish uses credits: `git push origin main:release`. `netlify.toml` holds its settings.
- Both need the settings named in `.env.example`. Afterwards `/api/health` says what is set up, without showing any value.

## Test it
| Command | Checks |
| --- | --- |
| `npm test` | The intake and fact-check rules |
| `npm run stack`, then `npm run test:db` | Database access rules, against a local copy of Supabase (needs Docker, PostgreSQL 16 and Linux) |
| `dev/restart-app.sh`, then `npm run test:e2e` | The screens in a real browser, with `.env.local` pointing at the local copy |

## Where things are
| Path | Holds |
| --- | --- |
| `lib/intake.ts` | Intake fields and checks |
| `lib/prompt.ts` | What Claude is told, and the form its answer must take |
| `lib/claims.ts`, `lib/evidence.ts`, `lib/proposal.ts` | The check of Claude's text against the notes, and of results against the evidence behind them |
| `lib/alerts.ts` | The email to an admin when something breaks |
| `app/proposals/` | List, form and the save action |
| `supabase/migrations/` | Tables, access rules and database functions |
| `docs/` | Explanations of each stage and the testing log |
