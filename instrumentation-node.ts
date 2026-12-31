import type { Instrumentation } from "next";
import { log } from "./lib/log";

const REQUIRED = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "ANTHROPIC_API_KEY"];
const EMAIL = ["GMAIL_ADDRESS", "GMAIL_APP_PASSWORD", "MAIL_ALLOWED"];
const set = (name: string) => Boolean(process.env[name]?.trim());

export function started() {
  log.info("app.started", { node: process.version, mode: process.env.NODE_ENV, model: process.env.CLAUDE_MODEL?.trim() || "claude-sonnet-5-6", email: EMAIL.every(set), alerts: set("ALERT_EMAIL") });
  const missing = REQUIRED.filter((name) => !set(name));
  if (missing.length > 0) log.warn("app.settings_missing", { names: missing.join(", "), help: "Fill them in in .env.local, then restart. See the README." });
}

export const broke: Instrumentation.onRequestError = (error, request, context) =>
  log.error("request.broke", error, { method: request.method, path: request.path.split("?")[0], route: context.routePath });
