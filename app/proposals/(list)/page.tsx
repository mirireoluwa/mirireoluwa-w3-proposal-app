import type { Metadata } from "next";
import Link from "next/link";
import { LinkPending } from "@/components/motion";
import { StatusLabel } from "@/components/status-label";
import { requireMember } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import { STAGES, type Status } from "@/lib/status";

export const metadata: Metadata = { title: "Proposals" };

const LIMIT = 100;
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function ProposalsPage({ searchParams }: { searchParams: Promise<{ stage?: string | string[] }> }) {
  const member = await requireMember();
  const supabase = await createClient();
  const { stage: wanted } = await searchParams;
  const stage = STAGES.find((s) => s.key === wanted);
  const listed = supabase.from("proposals").select("id, company_name, client_name, estimated_pricing, status, updated_at");
  const [{ data, error }, ...counts] = await Promise.all([
    (stage ? listed.in("status", stage.statuses) : listed).order("updated_at", { ascending: false }).limit(LIMIT),
    ...STAGES.map((s) => supabase.from("proposals").select("id", { count: "exact", head: true }).in("status", s.statuses)),
  ]);
  const failed = error ?? counts.find((c) => c.error)?.error;
  if (failed || !data) throw new Error(`Listing proposals failed: ${failed?.code} ${failed?.message}`);
  const stages = STAGES.map((s, i) => ({ ...s, count: counts[i].count ?? 0 })).filter((s) => s.key !== "problem" || s.count > 0 || s === stage);
  const total = counts.reduce((sum, c) => sum + (c.count ?? 0), 0);
  const canWrite = member.role !== "approver";

  return (
    <>
      <div className="wrap page-head">
        <h1>Proposals</h1>
        {canWrite && total > 0 && <Link className="button" href="/proposals/new" prefetch={false}>New proposal</Link>}
      </div>
      {total > 0 && (
        <nav className="stages enter" aria-label="Filter by stage">
          {stages.map((s) => (
            <Link key={s.key} href={s.key === stage?.key ? "/proposals" : `/proposals?stage=${s.key}`} data-tone={s.tone} aria-current={s.key === stage?.key || undefined}>
              <strong>{s.count}</strong><span>{s.label}</span><LinkPending />
            </Link>
          ))}
        </nav>
      )}
      <div className="wrap work">
      {stage && <p className="filter">Showing {stage.label.toLowerCase()}. <Link href="/proposals">Show all {total}</Link></p>}
      {stage && data.length === 0 ? <div className="empty"><h2>Nothing here right now</h2></div> : data.length === 0 ? (
        <div className="empty">
          <h2>{canWrite ? "No proposals yet" : "Nothing to review"}</h2>
          <p>{canWrite ? "Start with the notes from your last client call." : "Proposals appear here once a salesperson submits them."}</p>
          {canWrite && <Link className="button" href="/proposals/new" prefetch={false}>New proposal</Link>}
        </div>
      ) : (
        <>
        <div className="rows-head" aria-hidden="true"><span>Client</span><span>Price</span><span>Status</span><span>Updated</span></div>
        <ul key={stage?.key} className="rows proposals enter">
          {data.map((p) => (
            <li key={p.id}>
              <Link href={`/proposals/${p.id}`}>
                <span className="row-main">
                  <strong>{p.company_name || "Company not entered"}</strong>
                  <span>{p.client_name || "Client not entered"}</span>
                </span>
                <span className="row-price">{p.estimated_pricing}</span>
                <StatusLabel status={p.status as Status} />
                <time dateTime={p.updated_at}>{when.format(new Date(p.updated_at))}</time>
                <LinkPending />
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
      {data.length === LIMIT && <p className="note">Showing the {LIMIT} most recent proposals.</p>}
      </div>
    </>
  );
}
