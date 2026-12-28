import Link from "next/link";
import { LinkPending } from "./motion";

/** The colour block that opens a proposal. Its colour says whose turn it is (see lib/status.ts). */
export function ProposalHead({ title, about, id, current, tone, children }: {
  title: string; about: string; id: string | null; current: "notes" | "proposal"; tone: string; children: React.ReactNode;
}) {
  return (
    <>
      <div className="mast" data-tone={tone}>
        <span key={tone} className="mast-fill" />
        <div className="wrap">
          <h1 data-long={title.length > 32 || undefined}>{title}</h1>
          <p>{about}</p>
        </div>
      </div>
      <div className="mast-tabs" data-tone={tone}>
        <span key={tone} className="mast-fill" />
        <div className="wrap">
          <nav className="steps" aria-label="Proposal steps">
            {id ? (
              <>
                <Link href={`/proposals/${id}`} aria-current={current === "notes" ? "page" : undefined}>Notes<LinkPending /></Link>
                <Link href={`/proposals/${id}/proposal`} aria-current={current === "proposal" ? "page" : undefined}>Proposal<LinkPending /></Link>
              </>
            ) : <span>Notes</span>}
          </nav>
          <div className="mast-state">{children}</div>
        </div>
      </div>
    </>
  );
}
