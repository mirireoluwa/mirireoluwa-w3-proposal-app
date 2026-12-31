// Joins the migrations into supabase/setup.sql, so a new database takes one paste. Run it after changing a migration.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const folder = new URL("../supabase/migrations/", import.meta.url);
const parts = readdirSync(folder).filter((f) => f.endsWith(".sql")).sort().map((f) => `-- ===== ${f} =====\n${readFileSync(new URL(f, folder), "utf8").trim()}\n`);
writeFileSync(new URL("../supabase/setup.sql", import.meta.url),
  `-- Everything a new database needs, made from supabase/migrations by "npm run setup-sql". Don't edit it by hand.\n-- Paste it all into the Supabase SQL Editor and press Run.\n\n${parts.join("\n")}`);
