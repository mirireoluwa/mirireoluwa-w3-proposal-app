import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import { docxText, NotWord } from "./docx";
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
  if (head.startsWith("PK")) {
    try {
      const text = docxText(bytes);
      if (text.replace(/\s/g, "").length < 20) throw new MaterialError(`${file.name} has no readable text. If it's a picture of a page, paste the text instead.`);
      return text;
    } catch (error) {
      if (error instanceof MaterialError) throw error;
      if (error instanceof NotWord) throw new MaterialError(`${file.name} isn't a Word document. Save it as a PDF, or paste the text.`);
      throw new MaterialError(`${file.name} couldn't be opened. It may be damaged, so paste the text instead.`);
    }
  }
  // The older .doc format, and Word files locked with a password.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new MaterialError(`${file.name} is an older or locked Word file. Save it as .docx or PDF without a password.`);
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\u0000")) throw new Error("binary");
    return text;
  } catch {
    throw new MaterialError(`${file.name} isn't a PDF, Word or text file.`);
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

/** What a person uploaded or pasted, as a name and plain text. */
export async function readUpload(request: Request): Promise<{ name: string; text: string }> {
  const form = await request.formData().catch(() => { throw new MaterialError("That upload didn't arrive in one piece. Try again."); });
  const file = form.get("file");
  const isFile = file instanceof File && file.name !== "";
  const text = checkText(isFile ? await readFile(file) : String(form.get("text") ?? ""));
  const name = cleanText(isFile ? file.name : String(form.get("name") ?? "")).replace(/\s+/g, " ").slice(0, 160) || "Pasted notes";
  return { name, text };
}
