"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icon";
import { LinkPending } from "./motion";

export type Notice = { id: number; kind: "submitted" | "approved" | "changes_requested" | "sent" | "unconfirmed" | "reminder" | "handed_over"; by: string; at: string; read: boolean; proposal: string; company: string };

const SAYS: Record<Notice["kind"], { text: string; icon: IconName; tone: string }> = {
  submitted: { text: "Waiting for your review", icon: "eye", tone: "lavender" },
  approved: { text: "Approved, ready to send", icon: "done", tone: "mint" },
  changes_requested: { text: "Changes requested", icon: "message", tone: "yellow" },
  sent: { text: "Sent to the client", icon: "send", tone: "green" },
  reminder: { text: "Still waiting for your review", icon: "clock", tone: "lavender" },
  handed_over: { text: "Handed to you", icon: "user", tone: "yellow" },
  unconfirmed: { text: "Check if the email went out", icon: "alert", tone: "orange" },
};
const EVERY = 60_000;
const POP_UP = 8_000;
const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short" });

function ago(iso: string, now: number) {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  return day.format(new Date(iso));
}

/** The bell at the top right. It looks for news every minute while the tab is in view, and whenever a page opens. */
export function Notifications() {
  const path = usePathname();
  const [state, setState] = useState<{ unread: number; notices: Notice[]; at: number } | null>(null);
  const [failed, setFailed] = useState(false);
  // What arrived since the last look. Shown briefly, then only in the list.
  const [fresh, setFresh] = useState<Notice | null>(null);
  const newest = useRef<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const open = path.match(/^\/proposals\/([0-9a-f-]{36})/)?.[1];

  const load = useCallback(async () => {
    try {
      const reply = await fetch("/api/notifications");
      const result = await reply.json();
      setFailed(!result.ok);
      if (!result.ok) return;
      setState({ unread: result.unread, notices: result.notices, at: Date.now() });
      const top: Notice | undefined = result.notices[0];
      // Nothing pops up on the first look: that news isn't new, and the count already shows it.
      if (top && newest.current !== null && top.id > newest.current && !top.read) setFresh(top);
      newest.current = top?.id ?? 0;
    } catch { setFailed(true); }
  }, []);
  const markRead = useCallback(async (proposal: string | null) => {
    await fetch("/api/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proposal }) }).catch(() => {});
    await load();
  }, [load]);

  useEffect(() => {
    panel.current?.hidePopover();
    // Opening a proposal is reading its news, however the person got there.
    const first = setTimeout(() => (open ? markRead(open) : load()), 0);
    const look = () => { if (document.visibilityState === "visible") load(); };
    const timer = setInterval(look, EVERY);
    document.addEventListener("visibilitychange", look);
    return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [path, open, load, markRead]);

  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!fresh || held) return;
    const timer = setTimeout(() => setFresh(null), POP_UP);
    return () => clearTimeout(timer);
  }, [fresh, held]);

  const unread = state?.unread ?? 0;
  const groups = state ? [
    { title: "New", items: state.notices.filter((n) => !n.read) },
    { title: "Earlier", items: state.notices.filter((n) => n.read) },
  ].filter((g) => g.items.length > 0) : [];
  const row = (n: Notice, now: number) => (
    <Link href={`/proposals/${n.proposal}/proposal`} onClick={(e) => { setFresh(null); markRead(n.proposal); e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover(); }}>
      <span className="notice-icon" data-tone={SAYS[n.kind].tone}><Icon name={SAYS[n.kind].icon} /></span>
      <span className="notice-text"><strong>{n.company || "Company not entered"}</strong><span>{SAYS[n.kind].text}</span></span>
      <time dateTime={n.at}>{ago(n.at, now)}</time><LinkPending />
    </Link>
  );
  return (
    <>
      <button type="button" className="bell" popoverTarget="notifications" onClick={() => { setFresh(null); load(); }} aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
        <Icon name="bell" />{unread > 0 && <span key={unread} className="count" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
      </button>
      <div id="notifications" ref={panel} popover="auto" className="notifications" role="dialog" aria-labelledby="notifications-title">
        <div className="panel-head">
          <h2 id="notifications-title">Notifications</h2>
          {unread > 0 && <button type="button" className="button ghost small" onClick={() => markRead(null)}>Mark all read</button>}
        </div>
        {failed && <p className="note" role="alert">Couldn&apos;t check for news. It tries again every minute.</p>}
        {state && groups.length === 0 && <p className="note">Nothing yet. You&apos;ll hear here when a proposal needs you.</p>}
        {state && groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3 className="eyebrow">{g.title}</h3>
            <ul>{g.items.map((n) => <li key={n.id} data-read={n.read || undefined}>{row(n, state.at)}</li>)}</ul>
          </section>
        ))}
      </div>
      <div className="pop-up-place" role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
        {fresh && state && (
          <div className="pop-up" key={fresh.id}>
            {row(fresh, state.at)}
            <button type="button" className="pop-up-close" aria-label="Dismiss" onClick={() => { setFresh(null); setHeld(false); }}><Icon name="close" /></button>
          </div>
        )}
      </div>
    </>
  );
}
