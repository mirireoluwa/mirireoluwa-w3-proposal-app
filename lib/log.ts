import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * One line per thing that happened, in the terminal and in logs/app.log:
 *   2026-12-31 14:40:01 WAT  INFO   claude.finished  proposal=… tokens_in=1500 cost_usd=0.0120 ms=6120
 * It names people and proposals by id only. Client names, emails, notes, private links and keys never go in.
 * LOG_FILE sets another place. Hosted servers have no lasting disk, so there the host's own log keeps the lines.
 */
type Level = "INFO" | "WARN" | "ERROR";
type Fields = Record<string, string | number | boolean | null | undefined>;

const MAX_BYTES = 5 * 1024 * 1024;
const hosted = () => Boolean(process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
const target = () => process.env.LOG_FILE?.trim() || (hosted() || process.env.VITEST ? null : "logs/app.log");
let warned = false;

const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Lagos", dateStyle: "short", timeStyle: "medium" });

/** Takes out anything private that an error message might carry. */
export const redact = (text: string) => text
  .replace(/sk-ant-[\w-]+|\bsb_(?:secret|publishable)_[\w-]+/g, "[key]")
  .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]+)?/g, "[session]")
  .replace(/[^\s@"'<>=(),;:]+@[^\s@"'<>=(),;:]+\.[^\s@"'<>=(),;:]+/g, "[email]")
  .replace(/\b[0-9a-f]{64}\b/gi, "[link]");

function show(value: string | number | boolean) {
  // One line each, so nobody can fake an entry by putting a line break in a message.
  const text = redact(String(value)).replace(/\s+/g, " ").trim().slice(0, 600);
  return /[\s="]/.test(text) || text === "" ? JSON.stringify(text) : text;
}

export function line(level: Level, event: string, fields: Fields = {}, at = new Date()) {
  const rest = Object.entries(fields).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${show(v!)}`);
  return [`${clock.format(at)} WAT`, level.padEnd(5), event, rest.join(" ")].filter(Boolean).join("  ");
}

function write(level: Level, event: string, fields?: Fields) {
  const text = line(level, event, fields);
  (level === "ERROR" ? console.error : level === "WARN" ? console.warn : console.log)(text);
  const name = target();
  if (!name) return;
  try {
    const file = resolve(/* turbopackIgnore: true */ process.cwd(), name);
    mkdirSync(dirname(file), { recursive: true });
    // Two files at most: this one and the one before it.
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${text}\n`);
  } catch (error) {
    // A full or read-only disk must never stop the app. The line is still in the terminal.
    if (!warned) console.warn(`The log file can't be written: ${error instanceof Error ? error.message : error}`);
    warned = true;
  }
}

/** What went wrong, from any kind of error. Supabase's are plain objects, and their details can quote a client's data, so those stay out. */
export function reason(error: unknown): Fields {
  if (typeof error !== "object" || error === null) return { problem: String(error) };
  const e = error as { name?: string; code?: string | number; status?: number; message?: string };
  return { type: e.name, code: e.code, status: e.status, problem: e.message || "No reason was given. The service it called may be down." };
}

export const log = {
  info: (event: string, fields?: Fields) => write("INFO", event, fields),
  warn: (event: string, fields?: Fields) => write("WARN", event, fields),
  error: (event: string, error: unknown, fields?: Fields) => write("ERROR", event, { ...fields, ...reason(error) }),
};
