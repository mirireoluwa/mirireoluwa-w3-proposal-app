"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/motion";
import { suspiciousText, type Material } from "@/lib/proposal";
import { removeMaterial } from "./[id]/actions";

/** Supporting material: past proposals, case notes, a client's brief. */
export function Materials({ id, items }: { id: string | null; items: Material[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  async function add(form: FormData) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const reply = await fetch(`/api/proposals/${id}/materials`, { method: "POST", body: form });
      const result = await reply.json().catch(() => ({ ok: false, message: reply.status === 413 ? "That file is over 4 MB. Paste the part that matters instead." : "The material couldn't be added. Try again." }));
      if (result.ok) { setText(""); setName(""); router.refresh(); } else setMessage(result.message);
    } catch {
      setMessage("The material couldn't be added. Check your connection and try again.");
    }
    if (picker.current) picker.current.value = "";
    setBusy(false);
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
        <p className="note">Optional. A past proposal, a case study or the client&apos;s brief gives Claude more to work with.</p>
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
                    {orders && <p className="field-hint">This contains “{orders}”, which reads like orders to an AI. Claude is told to ignore it, but check where the file came from.</p>}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="field">
            <label htmlFor="material-file">Upload a PDF or text file</label>
            <input id="material-file" ref={picker} type="file" accept=".pdf,.txt,.md,.csv" disabled={busy} aria-describedby="material-help"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 4 * 1024 * 1024) { setMessage(`${file.name} is over 4 MB. Paste the part that matters instead.`); e.target.value = ""; return; }
                const form = new FormData();
                form.set("file", file);
                void add(form);
              }} />
            <p id="material-help" className="field-hint">PDF, TXT, MD or CSV, up to 4 MB.</p>
          </div>
          <details className="paste">
            <summary>Paste text instead</summary>
            <div className="stack">
              <div className="field">
                <label htmlFor="material-name">Name</label>
                <input id="material-name" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="material-text">Text</label>
                <textarea id="material-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
              </div>
              <button type="button" className="button" disabled={busy || !text.trim()} onClick={() => {
                const form = new FormData();
                form.set("name", name);
                form.set("text", text);
                void add(form);
              }}>Add text</button>
            </div>
          </details>
          <p className="form-error" role="alert">{message}</p>
          {busy && <p className="field-hint" role="status"><Spinner /> Working…</p>}
        </>
      )}
      </div>
    </section>
  );
}
