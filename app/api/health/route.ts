import { NextResponse } from "next/server";
import { supabaseKey, supabaseUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

/** For the uptime check: says whether the app can reach Supabase, without exposing details. */
export async function GET() {
  try {
    const answer = await fetch(`${supabaseUrl()}/auth/v1/health`, {
      headers: { apikey: supabaseKey() }, cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!answer.ok) throw new Error(`Supabase answered ${answer.status}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("health check failed", error);
    return NextResponse.json({ ok: false, problem: "database_unreachable" }, { status: 503 });
  }
}
