import "server-only";

export class SetupError extends Error {}

/** Reads a required setting. A missing one names itself instead of failing somewhere obscure. */
function need(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new SetupError(`The setting ${name} is missing on the server.`);
  return value;
}

export const supabaseUrl = () => need("SUPABASE_URL");
export const supabaseKey = () => need("SUPABASE_PUBLISHABLE_KEY");

/** Where clients reach the app, for links in emails. APP_URL wins, then the public address that Vercel or Netlify sets by itself. */
export const appUrl = () => {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.APP_URL?.trim() || (vercel && `https://${vercel}`) || process.env.URL || "http://localhost:3000").replace(/\/+$/, "");
};

/** The mail account. An app password is shown with spaces, which aren't part of it. MAIL_HOST and MAIL_PORT are only set for local tests. */
export const mailSettings = () => ({
  user: need("GMAIL_ADDRESS"), pass: need("GMAIL_APP_PASSWORD").replace(/\s/g, ""),
  host: process.env.MAIL_HOST?.trim() || "smtp.gmail.com", port: Number(process.env.MAIL_PORT) || 465,
});
/** Who this version may email: addresses with commas between them, or * for everyone. Nobody until it is set. */
export const mailAllowed = () => need("MAIL_ALLOWED");

/** The admin who hears about failures. Alerts stay off until this is set, and the app works without it. */
export const alertTo = () => process.env.ALERT_EMAIL?.trim() || null;

/** Dollars per million tokens. Adding a model here is what makes it allowed. */
const PRICES = {
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
} as const;
export type Model = keyof typeof PRICES;

export const claudeKey = () => need("ANTHROPIC_API_KEY");
export function claudeModel(): Model {
  const model = process.env.CLAUDE_MODEL?.trim() || "claude-sonnet-5-6";
  if (!(model in PRICES)) throw new SetupError(`CLAUDE_MODEL is set to "${model}", which this app doesn't support.`);
  return model as Model;
}
export const costOf = (model: Model, input: number, output: number) =>
  (input * PRICES[model].input + output * PRICES[model].output) / 1_000_000;
