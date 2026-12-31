import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { claudeKey, costOf, SetupError, type Model } from "./env";
import { SYSTEM } from "./prompt";

export type Usage = { model: string; input_tokens: number; output_tokens: number; cost_usd: number; duration_ms: number };
/** message: plain English for the salesperson. detail: technical, for admins. */
export type Failure = { code: string; message: string; detail: string };
export type Answer<T> = { ok: true; value: T; usage: Usage } | { ok: false; failure: Failure; usage: Usage | null };

const fail = (code: string, message: string, detail: string): Failure => ({ code, message, detail });

export async function askClaude<T extends z.ZodType>(model: Model, schema: T, request: string, system = SYSTEM): Promise<Answer<z.infer<T>>> {
  const started = Date.now();
  let usage: Usage | null = null;
  try {
    // One automatic retry, for overload and network errors. Netlify stops everything at 60s, so both tries together get 50.
    const client = new Anthropic({ apiKey: claudeKey(), maxRetries: 1, timeout: 45_000 });
    const reply = await client.messages.create({
      model, max_tokens: 12_000, system,
      messages: [{ role: "user", content: request }],
      output_config: { effort: "medium", format: zodOutputFormat(schema) },
    }, { signal: AbortSignal.timeout(50_000) });
    const { input_tokens, output_tokens } = reply.usage;
    usage = { model, input_tokens, output_tokens, cost_usd: costOf(model, input_tokens, output_tokens), duration_ms: Date.now() - started };

    if (reply.stop_reason === "refusal") {
      return { ok: false, usage, failure: fail("refusal", "Claude declined to write this. Check the notes and material for anything unusual.", `stop_reason refusal, request ${reply._request_id}`) };
    }
    if (reply.stop_reason !== "end_turn") {
      return { ok: false, usage, failure: fail(String(reply.stop_reason), "Claude's answer came back incomplete, so nothing was changed. Try again.", `stop_reason ${reply.stop_reason}, request ${reply._request_id}`) };
    }
    // Read the text ourselves, so a badly formed answer still records what it cost.
    const text = reply.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    let json: unknown;
    try { json = JSON.parse(text); } catch { json = null; }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, usage, failure: fail("bad_shape", "Claude's answer came back in the wrong form, so nothing was changed. Try again.", `${parsed.error.message.slice(0, 1500)}, request ${reply._request_id}`) };
    }
    return { ok: true, value: parsed.data, usage };
  } catch (error) {
    return { ok: false, usage, failure: explain(error) };
  }
}

export function explain(error: unknown): Failure {
  const detail = error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 2000) : String(error).slice(0, 2000);
  if (error instanceof SetupError) return fail("setup", "Claude isn't set up correctly on the server. Ask an admin to check the settings.", detail);
  if (error instanceof Anthropic.APIConnectionTimeoutError || error instanceof Anthropic.APIUserAbortError) return fail("timeout", "Claude took too long to answer. Nothing was changed. Try again.", detail);
  if (error instanceof Anthropic.APIConnectionError) return fail("connection", "Claude couldn't be reached. Nothing was changed. Try again in a minute.", detail);
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return fail("key_rejected", "The Claude API key was rejected. Ask an admin to check it.", detail);
  }
  if (error instanceof Anthropic.RateLimitError) return fail("rate_limit", "Claude is getting too many requests. Wait a minute, then try again.", detail);
  if (error instanceof Anthropic.APIError && (error.status ?? 0) >= 500) return fail("overloaded", "Claude is busy right now. Nothing was changed. Try again in a minute.", detail);
  if (error instanceof Anthropic.APIError && /credit|billing|spend|usage limit/i.test(error.message)) {
    return fail("budget", "The Claude account has reached its spending limit. Ask an admin.", detail);
  }
  return fail("unexpected", "Something went wrong while writing. Nothing was changed. Try again.", detail);
}
