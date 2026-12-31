import { strFromU8, unzipSync } from "fflate";

const MAX_XML = 20 * 1024 * 1024;
export class NotWord extends Error {}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : NaN;
  if (!Number.isNaN(code)) return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  return ENTITIES[name] ?? all;
});

/** The text of a Word file, one line per paragraph and " | " between table cells. Text deleted with tracked changes is left out. */
export function docxText(bytes: Uint8Array): string {
  // A small file can unpack to gigabytes, so only the main text is opened, and only if it says it is a sensible size.
  const parts = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" && f.originalSize <= MAX_XML });
  const xml = parts["word/document.xml"];
  if (!xml) throw new NotWord();
  let text = "";
  let cell = false;
  for (const m of strFromU8(xml).matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>|<\/w:(p|tc|tr)>|<w:(tc)[\s>]/g)) {
    if (m[1] !== undefined) text += decode(m[1]);
    else if (m[2]) text += m[2] === "tab" ? " " : "\n";
    else if (m[4]) cell = true;
    else if (m[3] === "p") text += cell ? " " : "\n";
    else if (m[3] === "tc") { cell = false; text += "| "; }
    else text += "\n";
  }
  return text;
}
