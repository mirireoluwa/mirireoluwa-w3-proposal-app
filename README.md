# Mirireoluwa — AI Proposal App (Koya Week 3)

A salesperson enters call notes, Claude drafts the proposal, a second person approves it, and only the approved version can reach the client.

**Built so far:** sign-in with roles, proposal list, intake form with checks. Drafting, approval, PDF, delivery and logging come next.

## Run it
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in. `.env.local` is never committed.
3. In Supabase, run `supabase/migrations/*.sql` in number order, then follow `supabase/assign-roles.sql`.
4. `npm run dev`

## Test it
| Command | Checks |
| --- | --- |
| `npm test` | The intake rules |
| `npm run stack`, then `npm run test:db` | Database access rules, against a local copy of Supabase (needs Docker, PostgreSQL 16 and Linux) |
| `npm run build`, then `npm run test:e2e` | The screens in a real browser, with `.env.local` pointing at the local copy |

## Where things are
| Path | Holds |
| --- | --- |
| `lib/intake.ts` | Intake fields and checks |
| `app/proposals/` | List, form and the save action |
| `supabase/migrations/` | Tables, access rules and database functions |
| `docs/` | Explanations of each stage and the testing log |
