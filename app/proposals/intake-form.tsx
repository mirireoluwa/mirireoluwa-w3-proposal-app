"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActionBar, goTo } from "@/components/action-bar";
import { Spinner, Tick } from "@/components/motion";
import { Icon } from "@/components/icon";
import { ProposalHead } from "@/components/proposal-head";
import { checkIntake, FIELDS, type FieldKey, type Finding, type Intake } from "@/lib/intake";
import type { Found } from "@/lib/from-document";
import type { Material } from "@/lib/proposal";
import { saveIntake, type Twin } from "./actions";
import { FillFromDocument } from "./fill-from-document";
import { Materials } from "./materials";
import { GROUPS, NotesGuide } from "./notes-guide";

type SaveState = "idle" | "waiting" | "saving" | "saved" | "stale" | "locked" | "signed_out" | "not_allowed" | "failed";
const SAVE_DELAY = 1000;
const STOPPED: SaveState[] = ["stale", "locked", "not_allowed"];

const HINTS: Partial<Record<FieldKey, string>> = {
  client_needs_summary: "What they do today, and what goes wrong.",
  goals_and_objectives: "The result they want.",
  project_scope: "What is included, and what isn't.",
  recommended_services: "One per line.",
  proposed_timeline: "For example: 6 weeks.",
  estimated_pricing: "For example: ₦4,500,000, or ₦2m to ₦3m.",
};
const INPUTS: Partial<Record<FieldKey, { type: string; autoComplete?: string }>> = {
  client_name: { type: "text", autoComplete: "off" }, client_email: { type: "email", autoComplete: "off" },
  company_name: { type: "text", autoComplete: "off" }, date_of_call: { type: "date" },
  salesperson_name: { type: "text", autoComplete: "name" },
};

export function IntakeForm(props: { clientKey: string; id: string | null; version: number | null; initial: Intake; materials: Material[]; twin?: Twin | null; actions?: React.ReactNode }) {
  const [fields, setFields] = useState(props.initial);
  const [touched, setTouched] = useState<Set<FieldKey>>(new Set());
  const [save, setSave] = useState<SaveState>(props.id ? "saved" : "idle");
  const [twin, setTwin] = useState<Twin | null>(props.twin ?? null);
  const [savedId, setSavedId] = useState(props.id);
  const [leaving, setLeaving] = useState(false);
  const [sources, setSources] = useState<Partial<Record<FieldKey, Found>>>({});   // the words a field was filled from
  const router = useRouter();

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
      setSavedId(result.id);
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

  /** Everything typed so far is saved, and there is a proposal to attach a document's reading to. */
  async function settled() {
    if (!row.current.id) dirty.current = true;
    await flush();
    while (busy.current) await new Promise((done) => setTimeout(done, 100));
    return dirty.current ? null : row.current.id;
  }

  /** Only fields that are blank right now. Anything typed while Claude was reading stays. */
  function apply(found: Found[]) {
    const filled = found.filter((f) => !latest.current[f.key].trim());
    for (const f of filled) change(f.key, f.value);
    setSources((old) => ({ ...old, ...Object.fromEntries(filled.map((f) => [f.key, f])) }));
    setTouched((old) => new Set([...old, ...filled.map((f) => f.key)]));
    return { filled, kept: found.filter((f) => !filled.includes(f)).map((f) => f.key) };
  }
  /** Clears what the document filled in, except where the person has changed it since. */
  function undo(found: Found[]) {
    const same = found.filter((f) => latest.current[f.key] === f.value);
    for (const f of same) change(f.key, "");
    setTouched((old) => new Set([...old].filter((key) => !same.some((f) => f.key === key))));
  }

  async function next() {
    // The proposal page reads the notes from the database, so the last edits go there first.
    // Leaving the last field has usually started a save already. Wait for that one instead of ignoring the click.
    setLeaving(true);
    if (await settled()) router.push(`/proposals/${row.current.id}/proposal`);
    else setLeaving(false);
  }

  const result = checkIntake(fields);
  const errorFor = (key: FieldKey) =>
    touched.has(key) || props.initial[key] ? result.blockers.find((b) => b.field === key)?.message : undefined;

  return (
    <>
      <ProposalHead intake={fields} about={fields.client_name.trim() ? `Notes from the call with ${fields.client_name.trim()}` : "Start with what the client told you"}
        id={savedId} current="notes"><SaveLabel state={save} retry={flush} />{props.actions}</ProposalHead>
      <div className="content">
      <SaveProblem state={save} retry={flush} reload={() => { dirty.current = false; window.location.reload(); }} />
      {twin && (
        <p className="notice" data-tone="yellow" role="status">
          {"colleague" in twin ? `${twin.colleague} already has a proposal for this client. Talk to them before you send another.`
            : <>You already have a proposal for this client and call date.<Link className="button ghost small" href={`/proposals/${twin.id}`}>Open {twin.company_name || "it"}</Link></>}
        </p>
      )}
      <div className="split">
        <div className="split-main">
        <FillFromDocument ready={settled} stopped={STOPPED.includes(save)} open={FIELDS.some((f) => !fields[f.key].trim())} apply={apply} undo={undo} />
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          {GROUPS.map((group) => (
            <section key={group.id} aria-labelledby={`group-${group.id}`} className="panel form-group">
              <header>
                <h2 id={`group-${group.id}`}><Icon name={group.icon} />{group.title}</h2>
              </header>
              <div className="fields">
              {FIELDS.filter((f) => f.group === group.id).map((f) => {
                const error = errorFor(f.key);
                const source = sources[f.key]?.value === fields[f.key] ? sources[f.key] : undefined;
                const hint = !source ? HINTS[f.key] : source.quote === source.value ? "From the document" : `From the document: “${source.quote}”`;
                const left = f.max - fields[f.key].length;
                const shared = {
                  id: f.key, name: f.key, value: fields[f.key], maxLength: f.key === "date_of_call" ? undefined : f.max,
                  "aria-invalid": Boolean(error), "aria-describedby": `${f.key}-help`,
                  onBlur: () => leave(f.key),
                  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(f.key, e.target.value),
                };
                return (
                  <div className={INPUTS[f.key] ? "field short" : "field"} key={f.key}>
                    <label htmlFor={f.key}>{f.label}</label>
                    {INPUTS[f.key] ? <input {...shared} {...INPUTS[f.key]} /> : <textarea {...shared} rows={f.max > 2000 ? 5 : 2} />}
                    <p id={`${f.key}-help`} className={error ? "field-error" : "field-hint"}>
                      {error ?? (left <= f.max * 0.1 && f.max > 254 ? `${left} characters left` : hint)}
                    </p>
                  </div>
                );
              })}
              </div>
            </section>
          ))}
        </form>
        <Materials id={savedId} items={props.materials} />
        </div>
        <NotesGuide fields={fields} />
      </div>
        <CheckBar {...result} next={next} leaving={leaving} />
      </div>
    </>
  );
}

function SaveLabel({ state, retry }: { state: SaveState; retry: () => void }) {
  if (state === "failed") {
    return <p className="save-state" role="alert">Not saved. <button className="button ghost small" onClick={retry}>Try again</button></p>;
  }
  const words: Partial<Record<SaveState, string>> = { idle: "Saves as you type", waiting: "Saving…", saving: "Saving…", saved: "Saved" };
  return (
    <p className="save-state" role="status">
      {(state === "waiting" || state === "saving") && <Spinner />}{state === "saved" && <Tick />}{words[state] ?? "Not saved"}
    </p>
  );
}

function SaveProblem({ state, retry, reload }: { state: SaveState; retry: () => void; reload: () => void }) {
  if (state === "stale") {
    return (
      <p className="notice" data-tone="coral" role="alert">
        This proposal changed in another tab, so your last edits weren&apos;t saved. Copy anything you want to keep first.<button className="button ghost small" onClick={reload}>Load the latest version</button>
      </p>
    );
  }
  if (state === "signed_out") {
    return (
      <p className="notice" data-tone="coral" role="alert">
        You&apos;ve been signed out, so your last edits aren&apos;t saved. Sign in, then come back and save.
        <a className="button ghost small" href="/sign-in" target="_blank">Sign in again</a>
        <button className="button ghost small" onClick={retry}>Save your edits</button>
      </p>
    );
  }
  if (state === "locked") return <p className="notice" data-tone="coral" role="alert">This proposal has moved past drafting, so its notes can&apos;t be changed here.</p>;
  if (state === "not_allowed") return <p className="notice" data-tone="coral" role="alert">Your account can&apos;t write proposals.</p>;
  return null;
}

function CheckBar({ blockers, gaps, checks, next, leaving }: { blockers: Finding[]; gaps: Finding[]; checks: Finding[]; next: () => void; leaving: boolean }) {
  const ready = blockers.length === 0;
  const items = (list: Finding[]) => list.map((f) => ({ target: f.field, message: f.message }));
  const message = !ready ? blockers[0].message
    : gaps.length > 0 ? `${gaps.length} missing ${gaps.length === 1 ? "detail" : "details"} will say “To confirm”.`
    : checks.length > 0 ? `${checks.length} worth checking first.` : "Everything Claude needs is here.";
  return (
    <ActionBar title={ready ? "Ready to draft" : `${blockers.length} to add before drafting`} message={message} groups={[
      { title: null, tone: "coral", items: items(blockers) },
      { title: "Will say “To confirm”", tone: "yellow", items: items(gaps) },
      { title: "Worth checking", tone: "lavender", items: items(checks) },
    ]}>
      {ready ? <button type="button" className="button" disabled={leaving} onClick={next}>{leaving && <Spinner />}Continue to the proposal</button>
        : <button type="button" className="button" onClick={() => goTo(blockers[0].field)}>Go to it</button>}
    </ActionBar>
  );
}
