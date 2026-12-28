"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import type { Role } from "@/lib/session";

const ROLE_NAMES: Record<Role, string> = { salesperson: "Salesperson", approver: "Approver", admin: "Admin" };

export function SideNav({ email, role }: { email: string; role: Role }) {
  const path = usePathname();
  const links = [{ href: "/proposals", label: "Proposals" }];
  if (role !== "approver") links.push({ href: "/proposals/new", label: "New proposal" });
  return (
    <header className="side">
      <Link href="/proposals" className="side-brand">Koya proposals</Link>
      <nav aria-label="Main">
        {links.map((l) => (
          <Link key={l.href} href={l.href} prefetch={false}
            aria-current={path === l.href || (l.href.endsWith("/new") && path.startsWith(l.href)) ? "page" : undefined}>{l.label}</Link>
        ))}
      </nav>
      <div className="side-foot">
        <p className="side-email">{email}</p>
        <p>{ROLE_NAMES[role]}</p>
        <form action={signOut}><button className="link-button">Sign out</button></form>
      </div>
    </header>
  );
}
