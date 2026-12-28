import { describe, expect, it, vi } from "vitest";
import { getDocumentProxy, extractText } from "unpdf";
import { pdfName, pdfProblem, renderPdf } from "@/lib/pdf/render";
import { NEXT_STEPS, textBlocks } from "@/lib/proposal";
vi.mock("server-only", () => ({}));

const proposal = (more = {}, sections = {}) => ({
  client_name: "Adébáyọ̀ Ọláṣẹ́", company_name: "BrightPath Logistics", salesperson_name: "Tunde Bello", date_of_call: "2026-12-22",
  sections: { introduction: "Hello.", project_scope: "Scope.", recommended_approach: "Approach.", deliverables: "- One\n- Two", timeline: "6 weeks.", pricing: "₦4,500,000.", next_steps: NEXT_STEPS, ...sections }, ...more,
});
const read = async (pdf: Buffer) => { const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true }); return { text: text.replace(/\s+/g, " "), totalPages }; };

describe("the PDF", () => {
  it("holds every section, the naira sign and Yoruba names", async () => {
    const { text, totalPages } = await read(await renderPdf(proposal()));
    expect(totalPages).toBe(1);
    for (const part of ["Proposal for BrightPath Logistics", "22 December 2026", "₦4,500,000.", "One", "Next steps", "1 of 1"]) expect(text).toContain(part);
    expect(text.normalize("NFD")).toContain("ọ".normalize("NFD"));
  });
  it("runs over many pages without losing the end", async () => {
    const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} about the depots and what the team does there every day of the week.`).join("\n\n");
    const { text, totalPages } = await read(await renderPdf(proposal({}, { project_scope: long, recommended_approach: long })));
    expect(totalPages).toBeGreaterThan(3);
    expect(text).toContain("Paragraph 59");
    expect(text).toContain("Looking forward to working together.");
    expect(text).toContain(`${totalPages} of ${totalPages}`);
  });
  it("says which characters it can't show, instead of leaving blanks", async () => {
    expect(pdfProblem(proposal())).toBeNull();
    expect(pdfProblem(proposal({}, { pricing: "Great 🚀 price" }))).toBe("The PDF can't show “🚀”. Take it out first.");
    await expect(renderPdf(proposal({ company_name: "速達" }))).rejects.toThrow("can't show");
  });
  it("gets a safe file name", () => {
    expect(pdfName("Bright/Path: \"Lagos\"\n..")).toBe("Koya proposal - Bright Path Lagos ...pdf");
    expect(pdfName("///")).toBe("Koya proposal - client.pdf");
  });
});

it("reads paragraphs and lists the same way everywhere", () => {
  expect(textBlocks("Intro\n- a\n• b\n\nEnd\nmore")).toEqual([{ list: false, lines: ["Intro"] }, { list: true, lines: ["a", "b"] }, { list: false, lines: ["End", "more"] }]);
});
