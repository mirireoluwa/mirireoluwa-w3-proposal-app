"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icon";
import { Tick } from "./motion";

/** Copies text, and says whether it worked. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 3000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <>
      <button type="button" className="link-button with-icon" onClick={() => navigator.clipboard?.writeText(text).then(() => setState("copied"), () => setState("failed")) ?? setState("failed")}>
        {state === "copied" ? <Tick /> : <Icon name="copy" />}{state === "copied" ? "Copied" : label}
      </button>
      <span className={state === "failed" ? "note" : "visually-hidden"} role="status">{state === "copied" ? "Copied" : state === "failed" ? "Your browser blocked copying. Select the text instead." : ""}</span>
    </>
  );
}
