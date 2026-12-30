"use client";
import { useLinkStatus } from "next/link";
import { useFormStatus } from "react-dom";
import { Icon, type IconName } from "./icon";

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
export function FormButton({ label, busy, className, icon }: { label: string; busy: string; className: string; icon?: IconName }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending}>{pending ? <Spinner /> : icon && <Icon name={icon} />}{pending ? busy : label}</button>;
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
