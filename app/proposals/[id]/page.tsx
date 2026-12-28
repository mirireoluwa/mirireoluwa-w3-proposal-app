import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ProposalSteps } from "@/components/proposal-steps";
import { StatusLabel } from "@/components/status-label";
import { FIELDS, toIntake } from "@/lib/intake";
import { loadMaterials } from "@/lib/load";
import { requireMember } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import type { Status } from "@/lib/status";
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
  if (data.owner_id === member.id && ["draft", "changes_requested"].includes(status)) {
    return <IntakeForm key={data.id} clientKey={data.client_key} id={data.id} version={data.lock_version} initial={intake}
      materials={await loadMaterials(supabase, id)} />;
  }

  return (
    <>
      <div className="page-head">
        <h1>{intake.company_name || "Company not entered"}</h1>
        <StatusLabel status={status} />
      </div>
      <ProposalSteps id={id} current="notes" />
      <dl className="facts">
        {FIELDS.map((f) => (
          <div key={f.key}><dt>{f.label}</dt><dd>{intake[f.key] || "Not given"}</dd></div>
        ))}
      </dl>
    </>
  );
}
