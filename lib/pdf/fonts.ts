import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Font } from "@react-pdf/renderer";
import { create, type Font as FontFile } from "fontkit";

// next.config.ts copies this folder to the server.
const file = (name: string) => join(process.cwd(), "lib/pdf/fonts", `${name}.ttf`);

let coverage: Set<number> | null = null;
/** Sets the fonts up once. Public Sans fills in what Instrument Sans lacks: ₦ and the dotted Yoruba letters. */
export function loadFonts() {
  if (coverage) return coverage;
  Font.register({ family: "Instrument Sans", src: file("InstrumentSans-Regular") });
  Font.register({ family: "Public Sans", src: file("PublicSans-Regular") });
  Font.register({ family: "Space Grotesk", src: file("SpaceGrotesk-Light") });
  Font.registerHyphenationCallback((word) => [word]);   // never split a word with a hyphen
  const bodyFonts = ["InstrumentSans-Regular", "PublicSans-Regular"].map((name) => create(readFileSync(file(name))) as FontFile);
  coverage = new Set(bodyFonts.flatMap((f) => f.characterSet));
  return coverage;
}

/** Characters the PDF has no letter shape for, such as emoji. They would print as blanks, so they are caught before review. */
export function unprintable(text: string): string[] {
  const known = loadFonts();
  return [...new Set(text.normalize("NFC").match(/[^\s\u200d\ufe0f]/gu) ?? [])].filter((c) => !known.has(c.codePointAt(0)!));
}
