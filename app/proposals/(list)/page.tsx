import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RememberList } from "@/components/back-link";
import { Icon } from "@/components/icon";
import { LinkPending } from "@/components/motion";
import { NewProposalLink } from "@/components/new-proposal-link";
import { Monogram } from "@/components/monogram";
import { StatusLabel } from "@/components/status-label";
import { TopBar } from "@/components/top-bar";
import { todayInLagos } from "@/lib/intake";
import { requireMember, type Role } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import { STAGES, STATUS, type Status } from "@/lib/status";

export const metadata: Metadata = { title: "Proposals" };

const PER_PAGE = 10;
const CRUMB: Record<Role, string> = { salesperson: "Your proposals", approver: "For review", admin: "The whole team" };
/** The two panels under the numbers: first what this person can act on, then what they're waiting for. */
const NEXT: Record<Role, { key: string; title: string }[]> = {
  salesperson: [{ key: "writing", title: "Pick up next" }, { key: "review", title: "With a colleague" }],
  approver: [{ key: "review", title: "Waiting for you" }, { key: "approved", title: "Approved, not sent" }],
  admin: [{ key: "writing", title: "Being written longest" }, { key: "review", title: "Waiting for review" }],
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

const daysSince = (iso: string, now: Date) => Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
/** Once a proposal has been submitted, people come for its text, not the notes behind it. */
const openAt = (p: { id: string; status: string }) => `/proposals/${p.id}${p.status === "draft" ? "" : "/proposal"}`;
const inDays = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The line under a key number: how long the oldest one has sat still, because that's the one to chase. */
function standing(key: string, first: { updated_at: string } | undefined, now: Date) {
  if (!first) return "None";
  if (key === "sent") return `Latest: ${when(first.updated_at, now)}`;
  const days = daysSince(first.updated_at, now);
  return days < 1 ? "Under a day old" : `Oldest: ${inDays(days)}`;
}

function age(iso: string, now: Date) {
  const days = daysSince(iso, now);
  return days < 1 ? "less than a day" : inDays(days);
}

/** Letters, numbers and a few name marks only, so a search can never change the query around it. */
const cleanSearch = (value: unknown) =>
  typeof value === "string" ? value.replace(/[^\p{L}\p{M}\p{N}\s&'’.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "";

type Search = Promise<{ stage?: string | string[]; q?: string | string[]; page?: string | string[] }>;

export default async function ProposalsPage({ searchParams }: { searchParams: Search }) {
  const member = await requireMember();
  const supabase = await createClient();
  const params = await searchParams;
  const stage = STAGES.find((s) => s.key === params.stage);
  const q = cleanSearch(params.q);
  const page = Math.min(Math.max(Math.floor(Number(params.page)) || 1, 1), 10_000);
  /** The same filter and search, on another page. */
  const pageAt = (n: number) => {
    const query = new URLSearchParams({ ...(stage && { stage: stage.key }), ...(q && { q }), ...(n > 1 && { page: String(n) }) }).toString();
    return query ? `/proposals?${query}` : "/proposals";
  };
  let listed = supabase.from("proposals").select("id, company_name, client_name, estimated_pricing, status, updated_at", { count: "exact" });
  if (stage) listed = listed.in("status", stage.statuses);
  if (q) listed = listed.or(`company_name.ilike."%${q}%",client_name.ilike."%${q}%"`);
  const [{ data, error, count: matches }, ...counts] = await Promise.all([
    // The id settles ties, so no proposal shows on two pages or on none.
    listed.order("updated_at", { ascending: false }).order("id").range((page - 1) * PER_PAGE, page * PER_PAGE - 1),
    // The count, and the three that have waited longest (for sent ones, the three newest).
    ...STAGES.map((s) => supabase.from("proposals").select("id, company_name, client_name, status, updated_at", { count: "exact" })
      .in("status", s.statuses).order("updated_at", { ascending: s.key !== "sent" }).limit(3)),
  ]);
  // An old bookmark, or a list that got shorter: the page no longer exists. If something else is wrong, the first page says so.
  if (page > 1 && (error || data?.length === 0)) redirect(pageAt(1));
  const failed = error ?? counts.find((c) => c.error)?.error;
  if (failed || !data) throw new Error(`Listing proposals failed: ${failed?.code} ${failed?.message}`);
  const stages = STAGES.map((s, i) => ({ ...s, count: counts[i].count ?? 0, first: counts[i].data ?? [] })).filter((s) => s.key !== "problem" || s.count > 0 || s.key === stage?.key);
  const total = counts.reduce((sum, c) => sum + (c.count ?? 0), 0);
  const canWrite = member.role !== "approver";
  const now = new Date();

  const pages = Math.ceil((matches ?? 0) / PER_PAGE);
  const filtered = Boolean(stage || q);

  return (
    <>
      <RememberList />
      <TopBar crumb={CRUMB[member.role]} title="Proposals" viewsLabel="Filter by stage"
        views={[{ href: "/proposals", label: "All", current: !stage }, ...stages.map((s) => ({ href: `/proposals?stage=${s.key}`, label: s.label, current: s.key === stage?.key }))]}
        side={<div className="topbar-side">
          <span className="updated">Updated {time.format(now)} WAT</span>
          {canWrite && total > 0 && <NewProposalLink className="button" />}
        </div>} />
      <div className="content enter">
        {total === 0 ? (
          <section className="panel empty">
            <h2>{canWrite ? "Your first proposal starts with a call" : "Nothing to review yet"}</h2>
            <p>{canWrite ? "Add your notes and Claude writes the first draft." : "Proposals appear here once a salesperson submits them."}</p>
            {canWrite && <NewProposalLink className="button" />}
          </section>
        ) : !filtered && (
          <>
            <section className="panel" aria-labelledby="numbers">
              <div className="panel-head"><h2 id="numbers" className="eyebrow">Key numbers</h2></div>
              <div className="flow" aria-hidden="true">{stages.filter((s) => s.count > 0).map((s) => <i key={s.key} data-tone={s.tone} style={{ flexGrow: s.count }} />)}</div>
              <dl className="kpis" style={{ "--n": stages.length } as React.CSSProperties}>
                {stages.map((s) => (
                  <div key={s.key}>
                    <dt className="dot" data-tone={s.tone}>{s.label}</dt>
                    <dd className="figure">{s.count}</dd>
                    <dd className="delta">{standing(s.key, s.first[0], now)}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <div className="pair">
              {NEXT[member.role].map(({ key, title }) => {
                const s = stages.find((x) => x.key === key)!;
                return (
                  <section key={key} className="panel" data-tone={s.tone} aria-labelledby={`next-${key}`}>
                    <div className="panel-head"><h2 id={`next-${key}`}>{title}</h2>{s.first.length > 0 && <p className="eyebrow">{s.first.length} of {s.count}</p>}</div>
                    {s.first.length === 0 ? <p>{s.empty}</p> : (
                      <ol className="numbered">
                        {s.first.map((p) => (
                          <li key={p.id}>
                            <Link href={openAt(p)}>
                              <strong>{p.company_name || "Company not entered"}</strong><Icon name="right" />
                              <span>{[p.client_name, p.status !== s.statuses[0] && STATUS[p.status as Status].label, age(p.updated_at, now)].filter(Boolean).join(" · ")}</span>
                              <LinkPending />
                            </Link>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                );
              })}
            </div>
          </>
        )}
        {total > 0 && (
          <section className="panel" aria-labelledby="all">
            <h2 id="all">{stage ? stage.label : "All proposals"}</h2>
            <div className="tools">
              <Form action="/proposals" className="search" role="search">
                {stage && <input type="hidden" name="stage" value={stage.key} />}
                <label className="visually-hidden" htmlFor="q">Search by company or client</label>
                <Icon name="search" />
                <input key={q} id="q" name="q" type="search" placeholder="Company or client" defaultValue={q} maxLength={80} />
                <button className="button">Search</button>
              </Form>
              {filtered && (
                <>
                  {q && <p>Results for “{q}”</p>}
                  <Link className="button ghost" href="/proposals">Show all {total}</Link>
                </>
              )}
            </div>
            {data.length === 0 ? (
              <div className="empty">
                <h3>{q ? "No match" : "All clear"}</h3>
                <p>{q ? "Try part of the company or client name." : stage?.empty}</p>
              </div>
            ) : (
              <>
                <div className="rows-head" aria-hidden="true"><span>Client</span><span>Price</span><span>Status</span><span>Last change</span></div>
                <ul className="rows proposals">
                  {data.map((p) => (
                    <li key={p.id}>
                      <Link href={openAt(p)}>
                        <Monogram name={p.company_name} />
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
            {pages > 1 && (
              <nav className="pager" aria-label="Pages of proposals">
                <p aria-live="polite">{(page - 1) * PER_PAGE + 1}–{(page - 1) * PER_PAGE + data.length} of {matches}</p>
                {/* The list stays where it is on screen, so the buttons don't move away from the pointer. */}
                {page > 1 ? <Link className="button ghost small" href={pageAt(page - 1)} scroll={false}>Previous<LinkPending /></Link> : <button type="button" className="button ghost small" disabled>Previous</button>}
                {page < pages ? <Link className="button ghost small" href={pageAt(page + 1)} scroll={false}>Next<LinkPending /></Link> : <button type="button" className="button ghost small" disabled>Next</button>}
              </nav>
            )}
          </section>
        )}
      </div>
    </>
  );
}
