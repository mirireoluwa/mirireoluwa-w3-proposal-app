import { after } from "next/server";
import { report, sendAlerts } from "@/lib/alerts";
import { answer, problem, refuse } from "@/lib/api";
import { askClaude, explain, type Failure, type Usage } from "@/lib/claude";
import { claudeKey, claudeModel, type Model } from "@/lib/env";
import { MaterialError, readUpload } from "@/lib/extract";
import { checkReading, READ_SYSTEM, ReadSchema, readRequest } from "@/lib/from-document";
import { log } from "@/lib/log";
import { suspiciousText } from "@/lib/proposal";
import { createClient } from "@/lib/supabase";

export const maxDuration = 60;

/** Reads a document and answers with what the notes form can use. It saves nothing: the form does, once the person sees it. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const refused = await refuse(request, id);
  if (refused) return refused;

  let upload: Awaited<ReturnType<typeof readUpload>>;
  try {
    upload = await readUpload(request);           // a bad file stops here, before anything is paid for
  } catch (error) {
    if (!(error instanceof MaterialError)) log.error("document.broke", error, { proposal: id });
    else log.warn("document.unreadable", { proposal: id });
    return error instanceof MaterialError ? answer(422, error.message) : answer(500, "The document couldn't be read. Try again.");
  }

  const supabase = await createClient();
  after(() => sendAlerts(supabase));
  let model: Model;
  try {
    model = claudeModel();
    claudeKey();
  } catch (error) {
    log.error("claude.setup", error, { proposal: id });
    await report(supabase, "intake", explain(error).message, error, id);
    return answer(503, explain(error).message);
  }

  const { data: started, error: startError } = await supabase.rpc("start_ai_call", { p_proposal_id: id, p_purpose: "read", p_section: null, p_model: model });
  if (startError) {
    log.error("claude.start_failed", startError, { proposal: id, purpose: "read" });
    await report(supabase, "intake", "A document couldn't be read into the notes.", startError, id);
    return answer(500, "The document couldn't be read. Nothing was changed. Try again.");
  }
  if (!started.ok) {
    log.warn("claude.not_started", { proposal: id, purpose: "read", code: started.code });
    return answer(409, problem(started.code));
  }
  const call = { proposal: id, call: started.call_id, purpose: "read" };
  log.info("claude.asked", { ...call, model, characters: upload.text.length });

  const finish = async (usage: Usage | null, failure?: Failure) => {
    const spent = { tokens_in: usage?.input_tokens, tokens_out: usage?.output_tokens, cost_usd: usage?.cost_usd.toFixed(4), ms: usage?.duration_ms };
    if (failure) log.warn("claude.failed", { ...call, code: failure.code, ...spent, problem: failure.detail || failure.message });
    else log.info("claude.answered", { ...call, ...spent });
    const { error } = await supabase.rpc("finish_ai_call", {
      p_call_id: started.call_id, p_sections: null, p_facts: [], p_questions: [], p_usage: usage ?? {},
      p_error_code: failure?.code ?? null, p_message: failure?.message ?? null, p_detail: failure?.detail ?? null,
    });
    // The person still gets what was found. Only the record of the call is missing, and it closes itself after five minutes.
    if (error) {
      log.error("claude.save_failed", error, call);
      await report(supabase, "intake", "The record of a Claude request couldn't be saved.", error, id);
    }
  };

  let usage: Usage | null = null;
  try {
    const reply = await askClaude(model, ReadSchema, readRequest(upload.text), READ_SYSTEM);
    usage = reply.usage;
    if (!reply.ok) { await finish(usage, reply.failure); return answer(502, reply.failure.message); }
    await finish(usage);
    if (reply.value.several_clients) {
      log.info("document.refused", { ...call, code: "several_clients" });
      return answer(422, "This document covers more than one client, so nothing was filled in. Paste only the part about this one.");
    }
    const { fill, leftOut } = checkReading(reply.value, upload.text);
    log.info("document.read", { ...call, found: fill.length, left_out: leftOut.map((l) => l.key).join(",") || undefined });
    return Response.json({ ok: true, name: upload.name, fill, leftOut, orders: suspiciousText({ id: "", name: upload.name, body: upload.text }) });
  } catch (error) {
    log.error("claude.broke", error, call);
    const failure = explain(error);
    await finish(usage, failure);
    return answer(500, failure.message);
  }
}
