"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { deleteProposal, handOver } from "@/app/proposals/[id]/actions";
import { Icon } from "./icon";
import { Spinner } from "./motion";

export type Colleague = { id: string; email: string };

/** Handing a proposal to a colleague, or deleting it. Two buttons in the header, each asking its question in a dialog. */
export function ManageButtons({ id, mine, name, colleagues, canDelete, sent }: {
  id: string; mine: boolean; name: string; colleagues: Colleague[]; canDelete: boolean; sent: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<"hand" | "delete" | null>(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const show = (which: "hand" | "delete") => { setOpen(which); setProblem(""); };
  const close = () => { if (!busy) dialog.current?.close(); };
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);

  async function go(action: () => ReturnType<typeof deleteProposal>, leaves: boolean) {
    setBusy(true);
    setProblem("");
    const result = await action().catch(() => ({ ok: false as const, message: "That wasn't saved. Check your connection and try again." }));
    if (!result.ok) { setProblem(result.message); setBusy(false); return; }
    if (leaves) return router.replace("/proposals");            // it isn't this person's page any more
    setBusy(false);
    dialog.current?.close();
    router.refresh();
  }

  return (
    <>
      {colleagues.length > 0 && <button type="button" className="button ghost small manage" title="Hand to a colleague" onClick={() => show("hand")}><Icon name="user" /><span>Hand to a colleague</span></button>}
      {canDelete && <button type="button" className="button danger ghost small manage" title="Delete" onClick={() => show("delete")}><Icon name="trash" /><span>Delete</span></button>}
      {/* The browser keeps the keyboard inside, closes on Escape and gives the focus back to the button. */}
      {open && (
        <dialog ref={dialog} className="modal" aria-labelledby="modal-title" onClose={() => { setOpen(null); setTo(""); }}
          onCancel={(e) => { if (busy) e.preventDefault(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="stack">
            <h2 id="modal-title">{open === "hand" ? "Hand to a colleague" : "Delete this proposal?"}</h2>
            {problem && <p className="notice" data-tone="coral" role="alert">{problem}</p>}
            {open === "hand" ? (
              <>
                <div className="field">
                  <label htmlFor="colleague">Who takes over?</label>
                  <span className="select">
                    <select id="colleague" autoFocus value={to} disabled={busy} onChange={(e) => setTo(e.target.value)}>
                      <option value="">Choose a colleague</option>
                      {colleagues.map((c) => <option key={c.id} value={c.id}>{c.email}</option>)}
                    </select>
                    <Icon name="down" />
                  </span>
                </div>
                <p className="note">{mine ? "You won't see it any more. " : ""}{name ? `The client still sees ${name}'s name until the notes are changed.` : ""}</p>
                <div className="actions">
                  <button type="button" className="button ghost" disabled={busy} onClick={close}>Cancel</button>
                  <button type="button" className="button" disabled={busy || !to} onClick={() => go(() => handOver(id, to), mine)}>{busy && <Spinner />}Hand over</button>
                </div>
              </>
            ) : (
              <>
                <p>This deletes the notes, material, every version and the history{sent ? ", and closes the client link" : ""}. It can&apos;t be undone.</p>
                {sent && <p className="note">The email itself stays in the mail account.</p>}
                <div className="actions">
                  <button type="button" className="button ghost" autoFocus disabled={busy} onClick={close}>Keep it</button>
                  <button type="button" className="button danger" disabled={busy} onClick={() => go(() => deleteProposal(id), true)}>{busy && <Spinner />}Delete for good</button>
                </div>
              </>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
