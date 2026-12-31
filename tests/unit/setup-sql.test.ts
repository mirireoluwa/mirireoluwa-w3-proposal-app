import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("supabase/setup.sql holds every migration, in order and up to date", () => {
  const setup = readFileSync("supabase/setup.sql", "utf8");
  const found = readdirSync("supabase/migrations").sort().map((f) => setup.indexOf(readFileSync(`supabase/migrations/${f}`, "utf8").trim()));
  expect(found).not.toContain(-1);
  expect(found).toEqual([...found].sort((a, b) => a - b));
});
