"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import type { Role } from "@/lib/session";
import { Brand } from "./brand";
import { Icon } from "./icon";
import { FormButton, LinkPending } from "./motion";
import { NewProposalLink } from "./new-proposal-link";

const ROLE_NAMES: Record<Role, string> = { salesperson: "Salesperson", approver: "Approver", admin: "Admin" };

/** Notes and proposals. On small screens their action bar takes the bottom of the screen, and the back arrow leads out. */
const DEEP = /^\/proposals\/(new|[0-9a-f-]{36})(\/|$)/;

export function SideNav({ email, role }: { email: string; role: Role }) {
  const path = usePathname();
  return (
    <header className="side">
      <Link href="/proposals" className="side-brand"><Brand /></Link>
      <nav aria-label="Main" data-hidden={DEEP.test(path) || undefined}>
        <p className="eyebrow">Workspace</p>
        <Link href="/proposals" aria-current={path === "/proposals" ? "page" : undefined}><Icon name="file" /><span>Proposals</span><LinkPending /></Link>
        {role !== "approver" && <NewProposalLink current={path.startsWith("/proposals/new")} />}
        <Link href="/proposals/activity" aria-current={path === "/proposals/activity" ? "page" : undefined}><Icon name="history" /><span>Activity</span><LinkPending /></Link>
      </nav>
      <div className="side-foot">
        <p><b title={email}>{email}</b><small>{ROLE_NAMES[role]}</small></p>
        <form action={signOut}><FormButton className="button outline small" label="Sign out" busy="Signing out…" /></form>
      </div>
    </header>
  );
}
