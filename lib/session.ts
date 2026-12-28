import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase";

export type Role = "salesperson" | "approver" | "admin";
export type Member = { id: string; email: string; role: Role };

/**
 * The signed-in person. The session's signature is checked on every request, so a changed cookie is refused.
 * With Supabase's signing keys that needs no network trip. The trade-off: a removed account keeps working
 * until its session runs out, at most an hour. The database reads the role from the same session.
 */
export const getMember = cache(async (): Promise<Member | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const role = data?.claims.app_metadata?.proposal_role;
  if (!data || !["salesperson", "approver", "admin"].includes(role)) return null;
  return { id: data.claims.sub, email: data.claims.email ?? "", role };
});

export async function requireMember(): Promise<Member> {
  const member = await getMember();
  if (!member) redirect("/sign-in");
  return member;
}
