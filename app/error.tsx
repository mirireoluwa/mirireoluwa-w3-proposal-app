"use client";
import { Icon } from "@/components/icon";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="message-page">
      <h1>This page couldn&apos;t load</h1>
      <p>Anything already saved is safe. Try again, and if it keeps happening, send the admin the reference below.</p>
      {error.digest && <p className="note">Reference {error.digest}</p>}
      <button className="button" onClick={reset}><Icon name="refresh" />Try again</button>
    </main>
  );
}
