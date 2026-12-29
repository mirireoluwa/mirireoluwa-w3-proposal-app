import { NextResponse } from "next/server";
import { alertTo, claudeKey, claudeModel, mailAllowed, mailSettings, supabaseKey, supabaseUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

const works = (read: () => unknown) => { try { return Boolean(read()); } catch { return false; } };
/** Which parts are set up, as yes or no, never a value. A missing alert address can't announce itself any other way. */
const settings = () => ({ claude: works(() => claudeKey() && claudeModel()), email: works(() => mailSettings() && mailAllowed()), alerts: works(alertTo) });

/** For the uptime check: says whether the app can reach Supabase, without exposing details. */
export async function GET() {
  const start = Date.now();
  try {
    const answer = await fetch(`${supabaseUrl()}/auth/v1/health`, {
      headers: { apikey: supabaseKey() }, cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!answer.ok) throw new Error(`Supabase answered ${answer.status}`);
    // How long the trip to the database takes, to check that the two sit close together.
    return NextResponse.json({ ok: true, database_ms: Date.now() - start, settings: settings() });
  } catch (error) {
    console.error("health check failed", error);
    return NextResponse.json({ ok: false, problem: "database_unreachable" }, { status: 503 });
  }
}
