/** The email a client gets. Written here once, so the preview on screen and the email itself can't differ. */
export type EmailFacts = { client_name: string; company_name: string; salesperson_name: string };

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The app's look in values that mail programs understand. They ignore the app's stylesheet, and most ignore web fonts,
// so each font has a common one behind it. The colours are the ones in app/tokens.css.
const BODY = "'Instrument Sans',Helvetica,Arial,sans-serif";
const HEADING = "'Space Grotesk',Helvetica,Arial,sans-serif";
const MONO = "'DM Mono',Menlo,Consolas,monospace";
const LABEL = `font:12px/18px ${MONO};letter-spacing:.06em;text-transform:uppercase`;
const WRAP = "overflow-wrap:anywhere;word-break:break-word";
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** `shown` is the address as people read it. The preview has no address to show yet. */
export function clientEmail(facts: EmailFacts, link: string, shown = link) {
  const [client, company, sender] = [facts.client_name, facts.company_name, facts.salesperson_name].map(oneLine);
  const before = [
    `Hi ${client},`,
    "Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.",
  ];
  const after = [
    "This document outlines the project scope, timeline, pricing details, and recommended approach. The link is private to you, so please share it with care.",
    "If you have any questions or would like to make adjustments, reply to this email. We are happy to iterate with you.",
    "Looking forward to hearing your thoughts.",
  ];
  const signed = ["Best regards,", sender, "Koya Talent"].filter(Boolean);
  const subject = `Proposal for ${company}`;
  const p = (inner: string) => `<p style="margin:0 0 16px">${inner}</p>`;
  return {
    subject,
    fromName: sender ? `${sender}, Koya Talent` : "Koya Talent",
    text: [...before, `You can view the proposal here: ${shown}`, ...after, signed.join("\n")].join("\n\n"),
    // Tables, because Outlook lays out nothing else reliably. No pictures, which many mail programs hide at first.
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(subject)}</title>
<style>@media (max-width:480px){.pad{padding-left:24px!important;padding-right:24px!important}.title{font-size:28px!important;line-height:34px!important}}</style></head>
<body style="margin:0;padding:0;background:#f4f4f2">
<table ${TABLE} width="100%" bgcolor="#f4f4f2" style="background:#f4f4f2"><tr><td align="center" style="padding:24px 12px">
<table ${TABLE} width="100%" style="max-width:600px;border-collapse:separate;border:1px solid #d9d9d6;border-radius:12px;overflow:hidden;background:#ffffff;text-align:left">
<tr><td class="pad" bgcolor="#000000" style="padding:20px 40px;background:#000000;border-radius:11px 11px 0 0">
<table ${TABLE}><tr>
<td width="36" height="36" align="center" bgcolor="#66ffa8" style="background:#66ffa8;border-radius:8px;font:bold 16px/36px ${HEADING};color:#0a0a0a">K</td>
<td style="padding-left:12px;font:16px/24px ${HEADING};color:#ffffff">Koya Talent</td>
</tr></table></td></tr>
<tr><td class="pad" style="padding:40px 40px 0">
<p style="margin:0 0 8px;${LABEL};color:#55555a;${WRAP}">${escape(["Proposal", sender && `from ${sender}`].filter(Boolean).join(" "))}</p>
<h1 class="title" style="margin:0 0 24px;font:300 36px/42px ${HEADING};letter-spacing:-.02em;color:#0a0a0a;${WRAP}">${escape(company)}</h1>
</td></tr>
<tr><td class="pad" style="padding:0 40px 24px;font:16px/24px ${BODY};color:#3f3f45;${WRAP}">
${before.map((t) => p(escape(t))).join("\n")}
<table ${TABLE} style="margin:24px 0"><tr><td bgcolor="#0a0a0a" style="background:#0a0a0a;border-radius:8px"><a href="${escape(link)}" style="display:inline-block;padding:14px 24px;font:500 16px/20px ${BODY};color:#ffffff;text-decoration:none">View the proposal</a></td></tr></table>
${after.map((t) => p(escape(t))).join("\n")}
<p style="margin:24px 0 0">${signed.map((t) => `<span style="color:#0a0a0a">${escape(t)}</span>`).join("<br>")}</p>
</td></tr>
<tr><td class="pad" style="padding:0 40px 32px"><table ${TABLE} width="100%"><tr><td style="padding-top:20px;border-top:1px solid #d9d9d6;font:13px/20px ${BODY};color:#55555a;word-break:break-all">Button not working? Open this address:<br><a href="${escape(link)}" style="color:#55555a;text-decoration:none">${escape(shown)}</a></td></tr></table></td></tr>
</table></td></tr></table>
</body></html>`,
  };
}

const STEPS: Record<string, string> = {
  drafting: "Writing with Claude", delivery: "Email to the client", notifications: "Notifications", review: "Review", material: "Supporting material",
  intake: "Notes", client_link: "Client link", editing: "Editing", reminder: "Waiting for review",
};
export type Problem = { id: number | null; step: string; message: string; at: string; proposal_id: string | null };

/** Tells an admin what broke. It names no client, because it leaves the app: the details stay behind the sign-in. */
export function alertEmail(problems: Problem[], app: string) {
  // The app tells a salesperson to find an admin. The reader of this email is that admin.
  problems = problems.map((p) => ({ ...p, message: oneLine(p.message.replace(/\s*(?:Ask|Tell) an admin\b[^.]*\./gi, "")) }));
  const [first] = problems;
  const count = `${problems.length} problems`;
  const title = problems.length === 1 ? oneLine(first.message) : `${count} in the proposal app`;
  const link = `${app}/proposals/activity?show=problems`;
  const note = first.id === null ? "This one is not in Activity, because Activity couldn't be written either. Check the database first."
    : "The same problem is only emailed once an hour. Activity lists every time it happened.";
  const each = problems.map((p) => ({
    label: `${STEPS[p.step] ?? p.step}${p.id === null ? "" : ` · No. ${p.id}`}`, message: oneLine(p.message),
    at: new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(p.at)) + " WAT",
  }));
  return {
    subject: `Proposal app: ${problems.length === 1 ? title.slice(0, 120) : count}`,
    fromName: "Koya proposals",
    text: [title, ...each.map((p) => `${p.label}\n${p.message}\n${p.at}`), `See what happened: ${link}`, note].join("\n\n"),
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f2">
<table ${TABLE} width="100%" bgcolor="#f4f4f2" style="background:#f4f4f2"><tr><td align="center" style="padding:24px 12px">
<table ${TABLE} width="100%" style="max-width:600px;border-collapse:separate;border:1px solid #d9d9d6;border-radius:12px;overflow:hidden;background:#ffffff;text-align:left">
<tr><td bgcolor="#000000" style="padding:20px 24px;background:#000000;border-radius:11px 11px 0 0;${LABEL};color:#ffffff">Koya proposals</td></tr>
<tr><td style="padding:32px 24px 8px"><h1 style="margin:0;font:300 28px/34px ${HEADING};letter-spacing:-.02em;color:#0a0a0a;${WRAP}">${escape(title)}</h1></td></tr>
${each.map((p) => `<tr><td style="padding:16px 24px 0"><table ${TABLE} width="100%"><tr><td style="padding-top:16px;border-top:1px solid #d9d9d6">
<p style="margin:0 0 4px;${LABEL};color:#55555a">${escape(p.label)}</p>
${problems.length > 1 ? `<p style="margin:0 0 4px;font:16px/24px ${BODY};color:#0a0a0a;${WRAP}">${escape(p.message)}</p>` : ""}<p style="margin:0;font:14px/20px ${BODY};color:#55555a">${escape(p.at)}</p>
</td></tr></table></td></tr>`).join("\n")}
<tr><td style="padding:24px 24px 32px">
<table ${TABLE} style="margin:0 0 24px"><tr><td bgcolor="#0a0a0a" style="background:#0a0a0a;border-radius:8px"><a href="${escape(link)}" style="display:inline-block;padding:14px 24px;font:500 16px/20px ${BODY};color:#ffffff;text-decoration:none">See what happened</a></td></tr></table>
<p style="margin:0;font:13px/20px ${BODY};color:#55555a">${note}</p></td></tr>
</table></td></tr></table>
</body></html>`,
  };
}

/** Whether this version of the app may email an address. "ada+test@x.com" counts as "ada@x.com", and "*" allows everyone. */
export function mayEmail(address: string, allowed: string) {
  const plain = (a: string) => a.trim().toLowerCase().replace(/\+[^@]*@/, "@");
  const list = allowed.split(",").map(plain).filter(Boolean);
  return list.includes("*") || list.includes(plain(address));
}
