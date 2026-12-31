import { expect, it } from "vitest";
import { SECTIONS, type Sections } from "@/lib/proposal";
import { editedByHand, writtenBy } from "@/lib/written-by";

const first = Object.fromEntries(SECTIONS.map((s) => [s.key, `Claude's ${s.key}`])) as Sections;
const draft = { kind: "draft", changed: null, sections: first };

it("says how much of the text a person changed", () => {
  expect(writtenBy(first, [draft])).toBe("Written by Claude, with no edits by hand.");
  expect(writtenBy({ ...first, pricing: "Mine" }, [draft])).toBe("Drafted by Claude, 1 section edited by hand.");
  expect(writtenBy({ ...first, pricing: "Mine", timeline: "Mine" }, [draft])).toBe("Drafted by Claude, 2 sections edited by hand.");
  expect(writtenBy(Object.fromEntries(SECTIONS.map((s) => [s.key, "Mine"])) as Sections, [draft])).toBe("Drafted by Claude, every section edited by hand.");
});
it("counts Claude's rewrites, and Claude's text put back, as Claude's", () => {
  const rewrite = { kind: "rewrite", changed: "pricing", sections: { ...first, pricing: "Claude's second", timeline: "Mine" } };
  expect(editedByHand(rewrite.sections, [draft, rewrite])).toEqual(["timeline"]);
  expect(editedByHand(first, [draft, rewrite])).toEqual([]);
});
