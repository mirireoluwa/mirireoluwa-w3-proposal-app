import Link from "next/link";
import { BackLink } from "./back-link";
import { Icon, type IconName } from "./icon";
import { LinkPending } from "./motion";

type Choice = { href: string; label: string; icon?: IconName; current: boolean };

/** The bar at the top of every page: where you are, the page's own button, the views to choose from, and the key facts.
    Same layout as the Week 2 dashboard. On small screens only the row of views stays on screen. */
export function TopBar({ crumb, title, side, views, viewsLabel, facts = [], back = false }: {
  crumb: string; title: string; side?: React.ReactNode; views: Choice[]; viewsLabel: string; facts?: [string, string][]; back?: boolean;
}) {
  return (
    <div className="topbar">
      <div className="topbar-title">
        {back && <BackLink />}
        <div>
          <p className="crumb">{crumb}</p>
          <h1 title={title}>{title}</h1>
        </div>
        {side}
      </div>
      <div className="topbar-views">
        <nav className="seg" aria-label={viewsLabel}>
          {views.map((v) => (
            <Link key={v.href} href={v.href} aria-current={v.current ? "page" : undefined}>
              {v.icon && <Icon name={v.icon} />}{v.label}<LinkPending />
            </Link>
          ))}
        </nav>
      </div>
      {facts.length > 0 && (
        <dl className="meta">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd title={value || undefined}>{value || "Not set"}</dd></div>)}</dl>
      )}
    </div>
  );
}
