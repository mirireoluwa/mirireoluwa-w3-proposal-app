import type { Metadata } from "next";
import { Brand } from "@/components/brand";
import { Icon } from "@/components/icon";
import { SignInArt } from "@/components/sign-in-art";
import { SignInForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main className="sign-in">
      <div className="sign-in-brand">
        <div className="sign-in-name"><Brand /></div>
        <SignInArt />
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
