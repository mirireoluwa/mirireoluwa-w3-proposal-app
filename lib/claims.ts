/**
 * Finds the checkable claims in a piece of text: money, percentages, dates, lengths of time,
 * other numbers, web and email addresses, and promises. The same finder reads the notes and
 * the proposal, so "₦2.5m" in one matches "₦2,500,000" in the other.
 */
export type Claim = { kind: "money" | "percent" | "date" | "duration" | "number" | "link" | "promise"; key: string; text: string };

const CURRENCY: Record<string, string> = {
  "₦": "NGN", n: "NGN", ngn: "NGN", naira: "NGN", $: "USD", usd: "USD", dollar: "USD", dollars: "USD",
  "€": "EUR", eur: "EUR", euro: "EUR", euros: "EUR", "£": "GBP", gbp: "GBP", pound: "GBP", pounds: "GBP",
};
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const WRITTEN_NUMBER = new RegExp(String.raw`\b(?:${WORDS.slice(2).join("|")})\b`, "g");
const DAYS: Record<string, number> = { day: 1, week: 7, month: 30, quarter: 91, year: 365 };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;
const SCALE = String.raw`k|m|bn|thousand|million|billion`;
const BEFORE = String.raw`[₦$€£]|\b(?:NGN|USD|EUR|GBP)|\bN(?=\s?\d)`;
const AFTER = String.raw`naira|dollars?|euros?|pounds?|NGN|USD|EUR|GBP`;
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const COUNT = String.raw`\d+(?:\.\d+)?|${WORDS.join("|")}`;
const UNIT = String.raw`day|week|month|quarter|year`;
const JOIN = String.raw`\s?(?:-|–|—|to|and)\s?`;

const PATTERNS = {
  link: /\b[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}\b|\bhttps?:\/\/[^\s<>()"]+|\bwww\.[^\s<>()"]+/gi,
  iso: /\b(\d{4})-(\d{2})-(\d{2})\b/g,
  slash: /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,
  dayMonth: new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTH})\b\.?(?:,?\s+(\d{4})\b)?`, "gi"),
  monthDay: new RegExp(String.raw`\b(${MONTH})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4})\b)?`, "gi"),
  moneyBefore: new RegExp(String.raw`(${BEFORE})\s?(${NUM})(?:\s?(${SCALE})\b)?(?:${JOIN}(?:${BEFORE})?\s?(${NUM})(?:\s?(${SCALE})\b)?(?!\s?(?:%|per\s?cent|(?:${UNIT})s?\b)))?`, "gi"),
  moneyAfter: new RegExp(String.raw`(?:(${NUM})(?:\s?(${SCALE}))?${JOIN})?\b(${NUM})(?:\s?(${SCALE}))?\s?(${AFTER})\b`, "gi"),
  percent: new RegExp(String.raw`(?:(${NUM})\s?%?${JOIN})?\b(${NUM})\s?(?:%|per\s?cent\b)`, "gi"),
  duration: new RegExp(String.raw`(?:\b(${COUNT})(?:[\s-]*(?:${UNIT})s?)?${JOIN})?\b(${COUNT})[\s-]*(?:working[\s-]+|business[\s-]+|calendar[\s-]+)?(${UNIT})s?\b`, "gi"),
  number: new RegExp(NUM, "g"),
  promise: /\bguarantee[sd]?\b|\b(?:zero|no) (?:risk|downtime|errors?)\b|\b(?:double|triple)s?\b|\balways\b|\bnever\b|\b(?:industry|market)[- ]leading\b|\bbest in class\b/gi,
};

const toNumber = (text: string) => Number(text.replaceAll(",", ""));
function scaled(text: string, scale?: string): number {
  const s = (scale ?? "").toLowerCase();
  const by = !s ? 1 : s[0] === "k" || s === "thousand" ? 1e3 : s[0] === "b" ? 1e9 : 1e6;
  return Math.round(toNumber(text) * by * 100) / 100;
}
const countOf = (text: string) => {
  const word = WORDS.indexOf(text.toLowerCase());
  return word >= 0 ? word : Number(text);
};
const monthOf = (text: string) => MONTHS.indexOf(text.slice(0, 3).toLowerCase()) + 1;

export function findClaims(source: string): Claim[] {
  const found: Claim[] = [];
  // Numbered-list markers at the start of a line are not claims.
  let text = source.replace(/^(\s*)\d+[.)](?=\s)/gm, "$1");
  /** Reads one pattern, then blanks what it matched so a later pattern can't count it twice. */
  const take = (pattern: RegExp, read: (m: RegExpMatchArray) => Omit<Claim, "text">[]) => {
    text = text.replace(pattern, (...args) => {
      const match = args.slice(0, args.findIndex((a) => typeof a === "number")) as unknown as RegExpMatchArray;
      found.push(...read(match).map((c) => ({ ...c, text: match[0].trim() })));
      return " ¦ ";
    });
  };
  const date = (day: number, month: number, year?: string): Omit<Claim, "text">[] =>
    [{ kind: "date", key: `${month}-${day}` }, ...(year ? [{ kind: "number" as const, key: String(Number(year)) }] : [])];

  take(PATTERNS.link, (m) => [{ kind: "link", key: m[0].toLowerCase().replace(/[.,/]+$/, "") }]);
  take(PATTERNS.iso, (m) => date(Number(m[3]), Number(m[2]), m[1]));
  take(PATTERNS.slash, (m) => date(Number(m[1]), Number(m[2]), m[3]));
  take(PATTERNS.dayMonth, (m) => date(Number(m[1]), monthOf(m[2]), m[3]));
  take(PATTERNS.monthDay, (m) => date(Number(m[2]), monthOf(m[1]), m[3]));
  // In "₦2–3m" the scale belongs to both ends. In "₦500,000 to ₦2m" it does not.
  const lowEnd = (low: string, lowScale: string | undefined, highScale: string | undefined) =>
    scaled(low, lowScale ?? (toNumber(low) < 1000 ? highScale : undefined));
  take(PATTERNS.moneyBefore, (m) => {
    const currency = CURRENCY[m[1].toLowerCase()];
    const values = m[4] ? [lowEnd(m[2], m[3], m[5]), scaled(m[4], m[5])] : [scaled(m[2], m[3])];
    return values.map((v) => ({ kind: "money", key: `${currency} ${v}` }));
  });
  take(PATTERNS.moneyAfter, (m) => {
    const currency = CURRENCY[m[5].toLowerCase()];
    return [...(m[1] ? [lowEnd(m[1], m[2], m[4])] : []), scaled(m[3], m[4])].map((v) => ({ kind: "money", key: `${currency} ${v}` }));
  });
  take(PATTERNS.percent, (m) => [m[1], m[2]].filter(Boolean).map((n) => ({ kind: "percent", key: String(toNumber(n)) })));
  take(PATTERNS.duration, (m) => {
    const days = DAYS[m[3].toLowerCase()];
    return [m[1], m[2]].filter(Boolean).map((n) => ({ kind: "duration", key: String(countOf(n) * days) }));
  });
  take(PATTERNS.number, (m) => [{ kind: "number", key: String(toNumber(m[0])) }]);
  take(PATTERNS.promise, (m) => [{ kind: "promise", key: m[0].toLowerCase().replace(/(?<=guarantee|double|triple)[sd]$/, "") }]);
  return found;
}

/** Every claim the notes and material can back up. */
export function supportFrom(texts: string[]): (claim: Claim) => boolean {
  const known = new Set<string>();
  const numbers = new Set<string>();
  for (const text of texts) {
    for (const c of findClaims(text)) known.add(`${c.kind}:${c.key}`);
    for (const m of text.matchAll(PATTERNS.number)) numbers.add(String(toNumber(m[0])));
    // "Two depots" in the notes backs up "2 depots". Not "one", which is mostly just a word.
    for (const m of text.toLowerCase().matchAll(WRITTEN_NUMBER)) numbers.add(String(countOf(m[0])));
  }
  return (c) => known.has(`${c.kind}:${c.key}`) || (c.kind === "number" && numbers.has(c.key));
}

/** Full dates in a text that are before today, as written. A date without a year is left alone, because it could mean next year. */
export function passedDates(text: string, today: string): string[] {
  const iso = (y: string, m: number, d: string) => `${y}-${String(m).padStart(2, "0")}-${d.padStart(2, "0")}`;
  const found = [
    ...[...text.matchAll(PATTERNS.iso)].map((m) => [m[0], m[0]]),
    ...[...text.matchAll(PATTERNS.slash)].map((m) => [m[0], iso(m[3], Number(m[2]), m[1])]),
    ...[...text.matchAll(PATTERNS.dayMonth)].filter((m) => m[3]).map((m) => [m[0], iso(m[3], monthOf(m[2]), m[1])]),
    ...[...text.matchAll(PATTERNS.monthDay)].filter((m) => m[3]).map((m) => [m[0], iso(m[3], monthOf(m[1]), m[2])]),
  ];
  return [...new Set(found.filter(([, day]) => day < today).map(([words]) => words.trim()))];
}
