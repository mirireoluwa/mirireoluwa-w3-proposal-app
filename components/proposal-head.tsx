import type { Intake } from "@/lib/intake";
import { TopBar } from "./top-bar";

const longDate = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  return iso && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(date) : "";
};

/** The top bar of one proposal: its two views, and the facts that matter most. */
export function ProposalHead({ about, id, current, intake, children }: {
  about: string; id: string | null; current: "notes" | "proposal"; intake: Intake; children: React.ReactNode;
}) {
  const views = [{ href: id ? `/proposals/${id}` : "#", label: "Notes", icon: "pencil" as const, current: current === "notes" }];
  return (
    <TopBar back crumb={about || "Proposal"} title={intake.company_name.trim() || (id ? "Company not entered" : "New proposal")}
      viewsLabel="Proposal steps" side={<div className="topbar-side">{children}</div>}
      views={id ? [...views, { href: `/proposals/${id}/proposal`, label: "Proposal", icon: "file", current: current === "proposal" }] : views}
      facts={[["Price", intake.estimated_pricing.trim()], ["Timeline", intake.proposed_timeline.trim()], ["Call", longDate(intake.date_of_call)]]} />
  );
}
