/** The email a client gets. Written here once, so the preview on screen and the email itself can't differ. */
export type EmailFacts = { client_name: string; company_name: string; salesperson_name: string };

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function clientEmail(facts: EmailFacts, link: string) {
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
  const p = (inner: string) => `<p style="margin:0 0 16px">${inner}</p>`;
  return {
    subject: `Proposal for ${company}`,
    fromName: sender ? `${sender}, Koya Talent` : "Koya Talent",
    text: [...before, `You can view the proposal here: ${link}`, ...after, signed.join("\n")].join("\n\n"),
    html: `<div style="font:16px/1.5 Arial,sans-serif;color:#1c1c1f;max-width:560px">${before.map((t) => p(escape(t))).join("")}`
      + p(`<a href="${escape(link)}" style="display:inline-block;background:#111;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">View the proposal</a>`)
      + p(`Or open this address: <a href="${escape(link)}" style="color:#1c1c1f;word-break:break-all">${escape(link)}</a>`)
      + after.map((t) => p(escape(t))).join("") + p(signed.map(escape).join("<br>")) + "</div>",
  };
}

/** Whether this version of the app may email an address. "ada+test@x.com" counts as "ada@x.com", and "*" allows everyone. */
export function mayEmail(address: string, allowed: string) {
  const plain = (a: string) => a.trim().toLowerCase().replace(/\+[^@]*@/, "@");
  const list = allowed.split(",").map(plain).filter(Boolean);
  return list.includes("*") || list.includes(plain(address));
}
