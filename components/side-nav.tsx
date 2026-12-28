"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { STAGES } from "@/lib/status";
import type { Role } from "@/lib/session";
import { Icon } from "./icon";
import { FormButton, LinkPending } from "./motion";

const ROLE_NAMES: Record<Role, string> = { salesperson: "Salesperson", approver: "Approver", admin: "Admin" };

export function SideNav({ email, role }: { email: string; role: Role }) {
  const path = usePathname();
  const links = [{ href: "/proposals", label: "Proposals", icon: "file" as "file" | "plus" }];
  if (role !== "approver") links.push({ href: "/proposals/new", label: "New proposal", icon: "plus" });
  return (
    <header className="side">
      <Link href="/proposals" className="side-brand">Koya proposals</Link>
      <nav aria-label="Main">
        {links.map((l) => (
          <Link key={l.href} href={l.href} prefetch={false}
            aria-current={path === l.href || (l.href.endsWith("/new") && path.startsWith(l.href)) ? "page" : undefined}><Icon name={l.icon} />{l.label}<LinkPending /></Link>
        ))}
      </nav>
      <section className="legend" aria-labelledby="legend-title">
        <h2 id="legend-title">Whose turn is it?</h2>
        <ul>{STAGES.slice(0, 4).map((s) => <li key={s.key} data-tone={s.tone}><Icon name={s.icon} />{s.about}</li>)}</ul>
      </section>
      <div className="side-foot">
        <p className="side-email">{email}</p>
        <p>{ROLE_NAMES[role]}</p>
        <form action={signOut}><FormButton className="link-button" label="Sign out" busy="Signing out…" /></form>
      </div>
    </header>
  );
}
