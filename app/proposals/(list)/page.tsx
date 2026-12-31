import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RememberList } from "@/components/back-link";
import { Icon } from "@/components/icon";
import { LinkPending } from "@/components/motion";
import { NewProposalLink } from "@/components/new-proposal-link";
import { Pager, pageNumber } from "@/components/pager";
import { Monogram } from "@/components/monogram";
import { StatusLabel } from "@/components/status-label";
import { TopBar } from "@/components/top-bar";
import { time, when } from "@/lib/when";
import { requireMember, type Role } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import { STAGES, STATUS, type Outcome, type Status } from "@/lib/status";

export const metadata: Metadata = { title: "Proposals" };

const PER_PAGE = 10;
const CRUMB: Record<Role, string> = { salesperson: "Your proposals", approver: "For review", admin: "The whole team" };
/** The two panels under the numbers: first what this person can act on, then what they're waiting for. */
const NEXT: Record<Role, { key: string; title: string }[]> = {
  salesperson: [{ key: "writing", title: "Pick up next" }, { key: "review", title: "With a colleague" }],
  approver: [{ key: "review", title: "Waiting for you" }, { key: "approved", title: "Approved, not sent" }],
  admin: [{ key: "writing", title: "Being written longest" }, { key: "review", title: "Waiting for review" }],
};
/** What the salesperson can send now, or send again. */
const READY: Status[] = ["approved", "send_failed"];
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

/** The columns of the full list. `first` is the direction a first click gives. */
const SORTS = [
  { key: "client", label: "Client", columns: ["sort_name"], first: "asc", says: { asc: "A to Z", desc: "Z to A" } },
  { key: "price", label: "Price", columns: ["price_currency", "price_amount"], first: "desc", says: { asc: "lowest first", desc: "highest first" } },
  { key: "status", label: "Status", columns: ["stage_order"], first: "asc", says: { asc: "earliest stage first", desc: "latest stage first" } },
  { key: "changed", label: "Last change", columns: ["updated_at"], first: "desc", says: { asc: "oldest first", desc: "newest first" } },
] as const;
type Direction = "asc" | "desc";

/** Letters, numbers and a few name marks only, so a search can never change the query around it. */
const cleanSearch = (value: unknown) =>
  typeof value === "string" ? value.replace(/[^\p{L}\p{M}\p{N}\s&'’.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "";

type Item = { id: string; company_name: string; client_name: string; status: string; updated_at: string };

/** A short list of proposals and how long each has waited. A status is named only when it isn't the usual one. */
function NextPanel({ id, title, tone, items, count, usual, empty, now }: { id: string; title: string; tone: string; items: Item[]; count: number; usual: Status; empty?: string; now: Date }) {
  return (
    <section className="panel" data-tone={tone} aria-labelledby={`next-${id}`}>
      <div className="panel-head"><h2 id={`next-${id}`}>{title}</h2>{items.length > 0 && <p className="eyebrow">{items.length} of {count}</p>}</div>
      {items.length === 0 ? <p>{empty}</p> : (
        <ol className="numbered">
          {items.map((p) => (
            <li key={p.id}>
              <Link href={openAt(p)}>
                <strong>{p.company_name || "Company not entered"}</strong><Icon name="right" />
                <span>{[p.client_name, p.status !== usual && STATUS[p.status as Status].label, age(p.updated_at, now)].filter(Boolean).join(" · ")}</span>
                <LinkPending />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

type Search = Promise<{ stage?: string | string[]; q?: string | string[]; page?: string | string[]; sort?: string | string[]; dir?: string | string[] }>;

export default async function ProposalsPage({ searchParams }: { searchParams: Search }) {
  const member = await requireMember();
  const supabase = await createClient();
  const params = await searchParams;
  const stage = STAGES.find((s) => s.key === params.stage);
  const q = cleanSearch(params.q);
  const page = pageNumber(params.page);
  const sort = SORTS.find((s) => s.key === params.sort) ?? SORTS[3];
  const dir: Direction = params.dir === "asc" || params.dir === "desc" ? params.dir : sort.first;
  const sorted = sort.key !== "changed" || dir !== "desc";
  /** The same list with something changed. The usual order stays out of the address. */
  const address = (change: { stage?: string; q?: string; page?: number; sort?: string; dir?: Direction }) => {
    const to = { stage: stage?.key, q, page: 1, sort: sort.key as string, dir, ...change };
    const usual = to.sort === "changed" && to.dir === "desc";
    const query = new URLSearchParams({ ...(to.stage && { stage: to.stage }), ...(to.q && { q: to.q }), ...(!usual && { sort: to.sort, dir: to.dir }), ...(to.page > 1 && { page: String(to.page) }) }).toString();
    return query ? `/proposals?${query}` : "/proposals";
  };
  const pageAt = (n: number) => address({ page: n });
  let listed = supabase.from("proposals").select("id, company_name, client_name, estimated_pricing, status, outcome, updated_at", { count: "exact" });
  if (stage) listed = listed.in("status", stage.statuses);
  if (q) listed = listed.or(`company_name.ilike."%${q}%",client_name.ilike."%${q}%"`);
  // Rows with nothing to sort by, such as no price yet, come last either way. Currencies keep their own groups.
  for (const column of sort.columns) listed = listed.order(column, { ascending: column === "price_currency" || dir === "asc", nullsFirst: false });
  if (sort.key !== "changed") listed = listed.order("updated_at", { ascending: false });
  const canWrite = member.role !== "approver";
  const own = () => supabase.from("proposals").select("id, company_name, client_name, status, updated_at", { count: "exact" });
  const [{ data, error, count: matches }, accepted, ready, returned, ...counts] = await Promise.all([
    // The id settles ties, so no proposal shows on two pages or on none.
    listed.order("id").range((page - 1) * PER_PAGE, page * PER_PAGE - 1),
    supabase.from("proposals").select("id", { count: "exact", head: true }).eq("outcome", "accepted"),
    // Approved, or approved and the email failed: the next step is the salesperson's. The newest approval comes first, so it can't get lost.
    canWrite ? own().in("status", READY).order("updated_at", { ascending: false }).limit(3) : null,
    // What a colleague sent back comes before the drafts.
    member.role === "salesperson" ? own().in("status", STAGES[0].statuses).order("stage_order", { ascending: false }).order("updated_at").limit(3) : null,
    // The count, and the three that have waited longest (for sent ones, the three newest).
    ...STAGES.map((s) => supabase.from("proposals").select("id, company_name, client_name, status, updated_at", { count: "exact" })
      .in("status", s.statuses).order("updated_at", { ascending: s.key !== "sent" }).limit(3)),
  ]);
  // An old bookmark, or a list that got shorter: the page no longer exists. If something else is wrong, the first page says so.
  if (page > 1 && (error || data?.length === 0)) redirect(pageAt(1));
  const failed = error ?? accepted.error ?? ready?.error ?? returned?.error ?? counts.find((c) => c.error)?.error;
  if (failed || !data) throw new Error(`Listing proposals failed: ${[failed?.code, failed?.message].filter(Boolean).join(" ") || "the database didn't answer"}`);
  const stages = STAGES.map((s, i) => ({ ...s, count: counts[i].count ?? 0, first: counts[i].data ?? [] })).filter((s) => s.key !== "problem" || s.count > 0 || s.key === stage?.key);
  const total = counts.reduce((sum, c) => sum + (c.count ?? 0), 0);
  const now = new Date();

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
                    <dd className="delta">{s.key === "sent" && accepted.count ? `${accepted.count} accepted` : standing(s.key, s.first[0], now)}</dd>
                  </div>
                ))}
              </dl>
            </section>
            {ready?.data && ready.data.length > 0 && <NextPanel id="ready" title="Ready to send" tone="mint" items={ready.data} count={ready.count ?? 0} usual="approved" now={now} />}
            <div className="pair">
              {NEXT[member.role].map(({ key, title }) => {
                const s = stages.find((x) => x.key === key)!;
                return <NextPanel key={key} id={key} title={title} tone={s.tone} items={(key === "writing" && returned?.data) || s.first} count={s.count} usual={s.statuses[0]} empty={s.empty} now={now} />;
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
                {sorted && <><input type="hidden" name="sort" value={sort.key} /><input type="hidden" name="dir" value={dir} /></>}
                <label className="visually-hidden" htmlFor="q">Search by company or client</label>
                <Icon name="search" />
                <input key={q} id="q" name="q" type="search" placeholder="Company or client" defaultValue={q} maxLength={80} />
                <button className="button">Search</button>
              </Form>
              {filtered && (
                <>
                  {q && <p>Results for “{q}”</p>}
                  <Link className="button ghost" href={address({ stage: "", q: "" })}>Show all {total}</Link>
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
                <nav className="rows-head" aria-label="Sort the list">
                  {SORTS.map((s) => {
                    const on = s.key === sort.key;
                    const next: Direction = on ? (dir === "asc" ? "desc" : "asc") : s.first;
                    return (
                      <Link key={s.key} href={address({ sort: s.key, dir: next })} scroll={false} aria-current={on || undefined}
                        aria-label={`${s.label}${on ? `, sorted ${s.says[dir]}` : ""}. Sort ${s.says[next]}`}>
                        {s.label}{on && <Icon name={dir === "asc" ? "up" : "down"} />}<LinkPending />
                      </Link>
                    );
                  })}
                </nav>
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
                        <StatusLabel status={p.status as Status} outcome={p.outcome as Outcome | null} />
                        <time dateTime={p.updated_at}>{when(p.updated_at, now)}</time>
                        <Icon name="right" />
                        <LinkPending />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Pager label="Pages of proposals" page={page} perPage={PER_PAGE} shown={data.length} total={matches ?? 0} href={pageAt} />
          </section>
        )}
      </div>
    </>
  );
}
