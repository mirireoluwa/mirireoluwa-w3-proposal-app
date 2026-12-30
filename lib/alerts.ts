import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { alertEmail, type Problem } from "./email";
import { alertTo, appUrl } from "./env";
import { sendMail, type Outcome } from "./mail";

type Step = "drafting" | "delivery" | "review" | "material" | "intake" | "client_link" | "editing";

const TOLD = new Map<string, number>();
/** The last resort, for when Activity itself can't be written. Without the database, "once an hour" is counted per server. */
async function emailDirectly(step: Step, message: string) {
  const to = alertTo();
  if (!to || Date.now() - (TOLD.get(message) ?? 0) < 3_600_000) return;
  TOLD.set(message, Date.now());
  const problem = { id: null, step, message, at: new Date().toISOString(), proposal_id: null };
  const result = await sendMail({ id: randomUUID(), to, ...alertEmail([problem], appUrl()) });
  if (result.outcome !== "sent") console.error("alert email", result.reason, result.detail);
}

/** Writes a problem in Activity that the database can't see by itself. Never throws: it runs while something else is already wrong. */
export async function report(supabase: SupabaseClient, step: Step, message: string, problem: unknown, proposal: string | null = null) {
  try {
    const p = problem as { name?: string; code?: string; message?: string } | null;
    const detail = [p?.code ?? p?.name, p?.message].filter(Boolean).join(" · ").slice(0, 2000);
    const { error } = await supabase.rpc("report_problem", { p_proposal_id: proposal, p_step: step, p_message: message, p_detail: detail });
    if (!error) return;
    console.error("report_problem", error);
    await emailDirectly(step, message);
  } catch (error) {
    console.error("report_problem", error);
  }
}

/** Emails the admin about problems nobody has been told about. Never throws, and does nothing until ALERT_EMAIL is set. */
export async function sendAlerts(supabase: SupabaseClient) {
  const to = alertTo();
  if (!to) return;
  try {
    const { data, error } = await supabase.rpc("claim_alerts");
    if (error) return console.error("claim_alerts", error);
    const problems = data as Problem[];
    if (problems.length === 0) return;
    let result: Outcome;
    try {
      result = await sendMail({ id: randomUUID(), to, ...alertEmail(problems, appUrl()) });
    } catch (failure) {
      result = { outcome: "failed", reason: failure instanceof Error ? failure.message : "Unknown reason." };
    }
    if (result.outcome !== "sent") console.error("alert email", result.reason, result.detail);
    const done = await supabase.rpc("finish_alerts", { p_ids: problems.map((p) => p.id), p_sent: result.outcome === "sent", p_reason: result.reason });
    if (done.error) console.error("finish_alerts", done.error);
  } catch (error) {
    console.error("sendAlerts", error);
  }
}
