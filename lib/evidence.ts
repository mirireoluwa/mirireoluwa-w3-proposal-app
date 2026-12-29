/**
 * Finds results that sound stronger than their evidence, such as "90% faster" measured on two projects.
 * No network and no Claude here. The same text always gives the same answer.
 */
import { findClaims } from "./claims";

/** Fewer than this is too few to promise anything from. */
export const ENOUGH = 5;

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const COUNT = String.raw`\d[\d,]*|a single|${WORDS.join("|")}`;
const THINGS = String.raw`projects?|clients?|customers?|compan(?:y|ies)|businesses|cases?|deployments?|pilots?|sites?|depots?|branch(?:es)?|stores?|clinics?|users?|people|respondents?|tests?|trials?|orders?|deliver(?:y|ies)|jobs?|teams?|staff|employees|installations?|invoices?|loans?`;
const SAMPLE = [
  new RegExp(String.raw`\b(?:${COUNT})\s+(?:out\s+)?of\s+(?:the\s+|our\s+|their\s+)?(${COUNT})\b`, "gi"),
  new RegExp(String.raw`(?<![\d.,₦$€£])\b(${COUNT})\s+(?:(?!${THINGS})[a-z-]+\s+){0,2}(?:${THINGS})\b(?!\s+(?:a|per|each)\s)`, "gi"),
  /\bn\s?=\s?(\d[\d,]*)/gi,
];
const RESULT = /\b(?:cut|reduc|improv|increas|decreas|drop|fell|fall|rose|grew|sav(?:ed?|ing)|boost|lift|fast|quick|slow|short|fewer|less|more|better|higher|lower|accura|success|satisf|on[- ]time|retention|conver)/i;
const GOAL = /\b(?:want|wants|wanted|aim|goal|target|hope|would like|plan to|plans to|need to|needs to|expect)/i;
const TIMES = new RegExp(String.raw`\b(\d+(?:\.\d+)?|${WORDS.slice(2).join("|")})(?:\s?x|\s+times)\b|\b(halv(?:e[sd]?|ing)|doubl(?:e[sd]?|ing)|tripl(?:e[sd]?|ing))\b`, "gi");
const BASIS = /\b(?:based on|measured|sample|across|covers?|covering|only|data from|result(?:s)? (?:is|are|come|comes) from|n\s?=)/i;

const toCount = (text: string) => {
  const t = text.toLowerCase();
  return t === "a single" ? 1 : WORDS.includes(t) ? WORDS.indexOf(t) : Number(t.replaceAll(",", ""));
};
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const samples = (text: string) => SAMPLE.flatMap((p) => [...text.matchAll(p)].map((m) => ({ count: toCount(m[1]), text: m[0].trim() })));

/** The results in a sentence, each with a key, so "3x" in one text matches "three times" in the other. */
function resultsIn(sentence: string): { key: string; text: string }[] {
  if (!RESULT.test(sentence) && !sentence.match(TIMES)) return [];
  return [
    ...findClaims(sentence).filter((c) => c.kind === "percent").map((c) => ({ key: `%${c.key}`, text: c.text })),
    ...[...sentence.matchAll(TIMES)].map((m) => ({
      key: `x${m[1] ? toCount(m[1]) : { h: 0.5, d: 2, t: 3 }[m[2][0].toLowerCase()]}`, text: m[0],
    })),
  ];
}

/** The sample a sentence speaks of: in the sentence itself, or in one beside it that says what the figure rests on. */
function basis(all: string[], at: number) {
  const own = samples(all[at]);
  if (own.length > 0) return own;
  return [all[at + 1], all[at - 1]].filter((s) => s && BASIS.test(s) && resultsIn(s).length === 0).flatMap(samples);
}

export type Thin = { text: string; sample: string | null };

/**
 * `sample` is what the figure rests on when that is under five. It is null when the source gives no sample at all.
 * A result is fine when any source backs it with enough, or when the proposal itself says how small the sample was.
 */
export function thinEvidence(text: string, sources: string[]): Thin[] {
  const known = new Map<string, { count: number; text: string }[]>();
  for (const source of sources) {
    const all = sentences(source);
    all.forEach((sentence, at) => {
      if (GOAL.test(sentence)) return;
      for (const { key } of resultsIn(sentence)) known.set(key, [...(known.get(key) ?? []), ...basis(all, at)]);
    });
  }
  const thin = new Map<string, Thin>();
  const all = sentences(text);
  all.forEach((sentence, at) => {
    for (const { key, text: words } of resultsIn(sentence)) {
      const evidence = known.get(key);
      if (!evidence || thin.has(key) || evidence.some((s) => s.count >= ENOUGH)) continue;
      const said = basis(all, at).map((s) => s.count);
      if (evidence.length === 0) thin.set(key, { text: words, sample: null });
      else if (!evidence.some((s) => said.includes(s.count))) thin.set(key, { text: words, sample: evidence[0].text });
    }
  });
  return [...thin.values()];
}
