import { Icon } from "./icon";

/** The first letters of a company's name, so a long list can be scanned by shape. Decoration only: the name is always beside it. */
export function Monogram({ name }: { name: string }) {
  const letters = name.split(/\s+/).map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? "").join("").slice(0, 2).toUpperCase();
  return <span className="monogram" aria-hidden="true">{letters || <Icon name="file" />}</span>;
}
