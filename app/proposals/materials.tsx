"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/motion";
import { suspiciousText, type Material } from "@/lib/proposal";
import { removeMaterial } from "./[id]/actions";
import { answerOf, Upload } from "./upload";

/** Supporting material: past proposals, case notes, a client's brief. */
export function Materials({ id, items }: { id: string | null; items: Material[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function add(form: FormData) {
    if (busy) return false;
    setBusy(true);
    setMessage("");
    let added = false;
    try {
      const result = await answerOf(await fetch(`/api/proposals/${id}/materials`, { method: "POST", body: form }), "The material couldn't be added. Try again.");
      added = result.ok;
      if (added) router.refresh(); else setMessage(result.message);
    } catch {
      setMessage("The material couldn't be added. Check your connection and try again.");
    }
    setBusy(false);
    return added;
  }

  async function remove(material: string) {
    setBusy(true);
    const result = await removeMaterial(id!, material).catch(() => ({ ok: false as const, message: "That wasn't removed. Try again." }));
    setMessage(result.ok ? "" : result.message);
    if (result.ok) router.refresh();
    setBusy(false);
  }

  return (
    <section className="panel form-group" aria-labelledby="material-title">
      <header>
        <h2 id="material-title"><Icon name="clip" />Supporting material</h2>
        <p className="note">Optional: a past proposal, case study or brief.</p>
      </header>
      <div className="fields">
      {!id ? <p className="field-hint">You can add material once the first field is saved.</p> : (
        <>
          {items.length > 0 && (
            <ul className="rows">
              {items.map((m) => {
                const orders = suspiciousText(m);
                return (
                  <li key={m.id} className="material">
                    <details>
                      <summary>{m.name}</summary>
                      <p className="material-text" tabIndex={0}>{m.body}</p>
                    </details>
                    <button type="button" className="button ghost small" disabled={busy} onClick={() => remove(m.id)} aria-label={`Remove ${m.name}`}>Remove</button>
                    {orders && <p className="field-hint">“{orders}” reads like orders to an AI. Claude is told to ignore it, but check where this came from.</p>}
                  </li>
                );
              })}
            </ul>
          )}
          <Upload id="material" label="Upload a PDF, Word or text file" hint="PDF, DOCX, TXT, MD or CSV, up to 4 MB." button="Add text" named busy={busy} send={add} problem={setMessage} />
          <p className="form-error" role="alert">{message}</p>
          {busy && <p className="field-hint" role="status"><Spinner /> Working…</p>}
        </>
      )}
      </div>
    </section>
  );
}
