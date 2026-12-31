import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ManageButtons } from "@/components/manage-buttons";
import { ProposalHead } from "@/components/proposal-head";
import { StatusLabel } from "@/components/status-label";
import { settleIfStuck } from "@/lib/delivery";
import { clientEmail } from "@/lib/email";
import { appUrl } from "@/lib/env";
import { checkIntake } from "@/lib/intake";
import { loadProposal, loadTeam } from "@/lib/load";
import { quoteIsReal, SECTIONS, type Fact, type Sections } from "@/lib/proposal";
import { requireMember } from "@/lib/session";
import { type Outcome, type Status } from "@/lib/status";
import { createClient } from "@/lib/supabase";
import { writtenBy, type ClaudeStep } from "@/lib/written-by";
import { ProposalEditor, type VersionRow } from "./editor";
import type { ReviewStep } from "./review-panel";

export const metadata: Metadata = { title: "Proposal" };

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "long" });
const STALE_CALL = 5 * 60 * 1000;

function preview(row: Parameters<typeof clientEmail>[0]) {
  const { subject, html } = clientEmail(row, "#", "A private link, made when you send it");
  return { subject, html };
}

/** "claude-sonnet-5-6" reads better as "Sonnet 5.6". */
const modelName = (id: string) => id.replace(/^claude-(\w)(\w*)-(\d+)-(\d+).*$/, (_, a, rest, major, minor) => `${a.toUpperCase()}${rest} ${major}.${minor}`);

function describe(kind: string, changed: string | null) {
  const title = SECTIONS.find((s) => s.key === changed)?.title;
  if (kind === "draft") return "Written by Claude";
  if (kind === "rewrite") return `${title} rewritten by Claude`;
  if (kind === "restore") return `Version ${changed} brought back`;
  return `${title} edited`;
}

export default async function ProposalTextPage({ params }: { params: Promise<{ id: string }> }) {
  const member = await requireMember();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const [proposal, versions, claude, calls, reviews, shares, deliveries] = await Promise.all([
    loadProposal(supabase, id),
    supabase.from("proposal_versions").select("number, kind, changed, created_at").eq("proposal_id", id).order("number", { ascending: false }).limit(50),
    supabase.from("proposal_versions").select("kind, changed, sections").eq("proposal_id", id).in("kind", ["draft", "rewrite"]).order("number", { ascending: false }).limit(200),
    supabase.from("ai_calls").select("section, started_at").eq("proposal_id", id).eq("status", "running").limit(1),
    supabase.from("reviews").select("id, version_number, action, comment, notes, actor_id, actor_email, created_at").eq("proposal_id", id).order("id", { ascending: false }).limit(50),
    supabase.from("shares").select("token, fingerprint, expires_at").eq("proposal_id", id).is("closed_at", null).gt("expires_at", new Date().toISOString()).maybeSingle(),
    supabase.from("deliveries").select("recipient, status, reason, started_at, finished_at").eq("proposal_id", id).order("started_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const failed = versions.error ?? claude.error ?? calls.error ?? reviews.error ?? shares.error ?? deliveries.error;
  if (failed) throw new Error(`Opening proposal text failed: ${failed.code} ${failed.message}`);
  if (!proposal) notFound();
  const { row, intake, materials, version, review } = proposal;

  const delivery = deliveries.data;
  if (row.status === "sending" && delivery && await settleIfStuck(supabase, delivery.started_at)) row.status = "send_unconfirmed";
  const status = row.status as Status;
  const team = await loadTeam(supabase, row, member);
  const link = shares.data && shares.data.fingerprint === row.approved_fingerprint ? shares.data : null;
  const mine = row.owner_id === member.id;
  const call = calls.data?.[0];
  // Only the person who asked for the text (or an admin) can read what it cost. For others this is empty.
  const spend = version?.ai_calls as unknown as { model: string; cost_usd: number | null; duration_ms: number | null } | null | undefined;
  const facts = (version?.facts ?? []) as Fact[];

  // What a colleague asked for stays in view until they approve.
  const steps = reviews.data ?? [];
  const last = steps.find((r) => r.action === "changes_requested" || r.action === "approved");
  const asked = last?.action === "changes_requested" ? last : undefined;
  let changed: string[] = [];
  if (asked && version && asked.version_number !== version.number) {
    const { data: then, error } = await supabase.from("proposal_versions").select("sections").eq("proposal_id", id).eq("number", asked.version_number).maybeSingle();
    if (error) throw new Error(`Opening the reviewed version failed: ${error.code} ${error.message}`);
    changed = SECTIONS.filter((s) => then?.sections[s.key] !== version.sections[s.key]).map((s) => s.title);
  }

  const people = [intake.client_name && `For ${intake.client_name}`, intake.salesperson_name && `from ${intake.salesperson_name}`];
  return (
    <>
      <ProposalHead intake={intake} about={people.filter(Boolean).join(", ")} id={id} current="proposal"><StatusLabel status={status} outcome={row.outcome as Outcome | null} />{team.manage && <ManageButtons id={id} {...team.manage} />}</ProposalHead>
      <ProposalEditor
        // A new decision or a new submission starts with a clean screen.
        fresh={`${status}:${steps[0]?.id ?? 0}`}
        id={id}
        status={status}
        mine={mine}
        colleague={team.colleague}
        answer={{ said: row.outcome as Outcome | null, note: row.outcome_note, canRecord: Boolean(team.manage) }}
        canEdit={mine && ["draft", "changes_requested"].includes(status)}
        decide={!mine && member.role !== "salesperson" && ["in_review", "approved"].includes(status) ? row.review_fingerprint : null}
        link={link ? { url: `${appUrl()}/p/${link.token}`, until: day.format(new Date(link.expires_at)) } : null}
        delivery={delivery && ["sending", "sent", "send_failed", "send_unconfirmed"].includes(status) ? { to: delivery.recipient, reason: delivery.reason, when: when.format(new Date(delivery.finished_at ?? delivery.started_at)) } : null}
        mail={mine && ["approved", "send_failed"].includes(status) && row.approved_fingerprint ? { to: row.client_email, fingerprint: row.approved_fingerprint, ...preview(row) } : null}
        ready={checkIntake(intake).blockers.length === 0}
        // eslint-disable-next-line react-hooks/purity -- read once per request on the server
        running={Boolean(call && Date.now() - new Date(call.started_at).getTime() < STALE_CALL)}
        version={version && review ? {
          number: version.number,
          by: writtenBy(version.sections as Sections, (claude.data ?? []) as ClaudeStep[]),
          cost: spend?.cost_usd != null ? [modelName(spend.model), `${Math.round((spend.duration_ms ?? 0) / 1000)} seconds`, `$${spend.cost_usd.toFixed(4)}`] : [],
          sections: version.sections as Sections, questions: version.questions as string[],
          facts: facts.map((f) => ({ ...f, real: quoteIsReal(f, materials) })),
          review,
        } : null}
        history={(versions.data ?? []).map((v): VersionRow => ({ number: v.number, what: describe(v.kind, v.changed), when: when.format(new Date(v.created_at)) }))}
        steps={steps.map((r): ReviewStep => ({ id: r.id, version: r.version_number, action: r.action, comment: r.comment, by: r.actor_id === member.id ? "you" : r.actor_email || "a colleague", when: when.format(new Date(r.created_at)) }))}
        asked={asked ? { by: asked.actor_id === member.id ? "You" : asked.actor_email || "A colleague", comment: asked.comment, notes: asked.notes as Partial<Sections>, changed } : null}
      />
    </>
  );
}
