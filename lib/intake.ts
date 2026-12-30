/**
 * The intake form: its fields, and the checks that run before any Claude call.
 * Pure functions with no network, so they run in the browser, on the server and in tests.
 */
export const FIELDS = [
  { key: "client_name", label: "Client name", max: 120, group: "client" },
  { key: "client_email", label: "Client email", max: 254, group: "client" },
  { key: "company_name", label: "Company name", max: 160, group: "client" },
  { key: "date_of_call", label: "Date of call", max: 10, group: "client" },
  { key: "salesperson_name", label: "Salesperson name", max: 120, group: "client" },
  { key: "client_needs_summary", label: "Summary of client's needs", max: 6000, group: "need" },
  { key: "goals_and_objectives", label: "Goals and objectives", max: 4000, group: "need" },
  { key: "project_scope", label: "Project scope", max: 6000, group: "offer" },
  { key: "recommended_services", label: "Recommended services or deliverables", max: 4000, group: "offer" },
  { key: "proposed_timeline", label: "Proposed timeline", max: 2000, group: "offer" },
  { key: "estimated_pricing", label: "Estimated pricing", max: 2000, group: "offer" },
] as const;

export type FieldKey = (typeof FIELDS)[number]["key"];
export type Intake = Record<FieldKey, string>;
export type Finding = { field: FieldKey; message: string };
export type Readiness = {
  /** Drafting cannot start until these are fixed. */
  blockers: Finding[];
  /** Drafting can start, but the proposal will say "To confirm" here. */
  gaps: Finding[];
  /** Allowed, but a person should look. */
  checks: Finding[];
};

export const emptyIntake = (): Intake =>
  Object.fromEntries(FIELDS.map((f) => [f.key, ""])) as Intake;

/** Picks the intake fields out of a database row. */
export const toIntake = (row: Record<string, unknown>): Intake =>
  Object.fromEntries(FIELDS.map((f) => [f.key, String(row[f.key] ?? "")])) as Intake;

const PLACEHOLDER =
  /^\W*(tb[acd]|to be (confirmed|decided|determined|agreed|advised)|not sure( yet)?|unknown|pending|none|n\/?a|\?+|-+)\W*$/i;
const UNDECIDED = /\b(tb[acd]|to be (confirmed|decided|determined|agreed|advised))\b/i;

const MONEY =
  /(?:[₦$€£]|\b(?:NGN|USD|EUR|GBP|N(?=\d)))\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m|thousand|million)?\b|(\d[\d,]*(?:\.\d+)?)\s?(k|m|thousand|million)?\s?(?:naira|dollars|euros|pounds|NGN|USD|EUR|GBP)\b/gi;

export function amounts(text: string): number[] {
  return [...text.matchAll(MONEY)].map((m) => {
    const value = Number((m[1] ?? m[3]).replaceAll(",", ""));
    const unit = (m[2] ?? m[4] ?? "").toLowerCase();
    return value * (unit.startsWith("k") || unit === "thousand" ? 1_000 : unit.startsWith("m") ? 1_000_000 : 1);
  });
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const DAYS = { day: 1, week: 7, month: 30, year: 365 } as const;

/** Durations in days: "6 weeks", "six-week" and "42 days" all give 42. */
export function durations(text: string): number[] {
  const pattern = new RegExp(`\\b(\\d+(?:\\.\\d+)?|${WORDS.join("|")})[\\s-]*(day|week|month|year)s?\\b`, "gi");
  return [...text.matchAll(pattern)].map((m) => {
    const word = WORDS.indexOf(m[1].toLowerCase());
    return (word >= 0 ? word : Number(m[1])) * DAYS[m[2].toLowerCase() as keyof typeof DAYS];
  });
}

/** True only for a real calendar date. JavaScript alone would turn 30 Feb into 2 Mar. */
export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Today's date in Lagos, whatever time zone the server or laptop is in. */
export const todayInLagos = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(now);

/** Figures whose commas don't sit where they should, such as "67,50,000". Usually a missing or extra digit. */
export const oddCommas = (text: string): string[] =>
  [...new Set((text.match(/\d[\d,]*,\d+/g) ?? []).filter((n) => !/^\d{1,3}(,\d{3})+$/.test(n)))];

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;
const TYPO_DOMAINS: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com",
  "yaho.com": "yahoo.com", "yahoo.con": "yahoo.com", "hotmial.com": "hotmail.com", "outlok.com": "outlook.com",
};

const wordCount = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export function checkIntake(raw: Intake, today = todayInLagos()): Readiness {
  const v = Object.fromEntries(FIELDS.map((f) => [f.key, (raw[f.key] ?? "").trim()])) as Intake;
  const blockers: Finding[] = [];
  const gaps: Finding[] = [];
  const checks: Finding[] = [];
  const blank = (key: FieldKey) => !v[key] || PLACEHOLDER.test(v[key]);

  // Must have: without these there is no one to write to and nothing to write about.
  const must: [FieldKey, string][] = [
    ["client_name", "Add the client's name."],
    ["client_email", "Add the client's email address."],
    ["company_name", "Add the company name."],
    ["date_of_call", "Add the date of the call."],
    ["salesperson_name", "Add the salesperson's name."],
    ["client_needs_summary", "Describe what the client needs."],
    ["project_scope", "Describe what the client wants built or delivered."],
  ];
  for (const [field, message] of must) if (blank(field)) blockers.push({ field, message });

  if (!blank("client_email")) {
    if (!EMAIL.test(v.client_email) || v.client_email.includes("..")) {
      blockers.push({ field: "client_email", message: "Enter one full email address, like ada@company.com." });
    } else {
      const domain = v.client_email.split("@")[1].toLowerCase();
      if (TYPO_DOMAINS[domain]) {
        checks.push({ field: "client_email", message: `Did you mean ${TYPO_DOMAINS[domain]}? You typed ${domain}.` });
      }
    }
  }
  if (!blank("date_of_call")) {
    if (!isRealDate(v.date_of_call)) blockers.push({ field: "date_of_call", message: "That date doesn't exist. Check the day and month." });
    else if (v.date_of_call > today) blockers.push({ field: "date_of_call", message: "The call date is in the future. Enter the day the call happened." });
  }

  // Thin notes: ask before drafting, so Claude has no reason to fill space with guesses.
  if (!blank("client_needs_summary") && wordCount(v.client_needs_summary) < 12) {
    checks.push({ field: "client_needs_summary", message: "This is short. What do they do today, what goes wrong, and who is affected?" });
  }
  if (!blank("project_scope") && wordCount(v.project_scope) < 8) {
    checks.push({ field: "project_scope", message: "This is short. What is included, and what is not?" });
  }

  // Nice to have: a gap is shown in the proposal, never filled with a guess.
  if (blank("goals_and_objectives")) gaps.push({ field: "goals_and_objectives", message: "No goals given." });
  if (blank("recommended_services")) gaps.push({ field: "recommended_services", message: "No deliverables given." });
  if (blank("proposed_timeline") || UNDECIDED.test(v.proposed_timeline)) {
    gaps.push({ field: "proposed_timeline", message: "The timeline isn't decided." });
  }
  if (blank("estimated_pricing") || UNDECIDED.test(v.estimated_pricing)) {
    gaps.push({ field: "estimated_pricing", message: "The price isn't decided." });
  } else if (!/\d/.test(v.estimated_pricing)) {
    gaps.push({ field: "estimated_pricing", message: "The pricing notes have no figure." });
  } else if (amounts(v.estimated_pricing).length === 0) {
    gaps.push({ field: "estimated_pricing", message: "The price has no currency." });
  }

  // Fields that disagree: a person decides which one is right.
  const timeline = durations(v.proposed_timeline);
  const elsewhere = [...durations(v.project_scope), ...durations(v.recommended_services)];
  if (timeline.length > 0 && elsewhere.some((d) => !timeline.includes(d))) {
    checks.push({ field: "proposed_timeline", message: "The scope or deliverables mention a different length of time. Check which is right." });
  }
  const price = amounts(v.estimated_pricing);
  const otherPrices = [...amounts(v.project_scope), ...amounts(v.recommended_services)];
  if (price.length > 0 && otherPrices.some((p) => !price.includes(p))) {
    checks.push({ field: "estimated_pricing", message: "The scope or deliverables mention a different amount. Check which is right." });
  }

  for (const n of oddCommas(v.estimated_pricing)) checks.push({ field: "estimated_pricing", message: `The commas in ${n} look wrong. Check that no digit is missing.` });

  return { blockers, gaps, checks };
}
