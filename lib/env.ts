import "server-only";

export class SetupError extends Error {}

/** Reads a required setting. A missing one names itself instead of failing somewhere obscure. */
function need(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new SetupError(`The setting ${name} is missing on the server.`);
  return value;
}

export const supabaseUrl = () => need("SUPABASE_URL");
export const supabaseKey = () => need("SUPABASE_PUBLISHABLE_KEY");
