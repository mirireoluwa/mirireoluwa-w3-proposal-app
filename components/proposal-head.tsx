import Link from "next/link";
import type { Intake } from "@/lib/intake";
import { Icon, type IconName } from "./icon";
import { LinkPending } from "./motion";

const longDate = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  return iso && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(date) : "";
};

/** The colour block that opens a proposal. Its colour says whose turn it is (see lib/status.ts). */
export function ProposalHead({ about, id, current, tone, intake, children }: {
  about: string; id: string | null; current: "notes" | "proposal"; tone: string; intake: Intake; children: React.ReactNode;
}) {
  const title = intake.company_name.trim() || (id ? "Company not entered" : "New proposal");
  const facts: [IconName, string, string][] = [
    ["tag", "Price", intake.estimated_pricing.trim()],
    ["clock", "Timeline", intake.proposed_timeline.trim()],
    ["calendar", "Call", longDate(intake.date_of_call)],
  ];
  return (
    <>
      <div className="mast" data-tone={tone}>
        <span key={tone} className="mast-fill" />
        <div className="wrap">
          <div className="mast-name">
            <h1 data-long={title.length > 32 || undefined}>{title}</h1>
            <p>{about}</p>
          </div>
          <dl className="mast-facts">
            {facts.map(([icon, label, value]) => (
              <div key={label}><dt><Icon name={icon} />{label}</dt><dd title={value || undefined}>{value || "Not set"}</dd></div>
            ))}
          </dl>
        </div>
      </div>
      <div className="mast-tabs" data-tone={tone}>
        <span key={tone} className="mast-fill" />
        <div className="wrap">
          <nav className="steps" aria-label="Proposal steps">
            {id ? (
              <>
                <Link href={`/proposals/${id}`} aria-current={current === "notes" ? "page" : undefined}><Icon name="pencil" />Notes<LinkPending /></Link>
                <Link href={`/proposals/${id}/proposal`} aria-current={current === "proposal" ? "page" : undefined}><Icon name="file" />Proposal<LinkPending /></Link>
              </>
            ) : <span><Icon name="pencil" />Notes</span>}
          </nav>
          <div className="mast-state">{children}</div>
        </div>
      </div>
    </>
  );
}
