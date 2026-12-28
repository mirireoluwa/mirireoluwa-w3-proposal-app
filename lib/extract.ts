import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import { cleanText } from "./proposal";

export const MAX_FILE = 4 * 1024 * 1024;
export const MAX_TEXT = 30_000;
export class MaterialError extends Error {}

/** Turns an uploaded file into plain text, or explains why it can't. Goes by the file's contents, not its name. */
export async function readFile(file: File): Promise<string> {
  if (file.size === 0) throw new MaterialError(`${file.name} is empty.`);
  if (file.size > MAX_FILE) throw new MaterialError(`${file.name} is over 4 MB. Paste the part that matters instead.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 5));

  if (head === "%PDF-") {
    try {
      const pdf = await getDocumentProxy(bytes);
      if (pdf.numPages > 60) throw new MaterialError(`${file.name} has ${pdf.numPages} pages. The limit is 60, so paste the part that matters instead.`);
      const { text } = await extractText(pdf, { mergePages: true });
      if (text.replace(/\s/g, "").length < 20) throw new MaterialError(`${file.name} has no readable text. It may be a scan, so paste the text instead.`);
      return text;
    } catch (error) {
      if (error instanceof MaterialError) throw error;
      if (error instanceof Error && error.name === "PasswordException") throw new MaterialError(`${file.name} is locked with a password. Upload an unlocked copy.`);
      throw new MaterialError(`${file.name} couldn't be opened. It may be damaged, so paste the text instead.`);
    }
  }
  if (head.startsWith("PK")) throw new MaterialError("Word files aren't supported yet. Save it as a PDF, or paste the text.");
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\u0000")) throw new Error("binary");
    return text;
  } catch {
    throw new MaterialError(`${file.name} isn't a PDF or a text file.`);
  }
}

export function checkText(raw: string): string {
  const text = cleanText(raw);
  if (!text) throw new MaterialError("There's no text to add.");
  if (text.length > MAX_TEXT) {
    throw new MaterialError(`That's ${text.length.toLocaleString("en-GB")} characters, and the limit is ${MAX_TEXT.toLocaleString("en-GB")}. Paste only the part that matters.`);
  }
  return text;
}
