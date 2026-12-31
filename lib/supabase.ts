import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { patientFetch } from "./patient-fetch";
import { supabaseKey, supabaseUrl } from "./env";

/**
 * One Supabase client per request, acting as the signed-in person.
 * The database rules therefore apply to every read and write the app makes.
 */
export async function createClient() {
  const store = await cookies();
  return createServerClient(supabaseUrl(), supabaseKey(), {
    global: { fetch: patientFetch },
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (items) => {
        try {
          for (const { name, value, options } of items) store.set(name, value, options);
        } catch {
          // Pages cannot set cookies while rendering. proxy.ts refreshes the session instead.
        }
      },
    },
  });
}
