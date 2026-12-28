import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { LinkPending } from "@/components/motion";
import { StatusLabel } from "@/components/status-label";
import { todayInLagos } from "@/lib/intake";
import { requireMember, type Role } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import { STAGES, type Status } from "@/lib/status";

export const metadata: Metadata = { title: "Proposals" };

const LIMIT = 100;
const ABOUT: Record<Role, string> = {
  salesperson: "Every proposal you've started, and whose turn it is.",
  approver: "Proposals your team has sent for a second pair of eyes.",
  admin: "Every proposal the team has started, and whose turn it is.",
};
const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" });
const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });

function when(iso: string, now: Date) {
  const date = new Date(iso);
  const on = todayInLagos(date);
  if (on === todayInLagos(now)) return `Today, ${time.format(date)}`;
  if (on === todayInLagos(new Date(now.getTime() - 86_400_000))) return `Yesterday, ${time.format(date)}`;
  return day.format(date);
}

/** Letters, numbers and a few name marks only, so a search can never change the query around it. */
const cleanSearch = (value: unknown) =>
  typeof value === "string" ? value.replace(/[^\p{L}\p{M}\p{N}\s&'’.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "";

type Search = Promise<{ stage?: string | string[]; q?: string | string[] }>;

export default async function ProposalsPage({ searchParams }: { searchParams: Search }) {
  const member = await requireMember();
  const supabase = await createClient();
  const params = await searchParams;
  const stage = STAGES.find((s) => s.key === params.stage);
  const q = cleanSearch(params.q);
  let listed = supabase.from("proposals").select("id, company_name, client_name, estimated_pricing, status, updated_at");
  if (stage) listed = listed.in("status", stage.statuses);
  if (q) listed = listed.or(`company_name.ilike."%${q}%",client_name.ilike."%${q}%"`);
  const [{ data, error }, ...counts] = await Promise.all([
    listed.order("updated_at", { ascending: false }).limit(LIMIT),
    ...STAGES.map((s) => supabase.from("proposals").select("id", { count: "exact", head: true }).in("status", s.statuses)),
  ]);
  const failed = error ?? counts.find((c) => c.error)?.error;
  if (failed || !data) throw new Error(`Listing proposals failed: ${failed?.code} ${failed?.message}`);
  const stages = STAGES.map((s, i) => ({ ...s, count: counts[i].count ?? 0 })).filter((s) => s.key !== "problem" || s.count > 0 || s.key === stage?.key);
  const total = counts.reduce((sum, c) => sum + (c.count ?? 0), 0);
  const canWrite = member.role !== "approver";
  const now = new Date();

  return (
    <>
      <div className="wrap page-head">
        <div>
          <h1>Proposals</h1>
          <p>{ABOUT[member.role]}</p>
        </div>
        {canWrite && total > 0 && <Link className="button" href="/proposals/new" prefetch={false}><Icon name="plus" />New proposal</Link>}
      </div>
      {total > 0 && (
        <nav className="stages enter" aria-label="Filter by stage">
          {stages.map((s) => (
            <Link key={s.key} href={s.key === stage?.key ? "/proposals" : `/proposals?stage=${s.key}`} data-tone={s.tone} aria-current={s.key === stage?.key || undefined}>
              <strong>{s.count}</strong><Icon name={s.icon} />
              <span><b>{s.label}</b><small>{s.about}</small></span><LinkPending />
            </Link>
          ))}
        </nav>
      )}
      <div className="wrap work">
        {total === 0 ? (
          <div className="empty">
            <h2>{canWrite ? "Your first proposal starts with a call" : "Nothing to review yet"}</h2>
            <p>{canWrite ? "Add the notes from your last client call and Claude will write the first draft." : "Proposals appear here once a salesperson submits them."}</p>
            {canWrite && <Link className="button" href="/proposals/new" prefetch={false}><Icon name="plus" />New proposal</Link>}
          </div>
        ) : (
          <>
            <div className="tools">
              <Form action="/proposals" className="search" role="search">
                {stage && <input type="hidden" name="stage" value={stage.key} />}
                <label className="visually-hidden" htmlFor="q">Search by company or client</label>
                <Icon name="search" />
                <input key={q} id="q" name="q" type="search" placeholder="Company or client" defaultValue={q} maxLength={80} />
                <button className="button">Search</button>
              </Form>
              {(stage || q) && (
                <p>Showing {stage ? stage.label.toLowerCase() : "all stages"}{q && ` matching “${q}”`}. <Link href="/proposals">Show all {total}</Link></p>
              )}
            </div>
            {data.length === 0 ? (
              <div className="empty">
                <h2>{q ? "No match" : "All clear"}</h2>
                <p>{q ? "Try part of the company or client name." : stage?.empty}</p>
              </div>
            ) : (
              <>
                <div className="rows-head" aria-hidden="true"><span>Client</span><span>Price</span><span>Status</span><span>Last change</span></div>
                <ul key={`${stage?.key} ${q}`} className="rows proposals enter">
                  {data.map((p) => (
                    <li key={p.id}>
                      <Link href={`/proposals/${p.id}`}>
                        <span className="row-main">
                          <strong>{p.company_name || "Company not entered"}</strong>
                          <span>{p.client_name || "Client not entered"}</span>
                        </span>
                        <span className="row-price">{p.estimated_pricing || <span className="note">No price yet</span>}</span>
                        <StatusLabel status={p.status as Status} />
                        <time dateTime={p.updated_at}>{when(p.updated_at, now)}</time>
                        <Icon name="right" />
                        <LinkPending />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {data.length === LIMIT && <p className="note">Showing the {LIMIT} most recent. Search to find an older one.</p>}
      </div>
    </>
  );
}
