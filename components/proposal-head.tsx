import Link from "next/link";

/** Company, the Notes and Proposal tabs, and where things stand. */
export function ProposalHead({ title, id, current, children }: { title: string; id: string | null; current: "notes" | "proposal"; children: React.ReactNode }) {
  return (
    <div className="head">
      <div className="head-row wrap">
        <h1>{title}</h1>
        {id && (
          <nav className="steps" aria-label="Proposal steps">
            <Link href={`/proposals/${id}`} aria-current={current === "notes" ? "page" : undefined}>Notes</Link>
            <Link href={`/proposals/${id}/proposal`} aria-current={current === "proposal" ? "page" : undefined}>Proposal</Link>
          </nav>
        )}
        <div className="head-state">{children}</div>
      </div>
    </div>
  );
}
