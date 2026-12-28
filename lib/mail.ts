import "server-only";
import nodemailer from "nodemailer";
import { mailSettings } from "./env";

export type Outcome = { outcome: "sent" | "failed" | "unconfirmed"; reason: string; detail?: string };
type Failure = Error & { code?: string; responseCode?: number; response?: string };

/** What the mail server said, for admins. Never the settings or the password. */
const detail = (error: Failure) => [error.code, error.response ?? error.message].filter(Boolean).join(" · ").slice(0, 1000);

/** The mail server answered, and the answer was no. Everything else after the handover leaves room for doubt. */
const REFUSED = ["EAUTH", "EENVELOPE", "EMESSAGE"];

function explain(error: Failure) {
  if (error.code === "EAUTH") return "The mail account's password was refused. Tell an admin.";
  if (error.code === "EENVELOPE" && error.responseCode && error.responseCode >= 500) return "The mail server refused this address. Check it for a typing mistake.";
  if (error.responseCode && error.responseCode < 500) return "The mail server is busy. Try again in a few minutes.";
  return "The mail server refused the email. Tell an admin.";
}

/** Sends one email, once. It never tries again by itself: only a person can decide that after an unclear answer. */
export async function sendMail(mail: { id: string; to: string; fromName: string; subject: string; text: string; html: string }): Promise<Outcome> {
  const { user, pass, host, port } = mailSettings();
  const server = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: port === 587, auth: { user, pass },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try {
    // Connecting and signing in first. If this fails, the email certainly never left. Later on, the library reports
    // a dropped connection the same way whether or not the email was already handed over.
    await server.verify();
  } catch (error) {
    const failure = error as Failure;
    return { outcome: "failed", reason: failure.code === "EAUTH" ? explain(failure) : "The mail server couldn't be reached. Try again in a few minutes.", detail: detail(failure) };
  }
  try {
    const { response } = await server.sendMail({
      from: { name: mail.fromName, address: user }, to: { name: "", address: mail.to }, subject: mail.subject, text: mail.text, html: mail.html,
      messageId: `<${mail.id}@${user.split("@")[1]}>`,
    });
    return { outcome: "sent", reason: "", detail: response };
  } catch (error) {
    const failure = error as Failure;
    return REFUSED.includes(failure.code ?? "") ? { outcome: "failed", reason: explain(failure), detail: detail(failure) }
      : { outcome: "unconfirmed", reason: "The connection dropped while the email was going out.", detail: detail(failure) };
  } finally {
    server.close();
  }
}
