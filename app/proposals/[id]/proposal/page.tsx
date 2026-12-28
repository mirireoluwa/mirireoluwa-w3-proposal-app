import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ProposalHead } from "@/components/proposal-head";
import { StatusLabel } from "@/components/status-label";
import { checkIntake, toIntake } from "@/lib/intake";
import { loadMaterials } from "@/lib/load";
import { quoteIsReal, reviewProposal, SECTIONS, type Fact, type Inputs, type Sections } from "@/lib/proposal";
import { requireMember } from "@/lib/session";
import { type Status } from "@/lib/status";
import { createClient } from "@/lib/supabase";
import { ProposalEditor, type VersionRow } from "./editor";

export const metadata: Metadata = { title: "Proposal" };

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const VERSION = "number, sections, facts, questions, inputs, ai_calls(model, cost_usd, duration_ms)";
const STALE_CALL = 5 * 60 * 1000;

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
  const [proposal, newest, versions, materials, calls] = await Promise.all([
    supabase.from("proposals").select("*").eq("id", id).maybeSingle(),
    supabase.from("proposal_versions").select(VERSION).eq("proposal_id", id).order("number", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("proposal_versions").select("number, kind, changed, created_at").eq("proposal_id", id).order("number", { ascending: false }).limit(50),
    loadMaterials(supabase, id),
    supabase.from("ai_calls").select("section, started_at").eq("proposal_id", id).eq("status", "running").limit(1),
  ]);
  const failed = proposal.error ?? newest.error ?? versions.error ?? calls.error;
  if (failed) throw new Error(`Opening proposal text failed: ${failed.code} ${failed.message}`);
  if (!proposal.data) notFound();
  const row = proposal.data;

  // Asked for together with the row to save a trip. If someone saved in between, the numbers differ and the right one is read again.
  let version = newest.data;
  if (version?.number !== (row.current_version ?? undefined)) {
    const again = await supabase.from("proposal_versions").select(VERSION).eq("proposal_id", id).eq("number", row.current_version ?? 0).maybeSingle();
    if (again.error) throw new Error(`Opening proposal version failed: ${again.error.code} ${again.error.message}`);
    version = again.data;
  }

  const intake = toIntake(row);
  const status = row.status as Status;
  const call = calls.data?.[0];
  // Only the person who asked for the text (or an admin) can read what it cost. For others this is empty.
  const spend = version?.ai_calls as unknown as { model: string; cost_usd: number | null; duration_ms: number | null } | null | undefined;
  const facts = (version?.facts ?? []) as Fact[];
  const review = version && reviewProposal({ sections: version.sections as Sections, facts, intake, materials, basedOn: version.inputs as Inputs });
  const people = [intake.client_name && `For ${intake.client_name}`, intake.salesperson_name && `from ${intake.salesperson_name}`];
  return (
    <>
      <ProposalHead intake={intake} about={people.filter(Boolean).join(", ")} id={id} current="proposal"><StatusLabel status={status} /></ProposalHead>
      <ProposalEditor
        id={id}
        canEdit={row.owner_id === member.id && ["draft", "changes_requested"].includes(status)}
        ready={checkIntake(intake).blockers.length === 0}
        // eslint-disable-next-line react-hooks/purity -- read once per request on the server
        running={Boolean(call && Date.now() - new Date(call.started_at).getTime() < STALE_CALL)}
        version={version && review ? {
          number: version.number,
          cost: spend?.cost_usd != null ? [modelName(spend.model), `${Math.round((spend.duration_ms ?? 0) / 1000)} seconds`, `$${spend.cost_usd.toFixed(4)}`] : [],
          sections: version.sections as Sections, questions: version.questions as string[],
          facts: facts.map((f) => ({ ...f, real: quoteIsReal(f, materials) })),
          review,
        } : null}
        history={(versions.data ?? []).map((v): VersionRow => ({ number: v.number, what: describe(v.kind, v.changed), when: when.format(new Date(v.created_at)) }))}
      />
    </>
  );
}
