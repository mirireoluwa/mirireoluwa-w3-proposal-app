import { after } from "next/server";
import { pdfName, renderPdf } from "@/lib/pdf/render";
import { openShare, reportClientProblem } from "@/lib/share";
import { log } from "@/lib/log";

/** The PDF is made from the approved text each time, so it can never differ from the page. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const started = Date.now();
  try {
    const proposal = await openShare(token);
    if (!proposal) return new Response("This link isn't open any more. Ask the person who sent it for a new one.", { status: 404 });
    const pdf = await renderPdf(proposal);
    log.info("pdf.made", { bytes: pdf.length, ms: Date.now() - started });
    const name = pdfName(proposal.company_name);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      },
    });
  } catch (error) {
    after(() => reportClientProblem(token, "pdf", error));
    return new Response("The PDF couldn't be made just now. Go back and try again, or read the proposal on the page.", { status: 500 });
  }
}
