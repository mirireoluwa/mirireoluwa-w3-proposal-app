"use client";
import { useLinkStatus } from "next/link";
import { useFormStatus } from "react-dom";

/** The turning ring for buttons and short waits. Always sits beside words that say what is happening. */
export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/** Inside a <Link>: a moving line while the next page loads. It waits a moment, so fast pages never flicker. */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="pending" aria-hidden="true" /> : null;
}

/** Inside a <form>: a button that shows its own progress. */
export function FormButton({ label, busy, className }: { label: string; busy: string; className: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending}>{pending && <Spinner />}{pending ? busy : label}</button>;
}

/** A tick that draws itself. */
export function Tick() {
  return (
    <svg className="icon tick" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 13l4 4L19 7" pathLength={1} />
    </svg>
  );
}

/** Lines of text being written, for the parts Claude is working on. */
export function WritingLines({ count = 3, from = 0 }: { count?: number; from?: number }) {
  return (
    <div className="lines" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => <i key={i} style={{ "--i": from + i } as React.CSSProperties} />)}
    </div>
  );
}

/** The sign-in graphic: one proposal travels through the four stages, picks up its approval, and stops at Sent. */
export function Journey() {
  return (
    <span className="journey" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
        <path className="journey-sheet" d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5v5h5" />
        <path className="journey-line" d="M8 9h3" pathLength={1} />
        <path className="journey-line" d="M8 12.5h8" pathLength={1} />
        <path className="journey-tick" d="M8.5 17l2 2 4-4" pathLength={1} />
      </svg>
    </span>
  );
}
