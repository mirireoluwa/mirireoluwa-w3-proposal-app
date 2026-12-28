"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { Icon } from "./icon";

const KEY = "list";
const HOME = "/proposals";
const never = () => () => {};
function lastList() {
  try {
    const saved = sessionStorage.getItem(KEY) ?? HOME;
    return saved === HOME || saved.startsWith(`${HOME}?`) ? saved : HOME;
  } catch { return HOME; }                       // storage can be switched off
}

/** On the list: remembers its filter, search and page for this tab. */
export function RememberList() {
  const path = usePathname();
  const query = useSearchParams().toString();
  useEffect(() => { try { sessionStorage.setItem(KEY, query ? `${path}?${query}` : path); } catch { /* back then leads to the first page */ } }, [path, query]);
  return null;
}

/** Back to the list as it was left. The browser's own Back would step through Notes and Proposal first. */
export function BackLink() {
  const href = useSyncExternalStore(never, lastList, () => HOME);
  return <Link href={href} className="button ghost small icon-only back" data-tip="Back" aria-label="Back to proposals"><Icon name="left" /></Link>;
}
