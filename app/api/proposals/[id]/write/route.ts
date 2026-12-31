import { after } from "next/server";
import { z } from "zod";
import { report, sendAlerts } from "@/lib/alerts";
import { answer, problem, refuse } from "@/lib/api";
import { askClaude, explain, type Failure, type Usage } from "@/lib/claude";
import { claudeKey, claudeModel, type Model } from "@/lib/env";
import { checkIntake, toIntake } from "@/lib/intake";
import { buildRequest, DraftSchema, questionsFor, RewriteSchema, WRITTEN } from "@/lib/prompt";
import { cleanText, enforceGaps, NEXT_STEPS, type Fact, type Material, type Sections } from "@/lib/proposal";
import { createClient } from "@/lib/supabase";
import { log } from "@/lib/log";

/** Long enough for a slow answer and one retry. */
export const maxDuration = 60;

const Body = z.object({ section: z.enum(WRITTEN).optional(), instruction: z.string().max(500).default("") });

/** Writes the whole proposal, or rewrites one section. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const refused = await refuse(request, id);
  if (refused) return refused;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer(400, "That request wasn't understood. Reload the page and try again.");
  const { section, instruction } = body.data;

  const supabase = await createClient();
  after(() => sendAlerts(supabase));              // once the person has their answer, so an alert never makes them wait
  let model: Model;
  try {
    model = claudeModel();
    claudeKey();                                  // a missing key fails here, before anything is claimed
  } catch (error) {
    log.error("claude.setup", error, { proposal: id });
    await report(supabase, "drafting", explain(error).message, error, id);
    return answer(503, explain(error).message);
  }

  // 1. Claim the proposal. The database says no if another call is running or a limit is reached.
  const { data: started, error: startError } = await supabase.rpc("start_ai_call", {
    p_proposal_id: id, p_purpose: section ? "rewrite" : "draft", p_section: section ?? null, p_model: model,
  });
  if (startError) {
    log.error("claude.start_failed", startError, { proposal: id });
    await report(supabase, "drafting", "A Claude request couldn't be started.", startError, id);
    return answer(500, "The request couldn't be started. Nothing was changed. Try again.");
  }
  if (!started.ok) {
    log.warn("claude.not_started", { proposal: id, code: started.code });
    return answer(409, problem(started.code));
  }
  const call = { proposal: id, call: started.call_id, purpose: section ? "rewrite" : "draft", section };
  log.info("claude.asked", { ...call, model });

  /** 3. Record how it went. */
  const finish = async (result: { sections?: object; facts?: Fact[]; questions?: string[]; usage: Usage | null; failure?: Failure }) => {
    const spent = { tokens_in: result.usage?.input_tokens, tokens_out: result.usage?.output_tokens, cost_usd: result.usage?.cost_usd.toFixed(4), ms: result.usage?.duration_ms };
    if (result.failure) log.warn("claude.failed", { ...call, code: result.failure.code, ...spent, problem: result.failure.detail || result.failure.message });
    else log.info("claude.answered", { ...call, ...spent, facts: result.facts?.length, questions: result.questions?.length });
    const { data, error } = await supabase.rpc("finish_ai_call", {
      p_call_id: started.call_id, p_sections: result.sections ?? null, p_facts: result.facts ?? [], p_questions: result.questions ?? [],
      p_usage: result.usage ?? {}, p_error_code: result.failure?.code ?? null, p_message: result.failure?.message ?? null, p_detail: result.failure?.detail ?? null,
    });
    if (error) {
      log.error("claude.save_failed", error, call);
      await report(supabase, "drafting", "The result of a Claude request couldn't be saved.", error, id);
    }
    return error ? null : data;
  };

  // 2. Ask Claude, using the notes exactly as they were when the call was claimed.
  let usage: Usage | null = null;
  try {
    const intake = toIntake(started.inputs);
    const materials = started.materials as Material[];
    const blockers = checkIntake(intake).blockers;
    if (!section && blockers.length > 0) {
      const message = `Add what's missing in the notes first: ${blockers.map((b) => b.message).join(" ")}`;
      await finish({ usage: null, failure: { code: "not_ready", message, detail: "" } });
      return answer(422, message);
    }

    let sections: Partial<Sections>;
    let facts: Fact[];
    let questions: string[] = [];
    if (section) {
      const reply = await askClaude(model, RewriteSchema, buildRequest({ intake, materials, rewrite: { section, sections: started.sections, instruction: cleanText(instruction) } }));
      usage = reply.usage;
      if (!reply.ok) { await finish({ usage, failure: reply.failure }); return answer(502, reply.failure.message); }
      sections = { [section]: reply.value.text };
      facts = reply.value.facts_from_material.map((f) => ({ ...f, section }));
    } else {
      const reply = await askClaude(model, DraftSchema, buildRequest({ intake, materials }));
      usage = reply.usage;
      if (!reply.ok) { await finish({ usage, failure: reply.failure }); return answer(502, reply.failure.message); }
      const { facts_from_material, questions_for_client, ...written } = reply.value;
      sections = { ...written, next_steps: NEXT_STEPS };
      facts = facts_from_material;
      questions = questionsFor(intake, questions_for_client.map((q) => cleanText(q).slice(0, 300)).filter(Boolean));
    }
    for (const [key, text] of Object.entries(sections)) sections[key as keyof Sections] = cleanText(text);
    facts = facts.slice(0, 30).map((f) => ({ ...f, statement: cleanText(f.statement).slice(0, 300), quote: cleanText(f.quote).slice(0, 600) }));

    const saved = await finish({ sections: enforceGaps(sections, intake, materials), facts, questions, usage });
    if (!saved) {
      const message = "Claude finished, but the text couldn't be saved. Nothing was changed. Try again.";
      await finish({ usage, failure: { code: "save_failed", message, detail: "finish_ai_call refused the text" } });
      return answer(500, message);
    }
    if (!saved.ok) return answer(409, problem(saved.code));
    log.info("draft.saved", { ...call, version: saved.number });
    return Response.json({ ok: true, number: saved.number });
  } catch (error) {
    log.error("claude.broke", error, call);
    const failure = explain(error);
    await finish({ usage, failure });
    return answer(500, failure.message);
  }
}
