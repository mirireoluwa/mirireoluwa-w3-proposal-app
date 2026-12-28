import type { Metadata } from "next";
import Link from "next/link";
import { StatusLabel } from "@/components/status-label";
import { requireMember } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import type { Status } from "@/lib/status";

export const metadata: Metadata = { title: "Proposals" };

const LIMIT = 100;
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function ProposalsPage() {
  const member = await requireMember();
  const supabase = await createClient();
  const { data, error } = await supabase.from("proposals")
    .select("id, company_name, client_name, estimated_pricing, status, updated_at")
    .order("updated_at", { ascending: false }).limit(LIMIT);
  if (error) throw new Error(`Listing proposals failed: ${error.code} ${error.message}`);
  const canWrite = member.role !== "approver";

  return (
    <div className="wrap list-page">
      <div className="page-head">
        <h1>Proposals</h1>
        {canWrite && data.length > 0 && <Link className="button" href="/proposals/new" prefetch={false}>New proposal</Link>}
      </div>
      {data.length === 0 ? (
        <div className="empty">
          <h2>{canWrite ? "No proposals yet" : "Nothing to review"}</h2>
          <p>{canWrite ? "Start with the notes from your last client call." : "Proposals appear here once a salesperson submits them."}</p>
          {canWrite && <Link className="button" href="/proposals/new" prefetch={false}>New proposal</Link>}
        </div>
      ) : (
        <>
        <div className="rows-head" aria-hidden="true"><span>Client</span><span>Price</span><span>Status</span><span>Updated</span></div>
        <ul className="rows proposals">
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
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
      {data.length === LIMIT && <p className="note">Showing the {LIMIT} most recent proposals.</p>}
    </div>
  );
}
