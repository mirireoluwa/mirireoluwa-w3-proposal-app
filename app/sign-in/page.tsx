import type { Metadata } from "next";
import { Journey } from "@/components/motion";
import { SignInForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main className="sign-in">
      <div className="sign-in-brand">
        <p>Koya proposals</p>
        <div className="stage-bands">
        <ol>
          <li data-tone="yellow">Notes</li>
          <li data-tone="lavender">Review</li>
          <li data-tone="mint">Approval</li>
          <li data-tone="green">Sent</li>
        </ol>
        <Journey />
        </div>
      </div>
      <div className="sign-in-panel">
        <h1>Sign in</h1>
        <SignInForm />
      </div>
    </main>
  );
}
