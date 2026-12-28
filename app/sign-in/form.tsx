"use client";
import { useActionState, useEffect, useState } from "react";
import { Spinner } from "@/components/motion";
import { signIn } from "./actions";

export function SignInForm() {
  const [state, action, sending] = useActionState(signIn, null);
  // A full page load, on purpose. After a redirect from inside the action, Next.js 16.5.3 left the page
  // empty when someone clicked a filter in the first second.
  useEffect(() => { if (state?.done) window.location.replace("/proposals"); }, [state]);
  const pending = sending || Boolean(state?.done);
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
