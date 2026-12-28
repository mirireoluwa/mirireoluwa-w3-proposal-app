import Link from "next/link";

export function ProposalSteps({ id, current }: { id: string; current: "notes" | "proposal" }) {
  return (
    <nav className="steps" aria-label="Proposal steps">
      <Link href={`/proposals/${id}`} aria-current={current === "notes" ? "page" : undefined}>Notes</Link>
      <Link href={`/proposals/${id}/proposal`} aria-current={current === "proposal" ? "page" : undefined}>Proposal</Link>
    </nav>
  );
}
