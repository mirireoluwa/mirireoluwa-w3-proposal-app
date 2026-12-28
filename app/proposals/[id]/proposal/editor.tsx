"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActionBar, goTo, WritingBar } from "@/components/action-bar";
import { CopyButton } from "@/components/copy-button";
import { Icon } from "@/components/icon";
import { Spinner, WritingLines } from "@/components/motion";
import { ProposalText } from "@/components/proposal-text";
import { MAX_SECTION, SECTIONS, type Fact, type Issue, type Review, type SectionKey, type Sections } from "@/lib/proposal";
import type { Status } from "@/lib/status";
import { approve, askForChanges, closeClientLink, makeClientLink, restoreVersion, saveSection, submitForReview, takeBack } from "../actions";
import { ReviewPanel, type Asked, type ReviewStep } from "./review-panel";

export type VersionRow = { number: number; what: string; when: string };
type Version = { number: number; cost: string[]; sections: Sections; facts: (Fact & { real: boolean })[]; questions: string[]; review: Review };
type Props = {
  id: string; status: Status; mine: boolean; canEdit: boolean; ready: boolean; running: boolean; version: Version | null; history: VersionRow[];
  /** Set when this person may decide: the fingerprint of the exact text on this screen. */
  decide: string | null;
  steps: ReviewStep[]; asked: Asked | null;
  /** The client's private link, once it is made. Only the person who sends it has it. */
  link: { url: string; until: string } | null;
};
type Open = { section: SectionKey; mode: "edit" | "rewrite"; before: string; text: string };
type Undo = { section: SectionKey; before: string };

/** The review in three lines. Every problem falls in exactly one. */
const CHECKS: { label: string; fails: (issue: Issue) => boolean }[] = [
  { label: "Open gaps", fails: (i) => i.kind === "gap" },
  { label: "Figures and dates", fails: (i) => i.kind === "figure" },
  { label: "Quotes", fails: (i) => i.kind === "quote" },
];
const NO_CONNECTION = "The connection dropped. If Claude was writing, it carries on without you, so wait a moment and reload.";

export function ProposalEditor({ id, status, mine, canEdit, decide, ready, running, version, history, steps, asked, link }: Props) {
  const router = useRouter();
  const [writing, setWriting] = useState<SectionKey | "all" | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [problem, setProblem] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [step, setStep] = useState(0);
  // An approver's notes, before they are sent. A section is in here once its note is opened.
  const [notes, setNotes] = useState<Partial<Sections>>({});
  const [comment, setComment] = useState("");
  const [asking, setAsking] = useState(false);
  const claimed = useRef(false);

  // Started in another tab, or before a reload: check back until it's done.
  const elsewhere = running && !writing;
  useEffect(() => {
    if (!elsewhere) return;
    const timer = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(timer);
  }, [elsewhere, router]);

  // Warn before a reload or a closed tab throws away typing.
  const written = Object.values(notes).filter((n) => n.trim()).length;
  const unsaved = Boolean(open && (open.mode === "edit" ? open.text !== open.before : open.text)) || written > 0 || Boolean(comment.trim());
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    // Links inside the app don't count as leaving for the browser, so they get the same question here.
    const ask = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!window.confirm("Leave without saving? What you typed here will be lost.")) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", ask, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", ask, true); };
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
    if (result.ok) { setOpen(null); setUndo(null); setConfirming(false); router.refresh(); } else setProblem(result.message);
    setSaving(false);
  }

  const progress = (writing || elsewhere) && (
    <WritingBar what={writing && writing !== "all" ? `rewriting ${SECTIONS.find((s) => s.key === writing)?.title}` : "writing"} timed={Boolean(writing)} />
  );
  const alert = problem && <p className="notice" data-tone="coral" role="alert">{problem}</p>;

  if (!version) {
    return (
      <div className="content">
        {alert}
        {progress ? <><div className="panel drafting" aria-hidden="true">{SECTIONS.map((s, i) => <div key={s.key}><p>{s.title}</p><WritingLines from={i * 2} count={2 + (i % 2)} /></div>)}</div>{progress}</> : (
          <div className="panel empty">
            <h2>No draft yet</h2>
            {!canEdit ? <p>The salesperson hasn&apos;t written this proposal yet.</p>
              : ready ? <><p>Claude writes it from your notes. Nothing goes to the client.</p>
                <button className="button" disabled={busy} onClick={() => write()}><Icon name="sparkles" />Write the draft</button>
                <ul className="promises">
                  <li><Icon name="shield" /><span><strong>Checked</strong>Figures that aren&apos;t in your notes get flagged</span></li>
                  <li><Icon name="help" /><span><strong>No guessing</strong>Gaps are marked “To confirm”</span></li>
                  <li><Icon name="history" /><span><strong>Nothing lost</strong>Every version is kept</span></li>
                </ul></>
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
    <div className="content">
      {alert}
      {whole.map((i) => <p key={i.message} className="notice" data-tone="yellow">{i.message}</p>)}
      <div className="split">
      <article className="panel proposal split-main" aria-label="Proposal">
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
                    <button className="button ghost small icon-only" data-tip="Edit" disabled={busy} aria-label={`Edit ${title}`}
                      onClick={() => edit(key)}><Icon name="pencil" /></button>
                    {key !== "next_steps" && <button className="button ghost small icon-only" data-tip="Rewrite" disabled={busy || !ready} aria-label={`Rewrite ${title}`}
                      onClick={() => setOpen({ section: key, mode: "rewrite", before: sections[key], text: "" })}><Icon name="wand" /></button>}
                  </span>
                )}
                {decide && notes[key] === undefined && (
                  <span className="section-tools">
                    <button className="button ghost small icon-only" data-tip="Add a note" disabled={busy} aria-label={`Add a note on ${title}`}
                      onClick={() => setNotes({ ...notes, [key]: "" })}><Icon name="message" /></button>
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
                    <p className="field-hint" id={`ask-${key}-help`}>For example: make it shorter. New facts go in the notes.</p>
                  </div>
                )}
                {decide && notes[key] !== undefined && (
                  <div className="field">
                    <label htmlFor={`note-${key}`}>What should change here?</label>
                    <textarea id={`note-${key}`} autoFocus rows={2} maxLength={1000} value={notes[key]} disabled={busy} onChange={(e) => setNotes({ ...notes, [key]: e.target.value })} />
                    <p className="actions"><button className="button ghost small" disabled={busy} aria-label={`Remove the note on ${title}`}
                      onClick={() => setNotes(Object.fromEntries(Object.entries(notes).filter(([k]) => k !== key)))}>Remove note</button></p>
                  </div>
                )}
                <ul className="margin">
                  {asked?.notes[key] && <li data-tone="lavender"><Icon name="message" /><span><strong>{asked.by} asked:</strong> {asked.notes[key]}</span></li>}
                  {mustFix.map((issue, i) => issue.section === key && (
                    <li key={issue.message} data-tone="coral">
                      {canEdit && !open ? <button type="button" aria-pressed={i === at} onClick={() => choose(i)}><Icon name="alert" />{issue.message}</button> : <><Icon name="alert" />{issue.message}</>}
                    </li>
                  ))}
                  {look.map((issue) => <li key={issue.message} data-tone="lavender"><Icon name="eye" />{issue.message}</li>)}
                </ul>
                {undo?.section === key && !open && (
                  <p className="note" role="status">Rewritten.<button className="button ghost small" disabled={busy}
                    onClick={() => change(() => saveSection(id, key, sections[key], undo.before))}>Put the old text back</button></p>
                )}
              </div>
            </section>
          );
        })}
      </article>

      <aside className="aside" aria-label="About this draft">
        <ReviewPanel status={status} steps={steps} asked={asked} deciding={Boolean(decide)} />
        {link && (
          <section className="panel" data-tone="mint" aria-labelledby="link-title">
            <h2 id="link-title">Client link</h2>
            <p className="note">Shows only the approved text. Works until {link.until}.</p>
            <div className="actions">
              <CopyButton label="Copy link" text={link.url} />
              <a className="button ghost small" href={`${link.url}/pdf`}><Icon name="download" />PDF</a>
              <button className="button ghost small" disabled={busy} onClick={() => change(() => closeClientLink(id))}>Close link</button>
            </div>
          </section>
        )}
        <section className="panel" data-tone={mustFix.length === 0 ? "mint" : "coral"} aria-labelledby="checked-title">
          <h2 id="checked-title">{mustFix.length === 0 ? "Checks passed" : `${mustFix.length} to fix`}</h2>
          <ul className="checks">
            {CHECKS.map(({ label, fails }) => {
              const count = mustFix.filter((i) => fails(i)).length;
              return <li key={label}><Icon name={count ? "alert" : "done"} />{label}<small>{count || "OK"}</small></li>;
            })}
          </ul>
        </section>
        {questions.length > 0 && (
          <section className="panel" data-tone="yellow" aria-labelledby="questions-title">
            <h2 id="questions-title">Questions for the client</h2>
            <ol className="numbered">{questions.map((q) => <li key={q}>{q}</li>)}</ol>
            <CopyButton label={questions.length === 1 ? "Copy question" : "Copy all"} text={questions.map((q, i) => (questions.length > 1 ? `${i + 1}. ${q}` : q)).join("\n")} />
          </section>
        )}
        <section className="panel" aria-labelledby="behind-title">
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
                      <button className="button ghost small" disabled={busy || Boolean(open)} aria-label={`Bring back version ${v.number}`}
                        onClick={() => change(() => restoreVersion(id, v.number, version.number))}>Bring back</button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {version.cost.length > 0 && <ul className="badges" aria-label="How this version was written">{version.cost.map((c) => <li key={c} className="badge">{c}</li>)}</ul>}
          {canEdit && !open && (confirming ? (
            <div className="stack">
              <p>This replaces every section. The current text is kept.</p>
              <div className="actions">
                <button className="button" disabled={busy} onClick={() => write()}>Replace the draft</button>
                <button className="button ghost small" onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </div>
          ) : <button className="button ghost small" disabled={busy || !ready} onClick={() => setConfirming(true)}><Icon name="sparkles" />Write the whole draft again</button>)}
        </section>
      </aside>
      </div>

      {progress || (open ? (
        <ActionBar title={`${open.mode === "edit" ? "Editing" : "Rewriting"} ${SECTIONS.find((s) => s.key === open.section)?.title}`}
          message={open.mode === "edit" ? "Checked against the notes when you save." : "Claude rewrites this section only."}>
          <button className="button quiet" disabled={busy} onClick={() => { setOpen(null); setProblem(""); }}>Cancel</button>
          {open.mode === "edit"
            ? <button className="button" disabled={busy} onClick={() => change(() => saveSection(id, open.section, open.before, open.text))}>{saving && <Spinner />}Save</button>
            : <button className="button" disabled={busy} onClick={() => write(open.section, open.text)}>Rewrite section</button>}
        </ActionBar>
      ) : canEdit ? (
        <ActionBar done={!current} title={current ? `${mustFix.length} to fix before review` : "Matches your notes"}
          message={current?.message ?? "Read it through, then submit it to a colleague."}
          steps={{ at, count: mustFix.length, go: choose }}>
          {!current ? <button className="button" disabled={busy} onClick={() => change(() => submitForReview(id))}>{saving && <Spinner />}Submit for review</button>
            : current.section === null ? <Link className="button" href={`/proposals/${id}`}>Open the notes</Link> : (
            <>
              <button type="button" className={current.claim ? "button quiet" : "button"} disabled={busy} onClick={() => edit(current.section!)}>Edit it</button>
              {current.claim && current.section !== "next_steps" && (
                <button type="button" className="button" disabled={busy || !ready}
                  onClick={() => write(current.section!, `Take out “${current.claim}”. It isn't in the notes. Don't replace it with another figure.`)}>Rewrite without it</button>
              )}
            </>
          )}
        </ActionBar>
      ) : decide ? (
        <ActionBar title={asking ? "Send it back" : written > 0 ? `${written} ${written === 1 ? "note" : "notes"} ready to send` : status === "approved" ? "Approved" : "Read it, then decide"}
          done={status === "approved" && !asking && written === 0}
          message={asking ? "The salesperson sees your notes beside each section."
            : written > 0 ? "Remove your notes if you'd rather approve it."
            : status === "approved" ? "You can still ask for changes until it's sent."
            : mustFix.length > 0 ? `It can't be approved yet: ${mustFix[0].message}` : "To ask for a change, add a note beside a section."}
          form={asking && (
            <div className="field">
              <label htmlFor="comment">What should change overall?{written > 0 && " (optional)"}</label>
              <textarea id="comment" autoFocus rows={2} maxLength={2000} value={comment} disabled={busy} onChange={(e) => setComment(e.target.value)} />
            </div>
          )}>
          {asking ? (
            <>
              <button className="button quiet" disabled={busy} onClick={() => { setAsking(false); setComment(""); setProblem(""); }}>Cancel</button>
              <button className="button" disabled={busy || (written === 0 && !comment.trim())}
                onClick={() => change(() => askForChanges(id, decide, { comment, notes: notes as Record<string, string> }))}>{saving && <Spinner />}Request changes</button>
            </>
          ) : (
            <>
              <button className={written > 0 ? "button" : "button quiet"} disabled={busy} onClick={() => setAsking(true)}>Ask for changes</button>
              {status === "in_review" && written === 0 && (
                <button className="button" disabled={busy || mustFix.length > 0} onClick={() => change(() => approve(id, decide))}>{saving && <Spinner />}Approve</button>
              )}
            </>
          )}
        </ActionBar>
      ) : status === "in_review" ? (
        <ActionBar title="With a colleague" message={mine ? "The text is locked while they read it." : "Waiting for an approver to read it."}>
          {mine && <button className="button quiet" disabled={busy} onClick={() => change(() => takeBack(id, "in_review"))}>{saving && <Spinner />}Take it back</button>}
        </ActionBar>
      ) : status === "approved" ? (
        <ActionBar done title={confirming ? "Cancel the approval?" : "Approved"}
          message={confirming ? `A colleague will need to approve it again.${link ? " The client link stops working." : ""}` : "This exact text is cleared for the client."}>
          {mine && (confirming ? (
            <>
              <button className="button quiet" disabled={busy} onClick={() => setConfirming(false)}>Keep it</button>
              <button className="button" disabled={busy} onClick={() => change(() => takeBack(id, "approved"))}>{saving && <Spinner />}Reopen it</button>
            </>
          ) : (
            <>
              <button className="button quiet" disabled={busy} onClick={() => setConfirming(true)}>Change it</button>
              {link ? <a className="button" href={link.url} target="_blank" rel="noreferrer">Open client page</a>
                : <button className="button" disabled={busy} onClick={() => change(() => makeClientLink(id))}>{saving && <Spinner />}Make client link</button>}
            </>
          ))}
        </ActionBar>
      ) : null)}
    </div>
  );
}
