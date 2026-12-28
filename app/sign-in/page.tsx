import type { Metadata } from "next";
import { Icon } from "@/components/icon";
import { Journey } from "@/components/motion";
import { SignInForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

const STAGES = [
  { tone: "yellow", title: "Notes", about: "What the client told you" },
  { tone: "lavender", title: "Review", about: "Every figure checked against the notes" },
  { tone: "mint", title: "Approval", about: "A colleague signs it off" },
  { tone: "green", title: "Sent", about: "Only the approved version goes out" },
];

export default function SignInPage() {
  return (
    <main className="sign-in">
      <div className="sign-in-brand">
        <p>Koya proposals</p>
        <div className="stage-bands">
          <ol>{STAGES.map((s) => <li key={s.title} data-tone={s.tone}>{s.title}<small>{s.about}</small></li>)}</ol>
          <Journey />
        </div>
      </div>
      <div className="sign-in-panel">
        <div>
          <h1>Sign in</h1>
          <p>From call notes to a proposal your client can trust.</p>
        </div>
        <SignInForm />
        <p className="note with-icon"><Icon name="help" />No account, or forgot your password? Ask your admin.</p>
      </div>
    </main>
  );
}
