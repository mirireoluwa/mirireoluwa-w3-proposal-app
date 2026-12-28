"use client";
import { goTo } from "./action-bar";

export type Item = { target: string | null; message: string };

/** A short list of things to look at. Choosing one moves to the field or section it's about. */
export function Findings({ title, items, tone, onChoose }: { title: string | null; items: Item[]; tone: string; onChoose?: () => void }) {
  if (items.length === 0) return null;
  return (
    <div className="findings">
      {title && <h3>{title}</h3>}
      <ul data-tone={tone}>
        {items.map(({ target, message }) => (
          <li key={`${target}${message}`}>
            {target ? (
              <a href={`#${target}`} onClick={(e) => {
                e.preventDefault();
                onChoose?.();
                goTo(target);
              }}>{message}</a>
            ) : <span>{message}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
