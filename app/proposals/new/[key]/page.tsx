import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { emptyIntake, toIntake } from "@/lib/intake";
import { requireMember } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import { loadMaterials } from "@/lib/load";
import { IntakeForm } from "../../intake-form";

export const metadata: Metadata = { title: "New proposal" };

export default async function NewProposalForm({ params }: { params: Promise<{ key: string }> }) {
  const member = await requireMember();
  if (member.role === "approver") redirect("/proposals");
  const { key } = await params;
  if (!z.uuid().safeParse(key).success) notFound();

  // After the first save (or a reload) this address opens the saved proposal, not a blank form.
  const supabase = await createClient();
  const { data, error } = await supabase.from("proposals").select("*")
    .eq("owner_id", member.id).eq("client_key", key).maybeSingle();
  if (error) throw new Error(`Opening proposal failed: ${error.code} ${error.message}`);
  if (data && !["draft", "changes_requested"].includes(data.status)) redirect(`/proposals/${data.id}`);

  return (
    <IntakeForm key={key} clientKey={key} id={data?.id ?? null} version={data?.lock_version ?? null}
      initial={data ? toIntake(data) : emptyIntake()} materials={data ? await loadMaterials(supabase, data.id) : []} />
  );
}
