"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { signOut } from "@/app/sign-in/actions";
import type { Role } from "@/lib/session";
import { Brand } from "./brand";
import { Icon } from "./icon";
import { FormButton, LinkPending } from "./motion";
import { NewProposalLink } from "./new-proposal-link";

/** The colour is the one the app uses when it is that person's turn. */
const ROLES: Record<Role, { name: string; tone: string }> = {
  salesperson: { name: "Salesperson", tone: "yellow" },
  approver: { name: "Approver", tone: "lavender" },
  admin: { name: "Admin", tone: "mint" },
};

/** Notes and proposals. On small screens their action bar takes the bottom of the screen, and the back arrow leads out. */
const DEEP = /^\/proposals\/(new|[0-9a-f-]{36})(\/|$)/;

export function SideNav({ email, role }: { email: string; role: Role }) {
  const path = usePathname();
  useEffect(() => { document.getElementById("account")?.hidePopover(); }, [path]);
  const tile = <span className="account-tile" data-tone={ROLES[role].tone} aria-hidden="true">{email.charAt(0).toUpperCase()}</span>;
  const account = (
    <>
      <p className="account">{tile}<span><b>{ROLES[role].name}</b><small title={email}>{email}</small></span></p>
      <form action={signOut}><FormButton className="sign-out" icon="out" label="Sign out" busy="Signing out…" /></form>
    </>
  );
  return (
    <header className="side">
      <Link href="/proposals" className="side-brand"><Brand /></Link>
      <nav aria-label="Main" data-hidden={DEEP.test(path) || undefined}>
        <p className="eyebrow">Workspace</p>
        <Link href="/proposals" aria-current={path === "/proposals" ? "page" : undefined}><Icon name="file" /><span>Proposals</span><LinkPending /></Link>
        {role !== "approver" && <NewProposalLink current={path.startsWith("/proposals/new")} />}
        <Link href="/proposals/activity" aria-current={path === "/proposals/activity" ? "page" : undefined}><Icon name="history" /><span>Activity</span><LinkPending /></Link>
      </nav>
      <div className="side-foot">{account}</div>
      {/* Small screens: the same details, behind the person's tile */}
      <button type="button" className="account-open" popoverTarget="account" aria-label="Your account">{tile}</button>
      <div id="account" className="account-menu" popover="auto">{account}</div>
    </header>
  );
}
