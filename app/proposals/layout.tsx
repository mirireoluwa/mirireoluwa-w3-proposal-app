import { Notifications } from "@/components/notifications";
import { SideNav } from "@/components/side-nav";
import { requireMember } from "@/lib/session";

export default async function ProposalsLayout({ children }: { children: React.ReactNode }) {
  const member = await requireMember();
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <SideNav email={member.email} role={member.role} />
      <Notifications />
      <main id="main" className="page">{children}</main>
    </div>
  );
}
