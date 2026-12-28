"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActionBar, goTo, WritingBar } from "@/components/action-bar";
import { Spinner, WritingLines } from "@/components/motion";
import { ProposalText } from "@/components/proposal-text";
import { MAX_SECTION, SECTIONS, type Fact, type Review, type SectionKey, type Sections } from "@/lib/proposal";
import { restoreVersion, saveSection } from "../actions";

export type VersionRow = { number: number; what: string; when: string };
type Version = { number: number; cost: string | null; sections: Sections; facts: (Fact & { real: boolean })[]; questions: string[]; review: Review };
type Props = {
  id: string; canEdit: boolean; ready: boolean; running: boolean; version: Version | null; history: VersionRow[];
};
type Open = { section: SectionKey; mode: "edit" | "rewrite"; before: string; text: string };
type Undo = { section: SectionKey; before: string };

const NO_CONNECTION = "The connection dropped. If Claude was writing, it carries on without you, so wait a moment and reload.";

export function ProposalEditor({ id, canEdit, ready, running, version, history }: Props) {
  const router = useRouter();
  const [writing, setWriting] = useState<SectionKey | "all" | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [problem, setProblem] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [step, setStep] = useState(0);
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
    <WritingBar what={writing && writing !== "all" ? `rewriting ${SECTIONS.find((s) => s.key === writing)?.title}` : "writing"} timed={Boolean(writing)} />
  );
  const alert = problem && <p className="notice" data-tone="coral" role="alert">{problem}</p>;

  if (!version) {
    return (
      <div className="wrap work">
        {alert}
        {progress ? <><div className="drafting" aria-hidden="true">{SECTIONS.map((s, i) => <div key={s.key}><p>{s.title}</p><WritingLines from={i * 2} count={2 + (i % 2)} /></div>)}</div>{progress}</> : (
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
  const { mustFix, lookAt } = review;
  const at = Math.min(step, Math.max(mustFix.length - 1, 0));
  const current = mustFix.at(at);
  const edit = (key: SectionKey) => setOpen({ section: key, mode: "edit", before: sections[key], text: sections[key] });
  const choose = (to: number) => {
    setStep(to);
    const target = mustFix[to].section;
    if (target) goTo(`section-${target}`);
  };
  const whole = [...(canEdit ? [] : mustFix), ...lookAt].filter((i) => !i.section);
  return (
    <div className="wrap work">
      {alert}
      {whole.map((i) => <p key={i.message} className="notice" data-tone="yellow">{i.message}</p>)}
      <article className="proposal" aria-label="Proposal">
        {SECTIONS.map(({ key, title }) => {
          const mine = open?.section === key ? open : null;
          const wrong = mustFix.flatMap((i) => (i.section === key && i.claim ? [i.claim] : []));
          const look = lookAt.filter((i) => i.section === key);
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
              <div className="section-body">
                {mine?.mode === "edit" ? (
                  <div className="field">
                    <label className="visually-hidden" htmlFor={`edit-${key}`}>{title}</label>
                    <textarea id={`edit-${key}`} autoFocus rows={6} maxLength={MAX_SECTION} value={mine.text} onChange={(e) => setOpen({ ...mine, text: e.target.value })} aria-describedby={`edit-${key}-help`} />
                    <p className="field-hint" id={`edit-${key}-help`}>Start a line with “- ” to make a list.</p>
                  </div>
                ) : writing === key || writing === "all" || elsewhere ? <WritingLines /> : (
                  // Only text that changed gets a new key, so only that section moves.
                  <div key={sections[key]} className="reveal"><ProposalText text={sections[key]} wrong={wrong} /></div>
                )}
                {mine?.mode === "rewrite" && (
                  <div className="field">
                    <label htmlFor={`ask-${key}`}>What should change?</label>
                    <textarea id={`ask-${key}`} autoFocus rows={2} maxLength={500} value={mine.text} disabled={busy} onChange={(e) => setOpen({ ...mine, text: e.target.value })} aria-describedby={`ask-${key}-help`} />
                    <p className="field-hint" id={`ask-${key}-help`}>For example: make it shorter. New facts belong in the notes. The other sections stay as they are.</p>
                  </div>
                )}
                {undo?.section === key && !open && (
                  <p className="note" role="status">Rewritten. <button className="link-button" disabled={busy}
                    onClick={() => change(() => saveSection(id, key, sections[key], undo.before))}>Put the old text back</button></p>
                )}
              </div>
              <ul className="margin">
                {mustFix.map((issue, i) => issue.section === key && (
                  <li key={issue.message} data-tone="coral">
                    {canEdit && !open ? <button type="button" aria-pressed={i === at} onClick={() => choose(i)}>{issue.message}</button> : issue.message}
                  </li>
                ))}
                {look.map((issue) => <li key={issue.message} data-tone="lavender">{issue.message}</li>)}
              </ul>
            </section>
          );
        })}
      </article>

      <div className="behind">
        {questions.length > 0 && (
          <section aria-labelledby="questions-title"><h2 id="questions-title">Questions for the client</h2><ul>{questions.map((q) => <li key={q}>{q}</li>)}</ul></section>
        )}
        <section aria-labelledby="behind-title">
          <h2 id="behind-title">Behind this draft</h2>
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
          ) : <button className="link-button" disabled={busy || !ready} onClick={() => setConfirming(true)}>Write the whole draft again</button>)}
        </section>
      </div>

      {progress || (open ? (
        <ActionBar title={`${open.mode === "edit" ? "Editing" : "Rewriting"} ${SECTIONS.find((s) => s.key === open.section)?.title}`}
          message={open.mode === "edit" ? "Your changes are checked against the notes when you save." : "Claude rewrites this section only."}>
          <button className="button quiet" disabled={busy} onClick={() => { setOpen(null); setProblem(""); }}>Cancel</button>
          {open.mode === "edit"
            ? <button className="button" disabled={busy} onClick={() => change(() => saveSection(id, open.section, open.before, open.text))}>{saving && <Spinner />}Save</button>
            : <button className="button" disabled={busy} onClick={() => write(open.section, open.text)}>Rewrite section</button>}
        </ActionBar>
      ) : (
        <ActionBar done={!current} title={current ? `${mustFix.length} to fix before review` : "Matches your notes"}
          message={current?.message ?? "Every figure, date and address is in your notes or material. Read it through before review."}
          steps={{ at, count: mustFix.length, go: choose }}>
          {canEdit && current && (current.section === null ? <Link className="button" href={`/proposals/${id}`}>Open the notes</Link> : (
            <>
              <button type="button" className={current.claim ? "button quiet" : "button"} disabled={busy} onClick={() => edit(current.section!)}>Edit it</button>
              {current.claim && current.section !== "next_steps" && (
                <button type="button" className="button" disabled={busy || !ready}
                  onClick={() => write(current.section!, `Take out “${current.claim}”. It isn't in the notes. Don't replace it with another figure.`)}>Rewrite without it</button>
              )}
            </>
          ))}
        </ActionBar>
      ))}
    </div>
  );
}
