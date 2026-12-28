"use client";
import { useId, useState } from "react";
import { Findings, type Item } from "./findings";
import { Icon } from "./icon";

export type Group = { title: string | null; tone: string; items: Item[] };

/** The floating bar on notes and proposal pages: the one next thing to do, with its buttons.
    `groups` adds a "Show all" list. `steps` adds arrows that walk through the items one by one. */
export function ActionBar({ title, message, groups = [], steps, children }: {
  title: string; message: string; groups?: Group[];
  steps?: { at: number; count: number; go: (to: number) => void }; children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const count = groups.reduce((sum, g) => sum + g.items.length, 0);
  // One item that the bar already names needs no list.
  const more = count > 1 || (count === 1 && groups.every((g) => g.items.every((i) => i.message !== message)));
  const shown = open && more;
  return (
    <section className="bar" aria-labelledby={`${id}-title`}>
      {shown && (
        <div className="bar-list" id={`${id}-list`}>
          {groups.map((g) => <Findings key={g.title ?? ""} {...g} onChoose={() => setOpen(false)} />)}
        </div>
      )}
      <div className="bar-row">
        <div className="bar-text">
          <h2 id={`${id}-title`}>{title}</h2>
          {!shown && <p aria-live="polite">{message}</p>}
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

/** The same bar while Claude works. */
export function WritingBar({ what }: { what: string }) {
  return (
    <div className="bar" role="status">
      <div className="bar-row">
        <div className="bar-text">
          <p className="bar-title"><span className="working" aria-hidden="true" />Claude is {what}</p>
          <p>This can take a minute or two. You can leave this page and come back.</p>
        </div>
      </div>
    </div>
  );
}

export function goTo(target: string) {
  const element = document.getElementById(target);
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "center" });
}
