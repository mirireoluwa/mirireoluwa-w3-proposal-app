import Link from "next/link";

/** The colour block that opens a proposal. Its colour says whose turn it is (see lib/status.ts). */
export function ProposalHead({ title, about, id, current, tone, children }: {
  title: string; about: string; id: string | null; current: "notes" | "proposal"; tone: string; children: React.ReactNode;
}) {
  return (
    <>
      <div className="mast" data-tone={tone}>
        <div className="wrap">
          <h1 data-long={title.length > 32 || undefined}>{title}</h1>
          <p>{about}</p>
        </div>
      </div>
      <div className="mast-tabs" data-tone={tone}>
        <div className="wrap">
          <nav className="steps" aria-label="Proposal steps">
            {id ? (
              <>
                <Link href={`/proposals/${id}`} aria-current={current === "notes" ? "page" : undefined}>Notes</Link>
                <Link href={`/proposals/${id}/proposal`} aria-current={current === "proposal" ? "page" : undefined}>Proposal</Link>
              </>
            ) : <span>Notes</span>}
          </nav>
          <div className="mast-state">{children}</div>
        </div>
      </div>
    </>
  );
}
