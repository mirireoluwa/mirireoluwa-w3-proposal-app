import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ManagePanel } from "@/components/manage-panel";
import { ProposalHead } from "@/components/proposal-head";
import { StatusLabel } from "@/components/status-label";
import { FIELDS, toIntake } from "@/lib/intake";
import { loadMaterials, loadTeam } from "@/lib/load";
import { requireMember } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import { type Outcome, type Status } from "@/lib/status";
import { IntakeForm } from "../intake-form";

export const metadata: Metadata = { title: "Proposal" };

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const member = await requireMember();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.from("proposals").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Opening proposal failed: ${error.code} ${error.message}`);
  if (!data) notFound();

  const intake = toIntake(data);
  const status = data.status as Status;
  const [materials, team] = await Promise.all([loadMaterials(supabase, id), loadTeam(supabase, data, member)]);
  const manage = team.manage && <ManagePanel id={id} {...team.manage} />;
  if (data.owner_id === member.id && ["draft", "changes_requested"].includes(status)) {
    return <IntakeForm key={data.id} clientKey={data.client_key} id={data.id} version={data.lock_version} initial={intake}
      materials={materials} twin={team.colleague ? { colleague: team.colleague } : null}>{manage}</IntakeForm>;
  }

  return (
    <>
      <ProposalHead intake={intake} about="Notes from the client call" id={id} current="notes"><StatusLabel status={status} outcome={data.outcome as Outcome | null} /></ProposalHead>
      <div className="content"><dl className="panel facts">
        {FIELDS.map((f) => (
          <div key={f.key}><dt>{f.label}</dt><dd>{intake[f.key] || "Not given"}</dd></div>
        ))}
      </dl>
      {materials.length > 0 && (
        <section className="panel" aria-labelledby="material-title">
          <h2 id="material-title">Supporting material</h2>
          <ul className="rows">{materials.map((m) => <li key={m.id} className="material"><details><summary>{m.name}</summary><p className="material-text" tabIndex={0}>{m.body}</p></details></li>)}</ul>
        </section>
      )}
      {manage}
      </div>
    </>
  );
}
