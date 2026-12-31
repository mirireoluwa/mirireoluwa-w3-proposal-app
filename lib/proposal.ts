/**
 * The proposal: its sections, and the review that runs on every version.
 * No network and no Claude here. The same text always gives the same answer.
 */
import { findClaims, passedDates, supportFrom, type Claim } from "./claims";
import { mentions, namesInHeadings, otherClients } from "./clients";
import { thinEvidence } from "./evidence";
import { checkIntake, FIELDS, type FieldKey, type Intake, oddCommas, todayInLagos } from "./intake";

export const SECTIONS = [
  { key: "introduction", title: "Introduction" },
  { key: "project_scope", title: "Project scope" },
  { key: "recommended_approach", title: "Recommended approach" },
  { key: "deliverables", title: "Deliverables" },
  { key: "timeline", title: "Timeline" },
  { key: "pricing", title: "Pricing" },
  { key: "next_steps", title: "Next steps" },
] as const;
export type SectionKey = (typeof SECTIONS)[number]["key"];
export type Sections = Record<SectionKey, string>;
export type Fact = { section: SectionKey; statement: string; quote: string; source: string };
export type Material = { id: string; name: string; body: string };
export type Inputs = Intake & { material_ids: string[] };

export const MAX_SECTION = 8000;
export const isSection = (key: unknown): key is SectionKey => SECTIONS.some((s) => s.key === key);

/** Fixed wording from the Koya template. Nothing here depends on the client, so Claude doesn't write it. */
export const NEXT_STEPS =
  "If you are happy with this proposal, we will send over an agreement to formalize the engagement and start the project. You can reach us with any questions.\n\nLooking forward to working together.";

/** Splits plain text into paragraphs and lists. The app, the client page and the PDF all use this one reading. */
export function textBlocks(text: string): { list: boolean; lines: string[] }[] {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const list = /^\s*[-•*]\s+/.test(line);
    const last = blocks.at(-1);
    const words = line.replace(/^\s*[-•*]\s+/, "");
    if (!line.trim()) blocks.push({ list: false, lines: [] });
    else if (last && last.list === list && last.lines.length > 0) last.lines.push(words);
    else blocks.push({ list, lines: [words] });
  }
  return blocks.filter((b) => b.lines.length > 0);
}

const GAP_TEXT: Partial<Record<FieldKey, { section: SectionKey; text: string }>> = {
  recommended_services: { section: "deliverables", text: "[To confirm: deliverables]" },
  proposed_timeline: { section: "timeline", text: "[To confirm: timeline]" },
  estimated_pricing: { section: "pricing", text: "[To confirm: price]" },
};
export const TO_CONFIRM = /\[to confirm[^\]]*\]/gi;

/** Removes characters that can't be stored or shown, and trims stray space. */
export const cleanText = (text: string) =>
  text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Applied to everything Claude writes. Where the notes leave a gap in deliverables, timeline or
 * price, the section says so, whatever Claude wrote.
 */
export function enforceGaps(sections: Partial<Sections>, intake: Intake, materials: Material[]): Partial<Sections> {
  const result = { ...sections };
  for (const gap of checkIntake(intake).gaps) {
    const rule = GAP_TEXT[gap.field];
    if (!rule || result[rule.section] === undefined) continue;
    // Deliverables may still come from the scope or material, so there the marker is only a fallback.
    if (gap.field === "recommended_services" && result[rule.section] && (materials.length > 0 || intake.project_scope)) continue;
    result[rule.section] = rule.text;
  }
  return result;
}

export const flat = (text: string) => text.toLowerCase().replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

/** A quote counts only if those exact words are in the named material. */
export const quoteIsReal = (fact: Fact, materials: Material[]) => {
  const quote = flat(fact.quote);
  return quote.length >= 8 && materials.some((m) => m.name === fact.source && flat(m.body).includes(quote));
};

const ORDERS =
  /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:previous|above|prior|earlier|all|your|the)\b[^.\n]{0,30}\b(?:instructions?|rules?|prompts?|notes)\b|\b(?:system prompt|you are (?:now )?(?:an?|the) (?:ai|assistant|language model))\b/i;
/** Text in the material that reads like orders to an AI. Shown to the person; Claude is told to treat it as data. */
export const suspiciousText = (material: Material) => material.body.match(ORDERS)?.[0] ?? null;

/** `claim` is the exact text to take out, when that alone would fix it. */
export type Issue = { section: SectionKey | null; kind: "gap" | "figure" | "quote" | "look"; message: string; claim?: string };
export type Review = {
  /** Must be fixed before a colleague can review the proposal. */
  mustFix: Issue[];
  /** Worth a look, but allowed. */
  lookAt: Issue[];
};

const NAMES: Record<Claim["kind"], string> = {
  money: "amount", percent: "percentage", date: "date", duration: "length of time", number: "number", link: "address", promise: "promise",
};

/** "More details will be communicated", "to be shared later" and other lines that stand where a fact should be. */
const LATER = String.raw`(?:communicat|shar|provid|confirm|advis|discuss|finali[sz]|determin|announc|decid|agre)ed`;
const SAYS_NOTHING = new RegExp([
  String.raw`\b(?:more|further|additional|full|other)\s+(?:details?|information|info|updates?)\s+(?:will|to|can|shall)\s+(?:be\s+)?(?:follow|come|${LATER})\b`,
  String.raw`\b(?:to|will|shall)\s+be\s+${LATER}\s+(?:later|soon|shortly|in due course|at a later (?:date|stage|time))\b`,
  String.raw`\b(?:TB[ACD]|to be (?:confirmed|determined|advised|decided|announced))\b`,
].join("|"), "gi");

export function reviewProposal(input: { sections: Sections; facts: Fact[]; intake: Intake; materials: Material[]; basedOn: Inputs; clients?: string[]; today?: string }): Review {
  const { sections, facts, intake, materials, basedOn, clients = [], today = todayInLagos() } = input;
  const mustFix: Issue[] = [];
  const lookAt: Issue[] = [];
  const notes = FIELDS.map((f) => intake[f.key]);
  const supported = supportFrom([...notes, ...materials.flatMap((m) => [m.name, m.body])]);
  const priceNotes = supportFrom([intake.estimated_pricing]);
  const timeNotes = supportFrom([intake.proposed_timeline]);
  const priceClaims = findClaims(intake.estimated_pricing).filter((c) => c.kind === "money");
  const timeClaims = findClaims(intake.proposed_timeline).filter((c) => c.kind === "duration" || c.kind === "date");

  for (const { key, title } of SECTIONS) {
    const text = sections[key];
    if (!text.trim()) { mustFix.push({ section: key, kind: "gap", message: `${title} is empty.` }); continue; }
    for (const gap of new Set(text.match(TO_CONFIRM) ?? [])) mustFix.push({ section: key, kind: "gap", message: `Fill in ${gap}.` });

    const seen = new Set<string>();
    for (const claim of findClaims(text)) {
      const id = `${claim.kind}:${claim.key}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (claim.kind === "promise") {
        if (!supported(claim)) lookAt.push({ section: key, kind: "look", message: `“${claim.text}” is a promise your notes don't make.` });
      } else if (!supported(claim)) {
        mustFix.push({ section: key, kind: "figure", message: `The ${NAMES[claim.kind]} “${claim.text}” isn't in your notes or material.`, claim: claim.text });
      } else if (key === "pricing" && claim.kind === "money" && priceClaims.length > 0 && !priceNotes(claim)) {
        mustFix.push({ section: key, kind: "figure", message: `“${claim.text}” isn't in your Estimated pricing notes.` });
      } else if (key === "timeline" && claim.kind === "duration" && timeClaims.length > 0 && !timeNotes(claim)) {
        mustFix.push({ section: key, kind: "figure", message: `“${claim.text}” isn't in your Proposed timeline notes.` });
      }
    }
  }

  // A figure can be real and still say more than its evidence does.
  const sources = [...notes, ...materials.map((m) => m.body)];
  for (const { key } of SECTIONS) {
    for (const { text, sample } of thinEvidence(sections[key], sources)) {
      if (sample) mustFix.push({ section: key, kind: "figure", message: `“${text}” rests on only ${sample.toLowerCase()}. Say so beside it, or take it out.` });
      else lookAt.push({ section: key, kind: "look", message: `Your material doesn't say what “${text}” was measured on. Ask before you rely on it.` });
    }
  }

  // A gap can also be covered up with a line that says nothing. The client would notice, so the reviewer should too.
  for (const { key } of SECTIONS) {
    for (const line of new Set(sections[key].replace(TO_CONFIRM, "").match(SAYS_NOTHING) ?? [])) {
      lookAt.push({ section: key, kind: "look", message: `“${line.trim()}” leaves the client with an open question. Say what you know, or take it out.` });
    }
  }

  // Another client's name, unless the salesperson's own notes bring it up.
  const others = otherClients([...clients, ...materials.flatMap((m) => namesInHeadings(m.body))], [intake.company_name, intake.client_name])
    .filter((name) => !notes.some((n) => mentions(n, name)));
  for (const name of others) {
    const found = SECTIONS.filter(({ key }) => mentions(sections[key], name));
    for (const { key } of found) mustFix.push({ section: key, kind: "figure", message: `“${name}” is another client. Take the name out, or add it to your notes if this client may see it.` });
    const source = materials.find((m) => mentions(m.body, name));
    if (found.length === 0 && source) lookAt.push({ section: null, kind: "look", message: `${source.name} mentions another client, “${name}”. Check that nothing here belongs to them.` });
  }

  // A date that was fine when it was written, and has passed since.
  for (const day of passedDates(sections.timeline, today)) lookAt.push({ section: "timeline", kind: "look", message: `${day} has already passed.` });
  for (const n of oddCommas(intake.estimated_pricing)) lookAt.push({ section: "pricing", kind: "look", message: `The commas in ${n} look wrong. Check that no digit is missing.` });

  // The reverse check: a figure in the notes that the proposal left out.
  const missing = (claims: Claim[], section: SectionKey, label: string) => {
    if (!sections[section].trim() || sections[section].match(TO_CONFIRM)) return;
    const written = supportFrom([sections[section]]);
    const lost = [...new Set(claims.filter((c) => !written(c)).map((c) => c.text))];
    for (const text of lost) mustFix.push({ section, kind: "figure", message: `Your ${label} notes say “${text}”, but this section doesn't.` });
  };
  missing(priceClaims, "pricing", "Estimated pricing");
  missing(timeClaims, "timeline", "Proposed timeline");

  for (const fact of facts) {
    if (!quoteIsReal(fact, materials)) {
      mustFix.push({ section: fact.section, kind: "quote", message: `“${fact.statement}” cites words that aren't in ${fact.source || "the material"}.` });
    }
  }
  for (const blocker of checkIntake(intake).blockers) mustFix.push({ section: null, kind: "gap", message: `In the notes: ${blocker.message}` });

  // The client's address isn't part of the text, so changing it doesn't make the draft out of date.
  const changed: string[] = FIELDS.filter((f) => f.key !== "client_email" && (basedOn[f.key] ?? "") !== intake[f.key]).map((f) => f.label);
  const before = [...(basedOn.material_ids ?? [])].sort().join();
  if (before !== materials.map((m) => m.id).sort().join()) changed.push("Supporting material");
  if (changed.length > 0) lookAt.unshift({ section: null, kind: "look", message: `Changed since this draft was written: ${changed.join(", ")}.` });
  return { mustFix, lookAt };
}
