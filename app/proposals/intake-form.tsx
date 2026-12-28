"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { checkIntake, FIELDS, type FieldKey, type Finding, type Intake } from "@/lib/intake";
import { saveIntake, type Twin } from "./actions";

type SaveState = "idle" | "waiting" | "saving" | "saved" | "stale" | "locked" | "signed_out" | "not_allowed" | "failed";
const SAVE_DELAY = 1000;
const STOPPED: SaveState[] = ["stale", "locked", "not_allowed"];

const GROUPS = [
  { id: "client", title: "Client and call" },
  { id: "need", title: "What the client needs" },
  { id: "offer", title: "What we're offering" },
] as const;

const HINTS: Partial<Record<FieldKey, string>> = {
  client_needs_summary: "What they do today, what goes wrong, and who it affects.",
  goals_and_objectives: "The result they want, in their words.",
  project_scope: "What is included, and what isn't.",
  recommended_services: "One per line works well.",
  proposed_timeline: "For example: 6 weeks in two phases.",
  estimated_pricing: "Include the currency. A range is fine, like ₦2m to ₦3m.",
};
const INPUTS: Partial<Record<FieldKey, { type: string; autoComplete?: string }>> = {
  client_name: { type: "text", autoComplete: "off" }, client_email: { type: "email", autoComplete: "off" },
  company_name: { type: "text", autoComplete: "off" }, date_of_call: { type: "date" },
  salesperson_name: { type: "text", autoComplete: "name" },
};

export function IntakeForm(props: { clientKey: string; id: string | null; version: number | null; initial: Intake }) {
  const [fields, setFields] = useState(props.initial);
  const [touched, setTouched] = useState<Set<FieldKey>>(new Set());
  const [save, setSave] = useState<SaveState>(props.id ? "saved" : "idle");
  const [twin, setTwin] = useState<Twin | null>(null);

  // Refs, not state: the save loop must always see the latest text and version.
  const latest = useRef(props.initial);
  const row = useRef({ id: props.id, version: props.version });
  const dirty = useRef(false);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // One save at a time. Anything typed during a save goes into the next one.
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (busy.current || !dirty.current) return;
    busy.current = true;
    while (dirty.current) {
      dirty.current = false;
      setSave("saving");
      const result = await saveIntake({ clientKey: props.clientKey, ...row.current, fields: latest.current })
        .catch(() => ({ ok: false, code: "failed" }) as const);
      if (!result.ok) {
        dirty.current = true;
        setSave(result.code);
        busy.current = false;
        return;
      }
      row.current = { id: result.id, version: result.version };
      setTwin(result.twin);
    }
    busy.current = false;
    setSave("saved");
  }, [props.clientKey]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current || busy.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      // Leaving through a link inside the app: save what is left.
      if (!busy.current) void flush();
    };
  }, [flush]);

  function change(key: FieldKey, value: string) {
    latest.current = { ...latest.current, [key]: value };
    setFields(latest.current);
    dirty.current = true;
    if (STOPPED.includes(save)) return;
    if (!busy.current) setSave("waiting");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  }

  function leave(key: FieldKey) {
    setTouched((old) => new Set(old).add(key));
    if (!STOPPED.includes(save)) void flush();
  }

  const result = checkIntake(fields);
  const errorFor = (key: FieldKey) =>
    touched.has(key) || props.initial[key] ? result.blockers.find((b) => b.field === key)?.message : undefined;

  return (
    <>
      <div className="page-head">
        <h1>{fields.company_name.trim() || "New proposal"}</h1>
        <SaveLabel state={save} retry={flush} />
      </div>
      <SaveProblem state={save} retry={flush} reload={() => { dirty.current = false; window.location.reload(); }} />
      {twin && (
        <p className="notice" data-tone="yellow" role="status">
          You already have a proposal for this client and call date: <Link href={`/proposals/${twin.id}`}>{twin.company_name || "open it"}</Link>.
        </p>
      )}
      <div className="form-layout">
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          {GROUPS.map((group) => (
            <section key={group.id} aria-labelledby={`group-${group.id}`} className="form-group">
              <h2 id={`group-${group.id}`}>{group.title}</h2>
              {FIELDS.filter((f) => f.group === group.id).map((f) => {
                const error = errorFor(f.key);
                const hint = HINTS[f.key];
                const left = f.max - fields[f.key].length;
                const shared = {
                  id: f.key, name: f.key, value: fields[f.key], maxLength: f.key === "date_of_call" ? undefined : f.max,
                  "aria-invalid": Boolean(error), "aria-describedby": `${f.key}-help`,
                  onBlur: () => leave(f.key),
                  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(f.key, e.target.value),
                };
                return (
                  <div className="field" key={f.key}>
                    <label htmlFor={f.key}>{f.label}</label>
                    {INPUTS[f.key] ? <input {...shared} {...INPUTS[f.key]} /> : <textarea {...shared} rows={f.max > 2000 ? 5 : 2} />}
                    <p id={`${f.key}-help`} className={error ? "field-error" : "field-hint"}>
                      {error ?? (left <= f.max * 0.1 && f.max > 254 ? `${left} characters left` : hint)}
                    </p>
                  </div>
                );
              })}
            </section>
          ))}
        </form>
        <CheckPanel {...result} />
      </div>
    </>
  );
}

function SaveLabel({ state, retry }: { state: SaveState; retry: () => void }) {
  if (state === "failed") {
    return <p className="save-state" role="alert">Not saved. <button className="link-button" onClick={retry}>Try again</button></p>;
  }
  const words: Partial<Record<SaveState, string>> = { idle: "Saves as you type", waiting: "Saving…", saving: "Saving…", saved: "Saved" };
  return <p className="save-state" role="status">{words[state] ?? "Not saved"}</p>;
}

function SaveProblem({ state, retry, reload }: { state: SaveState; retry: () => void; reload: () => void }) {
  if (state === "stale") {
    return (
      <p className="notice" data-tone="coral" role="alert">
        Someone changed this proposal in another tab or window, so your last edits weren&apos;t saved. Copy anything you
        want to keep, then <button className="link-button" onClick={reload}>load the latest version</button>.
      </p>
    );
  }
  if (state === "signed_out") {
    return (
      <p className="notice" data-tone="coral" role="alert">
        You&apos;ve been signed out, so your last edits aren&apos;t saved yet. <a href="/sign-in" target="_blank">Sign in again in a new tab</a>, then
        come back here and <button className="link-button" onClick={retry}>save your edits</button>.
      </p>
    );
  }
  if (state === "locked") return <p className="notice" data-tone="coral" role="alert">This proposal has moved past drafting, so its notes can&apos;t be changed here.</p>;
  if (state === "not_allowed") return <p className="notice" data-tone="coral" role="alert">Your account can&apos;t write proposals.</p>;
  return null;
}

function CheckPanel({ blockers, gaps, checks }: { blockers: Finding[]; gaps: Finding[]; checks: Finding[] }) {
  const ready = blockers.length === 0;
  return (
    <aside className="checks" aria-labelledby="checks-title">
      <h2 id="checks-title">{ready ? "Ready to draft" : `${blockers.length} to add before drafting`}</h2>
      {ready && gaps.length + checks.length === 0 && <p>Everything Claude needs is here.</p>}
      <Findings title={null} items={blockers} tone="coral" />
      <Findings title="Will say “To confirm”" items={gaps} tone="yellow" />
      <Findings title="Worth checking" items={checks} tone="lavender" />
    </aside>
  );
}

function Findings({ title, items, tone }: { title: string | null; items: Finding[]; tone: string }) {
  if (items.length === 0) return null;
  return (
    <div className="findings">
      {title && <h3>{title}</h3>}
      <ul data-tone={tone}>
        {items.map((item) => (
          <li key={item.field + item.message}><a href={`#${item.field}`} onClick={(e) => {
            e.preventDefault();
            document.getElementById(item.field)?.focus();
          }}>{item.message}</a></li>
        ))}
      </ul>
    </div>
  );
}
