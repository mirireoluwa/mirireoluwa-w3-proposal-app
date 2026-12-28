"use server";
import { redirect } from "next/navigation";
import { SetupError } from "@/lib/env";
import { createClient } from "@/lib/supabase";

export type SignInState = { email: string; error: string; done?: boolean } | null;

export async function signIn(_: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const fail = (error: string) => ({ email, error });
  if (!email || !password) return fail("Enter your email and password.");

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      if (error.code === "invalid_credentials") return fail("That email and password don't match. Check both and try again.");
      if (error.status === 429) return fail("Too many attempts. Wait a minute, then try again.");
      console.error("sign-in failed", error.code, error.status);
      return fail("Sign-in isn't working right now. Try again in a minute.");
    }
    if (!data.user.app_metadata?.proposal_role) {
      await supabase.auth.signOut();
      return fail("Your account has no role yet. Ask the admin to give you one.");
    }
  } catch (error) {
    console.error("sign-in failed", error);
    return fail(error instanceof SetupError ? error.message : "We can't reach the sign-in service. Try again in a minute.");
  }
  return { email, error: "", done: true };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/sign-in");
}
