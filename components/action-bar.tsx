"use client";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { Findings, type Item } from "./findings";
import { Icon } from "./icon";
import { Spinner, Tick } from "./motion";

export type Group = { title: string | null; tone: string; items: Item[] };

/** What just went wrong. The bar shows it above its buttons, because the top of the page is often scrolled out of view. */
export const BarProblem = createContext("");

/** The floating bar on notes and proposal pages: the one next thing to do, with its buttons.
    `form` sits above the row, for something to fill in first. `groups` adds a "Show all" list. `steps` adds arrows that walk through the items one by one. */
export function ActionBar({ title, message, done = false, groups = [], steps, form, children }: {
  title: string; done?: boolean; message: string; groups?: Group[];
  steps?: { at: number; count: number; go: (to: number) => void }; form?: React.ReactNode; children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const problem = useContext(BarProblem);
  const id = useId();
  const bar = useRef<HTMLElement>(null);
  const tall = Boolean(form);
  // On a phone at the top of the page, a tall bar would start with its buttons below the screen.
  useEffect(() => { if (tall) bar.current?.scrollIntoView({ block: "nearest" }); }, [tall]);
  const count = groups.reduce((sum, g) => sum + g.items.length, 0);
  // One item that the bar already names needs no list.
  const more = count > 1 || (count === 1 && groups.every((g) => g.items.every((i) => i.message !== message)));
  const shown = open && more;
  return (
    <section ref={bar} className="bar" aria-labelledby={`${id}-title`}>
      {shown && (
        <div className="bar-list" id={`${id}-list`}>
          {groups.map((g) => <Findings key={g.title ?? ""} {...g} onChoose={() => setOpen(false)} />)}
        </div>
      )}
      {form && <div className="bar-list">{form}</div>}
      {problem && <p className="notice" data-tone="coral" role="alert">{problem}</p>}
      <div className="bar-row">
        <div className="bar-text">
          <h2 id={`${id}-title`}>{done && <Tick />}{title}</h2>
          {!shown && <p aria-live="polite"><span key={message} className="swap">{message}</span></p>}
        </div>
        {steps && steps.count > 1 && (
          <div className="bar-steps">
            <button type="button" className="button quiet" aria-label="Previous fix" disabled={steps.at === 0} onClick={() => steps.go(steps.at - 1)}><Icon name="up" /></button>
            <span>{steps.at + 1}/{steps.count}</span>
            <button type="button" className="button quiet" aria-label="Next fix" disabled={steps.at === steps.count - 1} onClick={() => steps.go(steps.at + 1)}><Icon name="down" /></button>
          </div>
        )}
        {more && (
          <button type="button" className="button quiet" aria-expanded={shown} aria-controls={shown ? `${id}-list` : undefined} onClick={() => setOpen(!shown)}>
            {shown ? "Hide" : "Show all"}<Icon name={shown ? "down" : "up"} />
          </button>
        )}
        <div className="bar-actions">{children}</div>
      </div>
    </section>
  );
}

/** The same bar while Claude works. `timed` counts the seconds, when the work started on this screen. */
export function WritingBar({ what, timed }: { what: string; timed: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!timed) return;
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [timed]);
  return (
    <div className="bar" role="status">
      <div className="bar-row">
        <div className="bar-text">
          <p className="bar-title"><Spinner />Claude is {what}</p>
          <p>Up to two minutes. You can leave and come back.</p>
        </div>
        {timed && <span className="bar-time" aria-hidden="true">{seconds} s</span>}
      </div>
    </div>
  );
}

export function goTo(target: string) {
  const element = document.getElementById(target);
  element?.focus({ preventScroll: true });
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element?.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
}
