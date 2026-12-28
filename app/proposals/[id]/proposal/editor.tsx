"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActionBar, WritingBar } from "@/components/action-bar";
import { ProposalText } from "@/components/proposal-text";
import { MAX_SECTION, SECTIONS, type Fact, type Issue, type Review, type SectionKey, type Sections } from "@/lib/proposal";
import { restoreVersion, saveSection } from "../actions";

export type VersionRow = { number: number; what: string; when: string };
type Version = { number: number; cost: string | null; sections: Sections; facts: (Fact & { real: boolean })[]; questions: string[]; review: Review };
type Props = {
  id: string; canEdit: boolean; ready: boolean; running: boolean; version: Version | null; history: VersionRow[];
  heading: { client: string; salesperson: string; date: string };
};
type Open = { section: SectionKey; mode: "edit" | "rewrite"; before: string; text: string };
type Undo = { section: SectionKey; before: string };

const longDate = (iso: string) => iso && new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const NO_CONNECTION = "The connection dropped. If Claude was writing, it carries on without you, so wait a moment and reload.";

export function ProposalEditor({ id, canEdit, ready, running, version, history, heading }: Props) {
  const router = useRouter();
  const [writing, setWriting] = useState<SectionKey | "all" | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [problem, setProblem] = useState("");
  const [confirming, setConfirming] = useState(false);
  const claimed = useRef(false);

  // Started in another tab, or before a reload: check back until it's done.
  const elsewhere = running && !writing;
  useEffect(() => {
    if (!elsewhere) return;
    const timer = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(timer);
  }, [elsewhere, router]);

  // Warn before a reload or a closed tab throws away typing.
  const unsaved = Boolean(open && (open.mode === "edit" ? open.text !== open.before : open.text));
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const busy = Boolean(writing) || saving || running;

  async function write(section?: SectionKey, instruction = "") {
    if (claimed.current) return;                  // a second click before the screen updates
    claimed.current = true;
    setWriting(section ?? "all");
    setProblem("");
    setUndo(null);
    setConfirming(false);
    const before = section && version?.sections[section];
    try {
      const reply = await fetch(`/api/proposals/${id}/write`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ section, instruction }),
      });
      const result = await reply.json().catch(() => ({ ok: false, message: "The server stopped before answering. Reload the page to see where things stand." }));
      if (!result.ok) setProblem(result.message);
      else {
        setOpen(null);
        if (section && before !== undefined) setUndo({ section, before });
      }
    } catch {
      setProblem(NO_CONNECTION);
    }
    router.refresh();
    claimed.current = false;
    setWriting(null);
  }

  async function change(action: () => Promise<{ ok: true } | { ok: false; message: string }>) {
    setSaving(true);
    setProblem("");
    const result = await action().catch(() => ({ ok: false as const, message: "That wasn't saved. Check your connection and try again." }));
    if (result.ok) { setOpen(null); setUndo(null); router.refresh(); } else setProblem(result.message);
    setSaving(false);
  }

  const progress = (writing || elsewhere) && (
    <WritingBar what={writing && writing !== "all" ? `rewriting ${SECTIONS.find((s) => s.key === writing)?.title}` : "writing"} />
  );
  const alert = problem && <p className="notice" data-tone="red" role="alert">{problem}</p>;

  if (!version) {
    return (
      <div className="doc">
        {alert}
        {progress ? <>{SECTIONS.slice(0, 4).map((s) => <div key={s.key} className="skeleton" aria-hidden="true"><i /><i /><i /></div>)}{progress}</> : (
          <div className="empty">
            <h2>No draft yet</h2>
            {!canEdit ? <p>The salesperson hasn&apos;t written this proposal yet.</p>
              : ready ? <><p>Claude writes a first draft from your notes and material. Nothing goes to the client.</p>
                <button className="button" disabled={busy} onClick={() => write()}>Write the draft</button></>
              : <><p>Some notes are still missing.</p><Link className="button" href={`/proposals/${id}`}>Finish the notes</Link></>}
          </div>
        )}
      </div>
    );
  }

  const { sections, review, facts, questions } = version;
  const items = (issues: Issue[]) => issues.map((i) => ({ target: i.section && `section-${i.section}`, message: i.message }));
  const wrong = (key: SectionKey) => review.mustFix.flatMap((i) => (i.section === key && i.claim ? [i.claim] : []));
  const first = review.mustFix[0];
  const edit = (key: SectionKey) => setOpen({ section: key, mode: "edit", before: sections[key], text: sections[key] });
  return (
    <>
      <div className="doc">
        {alert}
        <article className="proposal" aria-label="Proposal">
          <header>
            <p className="proposal-title">Proposal for {heading.client}</p>
            <p className="note">Prepared by {heading.salesperson}, {longDate(heading.date)}</p>
          </header>
          {SECTIONS.map(({ key, title }) => {
            const mine = open?.section === key ? open : null;
            return (
              <section key={key} id={`section-${key}`} tabIndex={-1} aria-labelledby={`title-${key}`} aria-busy={writing === key || writing === "all"}>
                <div className="section-head">
                  <h2 id={`title-${key}`}>{title}</h2>
                  {canEdit && !open && (
                    <span className="section-tools">
                      <button className="link-button" disabled={busy} aria-label={`Edit ${title}`}
                        onClick={() => edit(key)}>Edit</button>
                      {key !== "next_steps" && <button className="link-button" disabled={busy || !ready} aria-label={`Rewrite ${title}`}
                        onClick={() => setOpen({ section: key, mode: "rewrite", before: sections[key], text: "" })}>Rewrite</button>}
                    </span>
                  )}
                </div>
                {mine?.mode === "edit" ? (
                  <div className="field">
                    <label className="visually-hidden" htmlFor={`edit-${key}`}>{title}</label>
                    <textarea id={`edit-${key}`} autoFocus rows={6} maxLength={MAX_SECTION} value={mine.text} onChange={(e) => setOpen({ ...mine, text: e.target.value })} aria-describedby={`edit-${key}-help`} />
                    <p className="field-hint" id={`edit-${key}-help`}>Start a line with “- ” to make a list.</p>
                  </div>
                ) : <ProposalText text={sections[key]} wrong={wrong(key)} />}
                {mine?.mode === "rewrite" && (
                  <div className="field">
                    <label htmlFor={`ask-${key}`}>What should change?</label>
                    <textarea id={`ask-${key}`} autoFocus rows={2} maxLength={500} value={mine.text} disabled={busy} onChange={(e) => setOpen({ ...mine, text: e.target.value })} aria-describedby={`ask-${key}-help`} />
                    <p className="field-hint" id={`ask-${key}-help`}>For example: make it shorter. New facts belong in the notes. The other sections stay as they are.</p>
                  </div>
                )}
                {mine && (
                  <div className="actions">
                    {mine.mode === "edit"
                      ? <button className="button" disabled={busy} onClick={() => change(() => saveSection(id, key, mine.before, mine.text))}>Save</button>
                      : <button className="button" disabled={busy} onClick={() => write(key, mine.text)}>{writing === key ? "Rewriting…" : "Rewrite section"}</button>}
                    <button className="link-button" disabled={busy} onClick={() => { setOpen(null); setProblem(""); }}>Cancel</button>
                  </div>
                )}
                {undo?.section === key && !open && (
                  <p className="note" role="status">Rewritten. <button className="link-button" disabled={busy}
                    onClick={() => change(() => saveSection(id, key, sections[key], undo.before))}>Put the old text back</button></p>
                )}
              </section>
            );
          })}
        </article>

        {progress || (!open && (
          <ActionBar title={first ? `${review.mustFix.length} to fix before review` : "Matches your notes"}
            message={first?.message ?? "Every figure, date and address is in your notes or material. Read it through before review."}
            groups={[{ title: null, tone: "red", items: items(review.mustFix) }, { title: "Worth checking", tone: "blue", items: items(review.lookAt) }]}>
            {canEdit && first && (first.section === null ? <Link className="button" href={`/proposals/${id}`}>Open the notes</Link> : (
              <>
                <button type="button" className={first.claim ? "button quiet" : "button"} disabled={busy} onClick={() => edit(first.section!)}>Edit it</button>
                {first.claim && first.section !== "next_steps" && (
                  <button type="button" className="button" disabled={busy || !ready}
                    onClick={() => write(first.section!, `Take out “${first.claim}”. It isn't in the notes. Don't replace it with another figure.`)}>Rewrite without it</button>
                )}
              </>
            ))}
          </ActionBar>
        ))}
      </div>

      <div className="doc after">
          {questions.length > 0 && (
            <section aria-labelledby="questions-title"><h2 id="questions-title">Questions for the client</h2><ul>{questions.map((q) => <li key={q}>{q}</li>)}</ul></section>
          )}
          {facts.length > 0 && (
            <details>
              <summary>Facts from your material ({facts.length})</summary>
              <dl className="sources">
                {facts.map((f, i) => (
                  <div key={i}><dt>{f.statement}</dt><dd>“{f.quote}”<br />{f.real ? f.source : `Not found in ${f.source}`}</dd></div>
                ))}
              </dl>
            </details>
          )}
          {history.length > 1 && (
            <details>
              <summary>Earlier versions ({history.length - 1})</summary>
              <ul className="history">
                {history.map((v) => (
                  <li key={v.number}>
                    <span>{v.number}. {v.what}<br /><time>{v.when}</time></span>
                    {v.number === version.number ? <span>Current</span> : canEdit && (
                      <button className="link-button" disabled={busy || Boolean(open)} aria-label={`Bring back version ${v.number}`}
                        onClick={() => change(() => restoreVersion(id, v.number, version.number))}>Bring back</button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {version.cost && <p className="note">This version: {version.cost}</p>}
          {canEdit && !open && (confirming ? (
            <div className="stack">
              <p>This replaces every section. Your current text stays under Earlier versions.</p>
              <div className="actions">
                <button className="button" disabled={busy} onClick={() => write()}>Replace the draft</button>
                <button className="link-button" onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </div>
          ) : <button className="link-button start" disabled={busy || !ready} onClick={() => setConfirming(true)}>Write the whole draft again</button>)}
      </div>
    </>
  );
}
