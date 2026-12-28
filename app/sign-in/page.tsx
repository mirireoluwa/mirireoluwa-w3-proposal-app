import type { Metadata } from "next";
import { Brand } from "@/components/brand";
import { Icon } from "@/components/icon";
import { SignInForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

/** What the app does, shown once: the same facts in rough notes, then in the finished sentence. Large screens only. */
function Example() {
  return (
    <figure className="example">
      <div className="example-notes">
        <p className="example-label">Your notes</p>
        <p>call w/ Ada, tues</p>
        <p>team copies <mark>120 deliveries</mark> a day by hand</p>
        <p>wants tracking live in <mark>6 weeks</mark></p>
        <p>price?? <mark data-gap>not agreed yet</mark></p>
      </div>
      <div className="example-proposal">
        <p className="example-label">Your proposal</p>
        <p>
          Your team copies <mark>120 deliveries</mark> a day by hand. In <mark>6 weeks</mark>, clients
          will track their own. Price: <mark data-gap>to confirm</mark>.
        </p>
      </div>
    </figure>
  );
}

export default function SignInPage() {
  return (
    <main className="sign-in">
      <div className="sign-in-brand">
        <div className="sign-in-name"><Brand /></div>
        <Example />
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
