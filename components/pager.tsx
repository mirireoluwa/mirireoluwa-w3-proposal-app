import Link from "next/link";
import { LinkPending } from "./motion";

/** "11–20 of 34" with Previous and Next. The list stays where it is on screen, so the buttons don't move away from the pointer. */
export function Pager({ label, page, perPage, shown, total, href }: { label: string; page: number; perPage: number; shown: number; total: number; href: (page: number) => string }) {
  if (total <= perPage) return null;
  const first = (page - 1) * perPage + 1;
  const step = (name: string, to: number, exists: boolean) => exists
    ? <Link className="button ghost small" href={href(to)} scroll={false}>{name}<LinkPending /></Link>
    : <button type="button" className="button ghost small" disabled>{name}</button>;
  return (
    <nav className="pager" aria-label={label}>
      <p aria-live="polite">{first}–{first + shown - 1} of {total}</p>
      {step("Previous", page - 1, page > 1)}
      {step("Next", page + 1, page * perPage < total)}
    </nav>
  );
}

/** A page number from the address bar, where anything can be typed. */
export const pageNumber = (value: unknown) => Math.min(Math.max(Math.floor(Number(value)) || 1, 1), 10_000);
