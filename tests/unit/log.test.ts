import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { line, log, redact } from "@/lib/log";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "log-")); vi.spyOn(console, "log").mockReturnValue(); vi.spyOn(console, "error").mockReturnValue(); vi.spyOn(console, "warn").mockReturnValue(); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("a line says when, how serious, what, and the details, in Lagos time", () => {
  expect(line("INFO", "draft.saved", { version: 2, section: undefined, note: "two words" }, new Date("2026-12-31T13:40:01Z")))
    .toBe('2026-12-31 14:40:01 WAT  INFO   draft.saved  version=2 note="two words"');
});
test("keys, sessions, emails and client links never reach the log", () => {
  const link = "a1".repeat(32);
  const text = redact(`key sk-ant-api03-Ab_c-9 and sb_publishable_x1, eyJhbGci.eyJzdWIi.c2ln for ada@client.example at /p/${link}`);
  expect(text).toBe("key [key] and [key], [session] for [email] at /p/[link]");
});
test("a line break in a message can't fake a second entry", () => {
  expect(line("ERROR", "x", { problem: "bad\n2026 INFO email.sent" }).split("\n")).toHaveLength(1);
});
test("lines are added to the file, folder and all, and errors keep their code but not their details", () => {
  const file = join(dir, "logs", "app.log");
  vi.stubEnv("LOG_FILE", file);
  log.info("one");
  log.error("two", { code: "23505", message: "duplicate key", details: "Key (client)=(Zuri) exists" });
  const lines = readFileSync(file, "utf8").trim().split("\n");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toMatch(/ERROR {2}two {2}code=23505 problem="duplicate key"$/);
});
test("a file over 5 MB is set aside and a new one started", () => {
  const file = join(dir, "app.log");
  writeFileSync(file, "x".repeat(5 * 1024 * 1024 + 1));
  vi.stubEnv("LOG_FILE", file);
  log.info("fresh");
  expect(readFileSync(file, "utf8")).toMatch(/fresh\n$/);
  expect(existsSync(`${file}.1`)).toBe(true);
});
test("a file that can't be written never stops the app", () => {
  writeFileSync(join(dir, "taken"), "");
  vi.stubEnv("LOG_FILE", join(dir, "taken", "app.log"));
  expect(() => log.info("still fine")).not.toThrow();
});
