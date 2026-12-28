"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icon";

export type Notice = { id: number; kind: "submitted" | "approved" | "changes_requested" | "sent" | "unconfirmed"; by: string; at: string; read: boolean; proposal: string; company: string };

const SAYS: Record<Notice["kind"], { text: string; icon: IconName; tone: string }> = {
  submitted: { text: "Waiting for your review", icon: "eye", tone: "lavender" },
  approved: { text: "Approved, ready to send", icon: "done", tone: "mint" },
  changes_requested: { text: "Changes requested", icon: "message", tone: "yellow" },
  sent: { text: "Sent to the client", icon: "send", tone: "green" },
  unconfirmed: { text: "Check if the email went out", icon: "alert", tone: "orange" },
};
const EVERY = 60_000;
const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short" });

function ago(iso: string, now: number) {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return day.format(new Date(iso));
}

/** The bell in the sidebar. It looks for news every minute while the tab is in view, and whenever a page opens. */
export function Notifications() {
  const path = usePathname();
  const [state, setState] = useState<{ unread: number; notices: Notice[]; at: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const open = path.match(/^\/proposals\/([0-9a-f-]{36})/)?.[1];

  const load = useCallback(async () => {
    try {
      const reply = await fetch("/api/notifications");
      const result = await reply.json();
      if (result.ok) setState({ unread: result.unread, notices: result.notices, at: Date.now() });
      setFailed(!result.ok);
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

  const unread = state?.unread ?? 0;
  return (
    <>
      <button type="button" className="bell" popoverTarget="notifications" onClick={load} aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
        <Icon name="bell" /><span className="bell-label">Notifications</span>{unread > 0 && <span className="count" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
      </button>
      <span className="visually-hidden" role="status">{unread > 0 ? `${unread} unread ${unread === 1 ? "notification" : "notifications"}` : ""}</span>
      <div id="notifications" ref={panel} popover="auto" className="notifications" role="dialog" aria-labelledby="notifications-title">
        <div className="panel-head">
          <h2 id="notifications-title">Notifications</h2>
          {unread > 0 && <button type="button" className="button ghost small" onClick={() => markRead(null)}>Mark all read</button>}
        </div>
        {failed && <p className="note" role="alert">Couldn&apos;t check for news. It tries again every minute.</p>}
        {state && state.notices.length === 0 ? <p className="note">Nothing yet. You&apos;ll hear here when a proposal needs you.</p> : (
          <ul>
            {state?.notices.map((n) => (
              <li key={n.id}>
                <Link href={`/proposals/${n.proposal}/proposal`} onClick={() => panel.current?.hidePopover()} data-unread={!n.read || undefined}>
                  <span className="notice-icon" data-tone={SAYS[n.kind].tone}><Icon name={SAYS[n.kind].icon} /></span>
                  <span>
                    <strong>{n.company || "Company not entered"}</strong>
                    <span>{SAYS[n.kind].text}{!n.read && <span className="visually-hidden"> (unread)</span>}</span>
                    <small>{[ago(n.at, state.at), n.by].filter(Boolean).join(" · ")}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
