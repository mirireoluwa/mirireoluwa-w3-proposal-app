"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/motion";
import { FIELDS, type FieldKey } from "@/lib/intake";
import type { Found, LeftOut } from "@/lib/from-document";
import { answerOf, Upload } from "./upload";

export type Filled = { name: string; filled: Found[]; kept: FieldKey[]; leftOut: LeftOut[]; orders: string | null };
const names = (keys: FieldKey[]) => FIELDS.filter((f) => keys.includes(f.key)).map((f) => f.label.toLowerCase()).join(", ");

/**
 * Reads a document into the notes. The form decides what goes in: only fields that are still blank
 * when the answer arrives, so nothing the person typed is ever replaced.
 */
export function FillFromDocument({ ready, stopped, open, apply, undo }: {
  ready: () => Promise<string | null>; stopped: boolean; open: boolean;
  apply: (found: Found[]) => { filled: Found[]; kept: FieldKey[] }; undo: (found: Found[]) => void;
}) {
  const [reading, setReading] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<Filled | null>(null);
  const running = useRef(false);
  // An answer that comes after the person has left the page must not change their notes behind their back.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  async function send(form: FormData, name: string) {
    if (running.current) return false;
    running.current = true;
    setReading(name);
    setMessage("");
    setResult(null);
    let done = false;
    try {
      const id = await ready();
      if (!id) setMessage("Your notes couldn't be saved, so the document wasn't read. Try again.");
      else {
        const answer = await answerOf(await fetch(`/api/proposals/${id}/read`, { method: "POST", body: form }), "The document couldn't be read. Try again.");
        if (!here.current) return false;
        if (answer.ok) {
          setResult({ name: answer.name, leftOut: answer.leftOut, orders: answer.orders, ...apply(answer.fill) });
          done = true;
        } else setMessage(answer.message);
      }
    } catch {
      setMessage("The document couldn't be read. Check your connection and try again.");
    }
    running.current = false;
    setReading("");
    return done;
  }

  // Kept on the page while it has something to say, even once every field is filled.
  if (!open && !result && !reading && !message) return null;
  return (
    <section className="panel form-group" aria-labelledby="fill-title">
      <header>
        <h2 id="fill-title"><Icon name="file" />Fill from a document</h2>
        <p className="note">Optional: call notes, an email or a brief.</p>
      </header>
      <div className="fields">
        {result && <Result {...result} undo={() => { undo(result.filled); setResult(null); }} />}
        {open && (
          <Upload id="fill" label="Document with the details" hint="Claude fills the blank fields. PDF, DOCX, TXT, MD or CSV, up to 4 MB." button="Fill the form"
            busy={Boolean(reading) || stopped} send={send} problem={(m) => { setResult(null); setMessage(m); }} />
        )}
        <p className="form-error" role="alert">{message}</p>
        {reading && <p className="field-hint" role="status"><Spinner /> Reading {reading}…</p>}
      </div>
    </section>
  );
}

function Result({ name, filled, kept, leftOut, orders, undo }: Filled & { undo: () => void }) {
  const notes = [
    kept.length > 0 && `Kept what you typed: ${names(kept)}.`,
    ...leftOut.map((l) => `Left ${names([l.key])} blank, because ${l.why}.`),
    orders && `“${orders}” reads like orders to an AI. Claude is told to ignore it, but check where this came from.`,
  ].filter((n): n is string => Boolean(n));
  return (
    <div className="read-result" role="status">
      <p><strong>{filled.length === 0 ? `Nothing new to fill in from ${name}.` : `${filled.length} ${filled.length === 1 ? "field" : "fields"} filled from ${name}.`}</strong>
        {filled.length > 0 && " Check each one before you draft."}</p>
      {notes.length > 0 && <ul>{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {filled.length > 0 && <button type="button" className="button ghost small" onClick={undo}>Undo</button>}
    </div>
  );
}
