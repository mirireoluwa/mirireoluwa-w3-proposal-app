import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Icon, type IconName } from "@/components/icon";
import { LinkPending } from "@/components/motion";
import { Pager, pageNumber } from "@/components/pager";
import { TopBar } from "@/components/top-bar";
import { requireMember } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import { dayName, time } from "@/lib/when";

export const metadata: Metadata = { title: "Activity" };

const PER_PAGE = 20;
const ICONS: Record<string, IconName> = {
  intake: "file", sample: "file", material: "clip", drafting: "sparkles", editing: "pencil", review: "eye", client_link: "out", delivery: "send", notifications: "bell", alerts: "bell", reminder: "clock", handover: "user", outcome: "message", deletion: "trash",
};
const SEVERITY = { info: { tone: undefined, label: "" }, warning: { tone: "orange", label: "Warning" }, error: { tone: "coral", label: "Problem" } } as const;
type Search = Promise<{ show?: string | string[]; proposal?: string | string[]; page?: string | string[] }>;
type Row = { id: number; severity: keyof typeof SEVERITY; step: string; message: string; actor_id: string | null; created_at: string; proposal_id: string | null; proposals: { company_name: string } | null };

/** Everything the app did, newest first. The database only gives back what this person may see. */
export default async function ActivityPage({ searchParams }: { searchParams: Search }) {
  const member = await requireMember();
  const supabase = await createClient();
  const params = await searchParams;
  const problems = params.show === "problems";
  const one = z.uuid().safeParse(params.proposal).data;
  const page = pageNumber(params.page);
  const address = (n: number, onlyProblems = problems, proposal = one) => {
    const query = new URLSearchParams({ ...(onlyProblems && { show: "problems" }), ...(proposal && { proposal }), ...(n > 1 && { page: String(n) }) }).toString();
    return `/proposals/activity${query && `?${query}`}`;
  };

  let listed = supabase.from("events").select("id, severity, step, message, actor_id, created_at, proposal_id, proposals(company_name)", { count: "exact" });
  if (problems) listed = listed.in("severity", ["warning", "error"]);
  if (one) listed = listed.eq("proposal_id", one);
  const { data, error, count } = await listed.order("id", { ascending: false }).range((page - 1) * PER_PAGE, page * PER_PAGE - 1).overrideTypes<Row[], { merge: false }>();
  if (page > 1 && (error || data?.length === 0)) redirect(address(1));
  if (error) throw new Error(`Listing activity failed: ${error.code} ${error.message}`);

  // A review and its line here are saved in the same moment, so the time links them. Other steps don't record a name.
  const byOthers = data.filter((e) => e.step === "review" && e.proposal_id && e.actor_id !== member.id);
  const { data: reviews } = byOthers.length === 0 ? { data: [] } : await supabase.from("reviews").select("proposal_id, actor_id, actor_email, created_at")
    .in("proposal_id", [...new Set(byOthers.map((e) => e.proposal_id!))]).in("created_at", byOthers.map((e) => e.created_at));
  const who = (e: Row) => !e.actor_id ? "" : e.actor_id === member.id ? "by you"
    : `by ${reviews?.find((r) => r.proposal_id === e.proposal_id && r.actor_id === e.actor_id && r.created_at === e.created_at)?.actor_email || "a colleague"}`;

  const now = new Date();
  const days = Map.groupBy(data, (e) => dayName(e.created_at, now));
  const company = one && data[0]?.proposals?.company_name;
  return (
    <>
      <TopBar crumb={one ? company || "One proposal" : member.role === "salesperson" ? "Your proposals" : "The whole team"} title="Activity" viewsLabel="Filter activity"
        views={[{ href: address(1, false), label: "Everything", current: !problems }, { href: address(1, true), label: "Problems", icon: "alert", current: problems }]}
        side={<div className="topbar-side"><span className="updated">Updated {time.format(now)} WAT</span>{one && <Link className="button ghost" href={address(1, problems, "")}>Show all proposals</Link>}</div>} />
      <div className="content enter">
        <section className="panel" aria-label="Activity">
          {data.length === 0 ? (
            <div className="empty"><h2>{problems ? "No problems" : "Nothing yet"}</h2><p>{problems ? "Failed requests and emails would show here." : "Every step on a proposal shows here."}</p></div>
          ) : [...days].map(([name, events]) => (
            <div key={name} className="log-day">
              <h2 className="eyebrow">{name}</h2>
              <ul className="log">
                {events.map((e) => {
                  const { tone, label } = SEVERITY[e.severity];
                  return (
                    <li key={e.id}>
                      <time dateTime={e.created_at}>{time.format(new Date(e.created_at))}</time>
                      <span className="notice-icon" data-tone={tone}><Icon name={tone ? "alert" : ICONS[e.step] ?? "circle"} /></span>
                      <div>
                        <p>{label && <span className="visually-hidden">{label}: </span>}{e.message}</p>
                        <p className="note">{e.proposal_id && <Link href={`/proposals/${e.proposal_id}/proposal`}>{e.proposals?.company_name || "Company not entered"}<LinkPending /></Link>}
                          {[who(e), tone && `reference ${e.id}`].filter(Boolean).map((t) => <span key={String(t)}>{t}</span>)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <Pager label="Pages of activity" page={page} perPage={PER_PAGE} shown={data.length} total={count ?? 0} href={(n) => address(n)} />
        </section>
      </div>
    </>
  );
}
