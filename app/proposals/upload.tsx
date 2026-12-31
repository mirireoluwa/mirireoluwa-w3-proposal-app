"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";

const MAX = 4 * 1024 * 1024;
/** The answer of a route that takes a document, or a clear reason when the answer isn't ours (a host refusing a big file). */
export async function answerOf(reply: Response, otherwise: string) {
  return reply.json().catch(() => ({ ok: false, message: reply.status === 413 ? "That file is over 4 MB. Paste the part that matters instead." : otherwise }));
}

/** Choose a file, or paste text. `send` says whether it worked, so pasted text is only cleared once it has. */
export function Upload({ id, label, hint, busy, named, button, send, problem }: {
  id: string; label: string; hint: string; busy: boolean; named?: boolean; button: string;
  send: (form: FormData, name: string) => Promise<boolean>; problem: (message: string) => void;
}) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  async function choose(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX) problem(`${file.name} is over 4 MB. Paste the part that matters instead.`);
    else {
      const form = new FormData();
      form.set("file", file);
      await send(form, file.name);
    }
    // Emptied, so the same file can be chosen again after it is fixed.
    if (picker.current) picker.current.value = "";
  }
  // On a slow connection a file can be chosen before the page is ready to notice. Pick it up once it is.
  const catchUp = useEffectEvent(() => { void choose(picker.current?.files?.[0]); });
  useEffect(() => { catchUp(); }, []);

  async function paste() {
    const form = new FormData();
    form.set("name", name);
    form.set("text", text);
    if (await send(form, name.trim() || "your text")) { setText(""); setName(""); }
  }

  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-file`}>{label}</label>
        <input id={`${id}-file`} ref={picker} type="file" accept=".pdf,.docx,.txt,.md,.csv" disabled={busy} aria-describedby={`${id}-help`}
          onChange={(e) => void choose(e.target.files?.[0])} />
        <p id={`${id}-help`} className="field-hint">{hint}</p>
      </div>
      <details className="paste">
        <summary>Paste text instead</summary>
        <div className="stack">
          {named && (
            <div className="field">
              <label htmlFor={`${id}-name`}>Name</label>
              <input id={`${id}-name`} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label htmlFor={`${id}-text`}>{named ? "Text" : "Text from the document"}</label>
            <textarea id={`${id}-text`} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <button type="button" className="button" disabled={busy || !text.trim()} onClick={() => void paste()}>{button}</button>
        </div>
      </details>
    </>
  );
}
