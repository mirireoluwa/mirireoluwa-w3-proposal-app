"use client";
import { useId, useState } from "react";
import { Findings, type Item } from "./findings";
import { Icon } from "./icon";

export type Group = { title: string | null; tone: string; items: Item[] };

/** The bar at the bottom of notes and proposal pages: the one next thing to do, with everything else a click away. */
export function ActionBar({ title, message, groups = [], children }: { title: string; message: string; groups?: Group[]; children?: React.ReactNode }) {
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
          {!shown && <p>{message}</p>}
        </div>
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
