# Mirireoluwa — AI Proposal App (Koya Week 3)

A salesperson enters call notes, Claude drafts the proposal, a second person approves it, and only the approved version can reach the client.

**Built so far:** sign-in with roles, intake form with checks, filling the form from a document, supporting material, drafting with Claude, fact check, section edits and rewrites, version history, approval by a colleague, a private client page, a PDF, the email to the client, notifications, an activity log, and an email to an admin when something breaks.

## Try it
Open **https://mirireoluwa-w3-proposal-app.netlify.app** with the demo sign-ins, which are shared privately with the graders. All clients in it are made up.

1. As the salesperson, press **New proposal**, fill in the notes or upload a document that has them, then press **Write the draft**.
2. Fix what the panel lists, then submit it for review.
3. As the approver, open it from the bell or the list and approve it. Nobody can approve their own.
4. As the salesperson again, open the client's private link or download the PDF. Emails go only to addresses on an allowed list.

## Run it on your computer

**You need** [Node.js](https://nodejs.org) 22 or newer, a Claude API key, and a Supabase database. For the database, pick one:

- **The demo database.** Its address, its publishable key and the demo sign-ins are shared privately with the graders. Skip step 3.
- **Your own.** A free [Supabase](https://supabase.com) project, set up in step 3.

### 1. Install
```bash
git clone https://github.com/mirireoluwa/mirireoluwa-w3-proposal-app.git
cd mirireoluwa-w3-proposal-app
npm install
```

### 2. Fill in the settings
```bash
cp .env.example .env.local
```
Open `.env.local` and fill it in. Git ignores this file, so its values are never committed.

| Setting | Needed | What it is |
| --- | --- | --- |
| `SUPABASE_URL` | Yes | The project's address, like `https://abcd.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Yes | In Supabase under **Project Settings > API Keys**. Use the publishable key, not the secret one |
| `ANTHROPIC_API_KEY` | Yes | Your Claude API key. A draft costs a few cents at most |
| `CLAUDE_MODEL` | No | `claude-sonnet-5-6` if empty. `claude-haiku-5-5` also works |
| `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD` | No | Only for sending emails. Without them everything else works, and the client's link can be copied instead |
| `MAIL_ALLOWED` | No | The addresses the app may email, with commas between them |
| `ALERT_EMAIL` | No | Who gets an email when something breaks |

### 3. Set up your own database
Skip this if you use the demo database.

1. In Supabase, open **SQL Editor**, paste all of [`supabase/setup.sql`](supabase/setup.sql) and press **Run**.
2. Under **Authentication > Users**, press **Add user > Create new user** twice, with **Auto Confirm User** ticked: `sales@koya-w3-demo.com` and `approver@koya-w3-demo.com`. Choose any passwords.
3. In **SQL Editor**, run [`supabase/assign-roles.sql`](supabase/assign-roles.sql). It makes one a salesperson and the other an approver.
4. If you like, run [`supabase/demo-data.sql`](supabase/demo-data.sql) for 16 sample proposals.

### 4. Start it
```bash
npm run dev
```
Open **http://localhost:3000** and sign in as the salesperson. Use a private window for the approver, so both stay signed in.

To check the setup, open http://localhost:3000/api/health. It says which parts are ready, without showing any value.

### If something doesn't work
| What you see | What to do |
| --- | --- |
| "The setting … is missing on the server" | Fill it in in `.env.local`, then stop the app and start it again |
| "Your account has no role yet" | Run `supabase/assign-roles.sql` |
| An error page right after signing in | `supabase/setup.sql` hasn't run on this database |
| "The Claude API key was rejected" | Check `ANTHROPIC_API_KEY` |
| Anything else | The reason is in `logs/app.log` |

## Logs
The app writes what it does to **`logs/app.log`**, one line each, and shows the same lines in the terminal. The folder is made the first time the app starts.

```
2026-12-31 14:42:54 WAT  INFO   signin.ok  user=88368c83… role=salesperson
2026-12-31 14:43:01 WAT  INFO   claude.answered  proposal=abb48821… call=754a88ac… purpose=draft tokens_in=1500 tokens_out=900 cost_usd=0.0120 ms=316 facts=0 questions=1
2026-12-31 14:43:05 WAT  INFO   email.sent  proposal=abb48821… delivery=42878577…
2026-12-31 14:43:30 WAT  WARN   email.failed  proposal=148bb15a… delivery=f490c328… problem="EENVELOPE · 550 5.1.1 No such user"
```

- **INFO** is a step that worked, **WARN** is one the app refused or that failed in a way it expects, and **ERROR** is a fault.
- Every line about a proposal has its id. To follow one, run `grep <id> logs/app.log`.
- People and proposals appear by id only. Client names, emails, notes, private links and keys are left out.
- At 5 MB the file becomes `app.log.1` and a new one starts. `LOG_FILE` in `.env.local` changes the place.
- Samples: [a normal run](docs/sample-logs/normal-run.log) and [a run with failures](docs/sample-logs/failed-run.log).
- On Netlify and Vercel, which keep no files, the same lines go to the host's own log. The **Activity** page shows the history of each proposal in the app itself.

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
| `lib/from-document.ts`, `lib/extract.ts` | Reading a document into the form, and the checks on what was read |
| `lib/log.ts` | The log file |
| `lib/alerts.ts` | The email to an admin when something breaks |
| `app/proposals/` | List, form and the save action |
| `supabase/migrations/` | Tables, access rules and database functions. After changing one, run `npm run setup-sql` |
| `docs/` | Explanations of each stage and the testing log |
