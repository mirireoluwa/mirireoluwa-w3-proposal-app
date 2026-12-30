import type { Metadata } from "next";
import { after } from "next/server";
import { Icon } from "@/components/icon";
import { ProposalText } from "@/components/proposal-text";
import { SECTIONS } from "@/lib/proposal";
import { longDate, openShare, reportClientProblem } from "@/lib/share";

// The same title for every link, so a preview in a chat doesn't name the client.
export const metadata: Metadata = { title: { absolute: "Proposal from Koya Talent" } };

/** What the client opens. No sign-in, nothing to click but the PDF. */
export default async function ClientPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const proposal = await openShare(token).catch((error) => {
    after(() => reportClientProblem(token, "page", error));
    throw error;
  });
  const brand = <p className="client-brand"><span className="logo" aria-hidden="true">K</span>Koya Talent</p>;
  if (!proposal) {
    return (
      <main className="client-closed">
        {brand}
        <h1>This link isn&apos;t open any more</h1>
        <p>Ask the person who sent it for a new one.</p>
      </main>
    );
  }
  const facts = [["For", proposal.client_name], ["Prepared by", proposal.salesperson_name], ["Date", longDate(proposal.date_of_call)]];
  return (
    <main className="client">
      <header className="client-cover">
        <div className="client-top">{brand}<a className="button" href={`/p/${token}/pdf`}><Icon name="download" />Download PDF</a></div>
        <h1>Proposal for {proposal.company_name}</h1>
        <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </header>
      <article className="client-body">
        {SECTIONS.map(({ key, title }) => (
          <section key={key} aria-labelledby={key}>
            <h2 id={key}>{title}</h2>
            <ProposalText text={proposal.sections[key]} />
          </section>
        ))}
      </article>
    </main>
  );
}
