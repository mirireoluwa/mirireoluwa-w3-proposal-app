import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Each new proposal gets its own address, so two of them can never share one form. */
export default function NewProposalPage() {
  redirect(`/proposals/new/${randomUUID()}`);
}
