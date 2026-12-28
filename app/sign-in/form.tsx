"use client";
import { useActionState, useState } from "react";
import { Spinner } from "@/components/motion";
import { signIn } from "./actions";

export function SignInForm() {
  const [state, action, pending] = useActionState(signIn, null);
  const [shown, setShown] = useState(false);
  return (
    // Hidden again on submit, so the browser never remembers the password as ordinary text.
    <form action={action} className="stack" onSubmit={() => setShown(false)}>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required defaultValue={state?.email} />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <div className="password">
          <input id="password" name="password" type={shown ? "text" : "password"} autoComplete="current-password" autoCapitalize="none" spellCheck={false} required />
          <button type="button" aria-controls="password" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</button>
        </div>
        <span className="visually-hidden" role="status">{shown ? "Your password is visible" : ""}</span>
      </div>
      <p className="form-error" role="alert">{!pending && state?.error && <span className="shake">{state.error}</span>}</p>
      <button className="button" disabled={pending}>{pending && <Spinner />}{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
