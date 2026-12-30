"use client";
import { Icon } from "@/components/icon";

/** What a client sees when their proposal can't be loaded. The team's own error page talks about an admin, which means nothing to them. */
export default function ClientError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="client-closed">
      <p className="client-brand"><span className="logo" aria-hidden="true">K</span>Koya Talent</p>
      <h1>Your proposal couldn&apos;t load</h1>
      <p>This is a problem on our side. Try again in a minute, or tell the person who sent it.</p>
      <button className="button" onClick={reset}><Icon name="refresh" />Try again</button>
    </main>
  );
}
