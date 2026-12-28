import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // One file at a time: they share one database, and its daily request limits.
  test: { include: ["tests/db/**/*.test.ts"], fileParallelism: false },
});
