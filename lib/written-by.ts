import { SECTIONS, type SectionKey, type Sections } from "./proposal";

/** A version Claude made: a whole draft, or one section rewritten, with the rest carried over from before. */
export type ClaudeStep = { kind: string; changed: string | null; sections: Sections };

/**
 * Sections whose words Claude never wrote as they stand. It compares the text, not the clicks,
 * so putting Claude's own text back doesn't count as an edit.
 */
export function editedByHand(now: Sections, claude: ClaudeStep[]): SectionKey[] {
  return SECTIONS.map((s) => s.key).filter((key) => !claude.some((v) => (v.kind === "draft" || v.changed === key) && v.sections[key] === now[key]));
}

export function writtenBy(now: Sections, claude: ClaudeStep[]): string {
  const edited = editedByHand(now, claude).length;
  if (edited === 0) return "Written by Claude, with no edits by hand.";
  return `Drafted by Claude, ${edited === SECTIONS.length ? "every section" : edited === 1 ? "1 section" : `${edited} sections`} edited by hand.`;
}
