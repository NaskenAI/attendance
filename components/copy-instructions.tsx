"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";

/** Copies a short message to paste into a chat or email, such as how to sign in. */
export function CopyInstructions({ text, label = "Copy instructions", ariaLabel }: { text: string; label?: string; ariaLabel?: string }) {
  const [problem, setProblem] = useState<string>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setProblem(undefined);
      notify("Instructions copied");
    } catch {
      setProblem("The instructions could not be copied. Select them and copy them by hand.");
    }
  }
  return (
    <>
      <Button variant="outline" onClick={copy} aria-label={ariaLabel}>
        {label}
      </Button>
      {problem && (
        <p className="w-full text-destructive">
          {problem} <span className="block text-foreground select-all">{text}</span>
        </p>
      )}
    </>
  );
}
