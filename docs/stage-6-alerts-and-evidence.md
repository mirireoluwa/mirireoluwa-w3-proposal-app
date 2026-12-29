# Stage 6: failure alerts and thin evidence

Both close gaps from earlier feedback: "retries, plus an alert so someone is told" (Week 1) and "claims must be as strong as their evidence" (Week 2).

## Failure alert
1. Something breaks, and the app writes it in Activity. Problems that only reached the server's own log, such as a missing setting, are now written there too.
2. After the person has their answer, the server asks the database which problems nobody has been told about.
3. The database claims them first, so two servers never email the same one. The same problem is emailed at most once an hour, with 20 alert emails a day at most.
4. The admin gets an email with the step, the message, a reference number and a link to Activity. It never names the client.
5. If the email doesn't leave, Activity says so, and it is tried again up to twice.

**Why after the answer:** an alert must never make a salesperson wait, or break the thing they were doing.

**What it can't do:** if the mail account itself is broken, the alert can't leave either, so it only shows in Activity. If the database is down, nothing can be claimed. An outside uptime check on `/api/health` would cover that.

**To switch it on:** run `007_alerts.sql`, then set `ALERT_EMAIL` in Vercel. Until then the app works as before.

## Thin evidence
The app looks for results such as "90% faster", "3x" or "halved", finds them in the notes and material, and reads how many projects, clients or depots they were measured on.

| What the source says | What happens |
| --- | --- |
| Fewer than 5 | Review is held back until the proposal says the number, or the result comes out |
| No number at all | Pointed out, but allowed |
| 5 or more, a goal, or a payment term | Nothing |

**Why code and not just the prompt:** the prompt asks for the same, but a prompt can be ignored. The check gives the same answer every time.

**What it can't do:** it reads wording, so an unusual sentence can slip past. The colleague who approves is still the last check.
