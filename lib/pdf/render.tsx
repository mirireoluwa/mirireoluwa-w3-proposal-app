import "server-only";
import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { SECTIONS, textBlocks } from "../proposal";
import { longDate, type ClientProposal } from "../share";
import { loadFonts, unprintable } from "./fonts";

export class PdfError extends Error {}

// Points, not pixels: a PDF page can't read the design tokens. Colours and proportions follow app/tokens.css.
const INK = "#0a0a0a", READ = "#3f3f45", LINE = "#d9d9d9", QUIET = "#b8b8b8", MINT = "#66ffa8";
const MARGIN = 48;
const s = StyleSheet.create({
  page: { paddingTop: MARGIN, paddingBottom: 64, fontFamily: ["Instrument Sans", "Public Sans"], fontSize: 10.5, lineHeight: 1.5, color: READ },
  cover: { marginTop: -MARGIN, marginBottom: 12, paddingHorizontal: MARGIN, paddingTop: 32, paddingBottom: 28, backgroundColor: INK, color: "#ffffff" },
  brand: { fontSize: 10, marginBottom: 36 },
  title: { fontFamily: ["Space Grotesk", "Public Sans"], fontSize: 32, lineHeight: 1.15 },
  facts: { flexDirection: "row", gap: 24, marginTop: 24 },
  fact: { flex: 1 },
  label: { fontSize: 8.5, color: QUIET },
  section: { gap: 8, marginHorizontal: MARGIN, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: LINE },
  last: { borderBottomWidth: 0 },
  heading: { width: 128, fontFamily: ["Space Grotesk", "Public Sans"], fontSize: 13, lineHeight: 1.3, color: INK },
  block: { flexDirection: "row", gap: 24 },
  text: { flex: 1, flexDirection: "row", gap: 8 },
  marked: { fontFamily: "Public Sans" },
  // Measured from the top: the library drops a repeated footer that is placed from the bottom.
  foot: { position: "absolute", left: MARGIN, right: MARGIN, top: 800, flexDirection: "row", justifyContent: "space-between", fontSize: 8.5 },
});

const LONG = /\S{56,}/gu;
/** A word with loose accents (ọ́) needs its letters and accents from one font, or the accent lands beside the letter.
    Something longer than a line, such as an address, is broken without adding a hyphen, which would change it. */
function Words({ children }: { children: string }) {
  const parts = children.normalize("NFC").replace(LONG, (w) => w.match(/.{1,45}/gu)!.join("\n")).split(/(\S*\p{M}\S*)/u);
  return parts.map((part, i) => (i % 2 ? <Text key={i} style={s.marked}>{part}</Text> : part));
}

/** The heading sits in the row of the first paragraph, so the two can't end up on different pages. */
function Section({ title, text, last }: { title: string; text: string; last: boolean }) {
  const rows = textBlocks(text).flatMap((b) => (b.list ? b.lines.map((line) => ({ bullet: true, line })) : [{ bullet: false, line: b.lines.join("\n") }]));
  return (
    // A short section moves to the next page whole.
    <View style={last ? [s.section, s.last] : s.section} wrap={text.length > 900}>
      {rows.map(({ bullet, line }, i) => (
        <View key={i} style={s.block} wrap={line.length > 900}>
          <Text style={s.heading}>{i === 0 ? title : ""}</Text>
          <View style={s.text}>{bullet && <Text>•</Text>}<Text style={{ flex: 1 }} orphans={2} widows={2}><Words>{line}</Words></Text></View>
        </View>
      ))}
    </View>
  );
}

function ProposalPdf({ proposal: p }: { proposal: ClientProposal }) {
  const title = `Proposal for ${p.company_name}`;
  return (
    <Document title={title} author="Koya Talent" language="en-GB">
      <Page size="A4" style={s.page}>
        <View style={s.cover}>
          <Text style={s.brand}><Text style={{ color: MINT }}>K</Text>  Koya Talent</Text>
          <Text style={s.title}><Words>{title}</Words></Text>
          <View style={s.facts}>
            {[["For", p.client_name], ["Prepared by", p.salesperson_name], ["Date", longDate(p.date_of_call)]].map(([label, value]) => (
              <View key={label} style={s.fact}><Text style={s.label}>{label}</Text><Text><Words>{value}</Words></Text></View>
            ))}
          </View>
        </View>
        {SECTIONS.map(({ key, title }, i) => <Section key={key} title={title} text={p.sections[key]} last={i === SECTIONS.length - 1} />)}
        <View style={s.foot} fixed>
          <Text style={{ width: 400 }}><Words>{title}</Words></Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

const everyWord = (p: ClientProposal) => [p.client_name, p.company_name, p.salesperson_name, ...Object.values(p.sections)].join(" ");

/** Says what the PDF can't show, or nothing when all is well. */
export function pdfProblem(proposal: ClientProposal): string | null {
  const bad = unprintable(everyWord(proposal));
  return bad.length === 0 ? null : `The PDF can't show ${bad.slice(0, 5).map((c) => `“${c}”`).join(", ")}. Take ${bad.length === 1 ? "it" : "them"} out first.`;
}

export async function renderPdf(proposal: ClientProposal): Promise<Buffer> {
  const problem = pdfProblem(proposal);
  if (problem) throw new PdfError(problem);
  loadFonts();
  const pdf = await renderToBuffer(<ProposalPdf proposal={proposal} />);
  if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new PdfError("The PDF came out damaged.");
  return pdf;
}

/** A file name that is safe on every system. */
export const pdfName = (company: string) => `Koya proposal - ${company.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} &().-]/gu, " ").replace(/\s+/g, " ").trim().replace(/^(.{1,80})(?=\s|$).*$/u, "$1") || "client"}.pdf`;
