"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./icon";
import { LinkPending } from "./motion";

/** Every new proposal gets its own address. Making it here instead of on the server saves a trip,
    and lets the page start loading before the click. */
export function NewProposalLink({ className, current }: { className?: string; current?: boolean }) {
  const path = usePathname();
  const [href, setHref] = useState("/proposals/new");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a random address can't be made while rendering
  useEffect(() => setHref(`/proposals/new/${crypto.randomUUID()}`), [path]);
  return <Link className={className} href={href} prefetch={href.length > 20 ? null : false} aria-current={current ? "page" : undefined}><Icon name="filePlus" /><span>New proposal</span><LinkPending /></Link>;
}
