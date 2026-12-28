import Link from "next/link";

export default function NotFound() {
  return (
    <main className="message-page">
      <h1>We can&apos;t find that page</h1>
      <p>The link may be wrong, or the proposal may belong to someone else.</p>
      <Link className="button" href="/proposals">Go to proposals</Link>
    </main>
  );
}
