import type { Sections } from "@/lib/proposal";
import type { Status } from "@/lib/status";

export type ReviewStep = { id: number; version: number; action: "submitted" | "withdrawn" | "changes_requested" | "approved" | "reopened"; comment: string; by: string; when: string };
export type Asked = { by: string; comment: string; notes: Partial<Sections>; changed: string[] };

const DID: Record<ReviewStep["action"], string> = {
  submitted: "Submitted", withdrawn: "Taken back", changes_requested: "Changes requested", approved: "Approved", reopened: "Reopened",
};

/** Where the review stands, what was asked for, and every step so far. */
export function ReviewPanel({ status, steps, asked, deciding }: { status: Status; steps: ReviewStep[]; asked: Asked | null; deciding: boolean }) {
  if (steps.length === 0) return null;
  const [latest] = steps;
  const count = asked ? Object.keys(asked.notes).length : 0;
  const now = status === "in_review" ? { tone: "lavender", title: deciding ? "Waiting for you" : "With a colleague" }
    : status === "changes_requested" ? { tone: "yellow", title: "Changes requested" }
    : latest.action === "approved" ? { tone: "mint", title: "Approved" } : { tone: undefined, title: "Review" };
  return (
    <section className="panel" data-tone={now.tone} aria-labelledby="review-title">
      <h2 id="review-title">{now.title}</h2>
      <p className="note">{DID[latest.action] === now.title ? "By" : `${DID[latest.action]} by`} {latest.by}, {latest.when}</p>
      {asked && latest.action !== "approved" && (
        <>
          {asked.comment && <blockquote>{asked.comment}</blockquote>}
          {count > 0 && <p>{count === 1 ? "1 note beside its section." : `${count} notes beside their sections.`}</p>}
          {status === "in_review" && <p>{asked.changed.length > 0 ? `Changed since then: ${asked.changed.join(", ")}.` : "The text hasn't changed since then."}</p>}
        </>
      )}
      {steps.length > 1 && (
        <details>
          <summary>All steps ({steps.length})</summary>
          <ul className="history">
            {steps.map((s) => <li key={s.id}><span>{DID[s.action]}, version {s.version}<br /><time>{s.when}, by {s.by}</time>{s.comment && <><br />“{s.comment}”</>}</span></li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
