"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteProposal, handOver } from "@/app/proposals/[id]/actions";
import { Icon } from "./icon";
import { Spinner } from "./motion";

export type Colleague = { id: string; email: string };

/** Handing a proposal to a colleague, or deleting it. Rare steps, so they stay closed until asked for. */
export function ManagePanel({ id, mine, name, colleagues, canDelete, sent }: {
  id: string; mine: boolean; name: string; colleagues: Colleague[]; canDelete: boolean; sent: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<"hand" | "delete" | null>(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const show = (which: typeof open) => { setOpen(which); setProblem(""); };

  async function go(action: () => ReturnType<typeof deleteProposal>, leaves: boolean) {
    setBusy(true);
    setProblem("");
    const result = await action().catch(() => ({ ok: false as const, message: "That wasn't saved. Check your connection and try again." }));
    if (!result.ok) { setProblem(result.message); setBusy(false); return; }
    if (leaves) return router.replace("/proposals");            // it isn't this person's page any more
    setOpen(null);
    setBusy(false);
    router.refresh();
  }

  return (
    <section className="panel manage" aria-labelledby="manage-title">
      <h2 id="manage-title">Manage</h2>
      {problem && <p className="notice" data-tone="coral" role="alert">{problem}</p>}
      {open === "hand" ? (
        <div className="stack">
          <div className="field">
            <label htmlFor="colleague">Who takes over?</label>
            <select id="colleague" autoFocus value={to} disabled={busy} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choose a colleague</option>
              {colleagues.map((c) => <option key={c.id} value={c.id}>{c.email}</option>)}
            </select>
          </div>
          <p className="note">{mine ? "You won't see it any more. " : ""}{name ? `The client still sees ${name}'s name until the notes are changed.` : ""}</p>
          <div className="actions">
            <button className="button" disabled={busy || !to} onClick={() => go(() => handOver(id, to), mine)}>{busy && <Spinner />}Hand over</button>
            <button className="button ghost" disabled={busy} onClick={() => show(null)}>Cancel</button>
          </div>
        </div>
      ) : open === "delete" ? (
        <div className="stack">
          <p>This deletes the notes, material, every version and the history{sent ? ", and closes the client link" : ""}. It can&apos;t be undone.</p>
          {sent && <p className="note">The email itself stays in the mail account.</p>}
          <div className="actions">
            <button className="button danger" disabled={busy} onClick={() => go(() => deleteProposal(id), true)}>{busy && <Spinner />}Delete for good</button>
            <button className="button ghost" autoFocus disabled={busy} onClick={() => show(null)}>Keep it</button>
          </div>
        </div>
      ) : (
        <div className="actions">
          {colleagues.length > 0 && <button className="button ghost small" onClick={() => show("hand")}><Icon name="user" />Hand to a colleague</button>}
          {canDelete && <button className="button danger ghost small" onClick={() => show("delete")}><Icon name="trash" />Delete</button>}
        </div>
      )}
    </section>
  );
}
