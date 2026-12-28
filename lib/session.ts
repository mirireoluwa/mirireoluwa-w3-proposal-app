import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase";

export type Role = "salesperson" | "approver" | "admin";
export type Member = { id: string; email: string; role: Role };

/** The signed-in person, checked with Supabase on every request (not just read from the cookie). */
export const getMember = cache(async (): Promise<Member | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const role = data.user?.app_metadata?.proposal_role;
  if (!data.user || !["salesperson", "approver", "admin"].includes(role)) return null;
  return { id: data.user.id, email: data.user.email ?? "", role };
});

export async function requireMember(): Promise<Member> {
  const member = await getMember();
  if (!member) redirect("/sign-in");
  return member;
}
