"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { sendGitHubReminders } from "./actions";

export function CopyInstructions({ text }: { text: string }) {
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
      <Button variant="outline" onClick={copy}>
        Copy instructions
      </Button>
      {problem && <p className="w-full text-destructive">{problem}</p>}
    </>
  );
}

export function SendReminder({ projectId, due }: { projectId: string; due: number }) {
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string>();
  const send = () =>
    start(async () => {
      const { sent = 0, failed = 0, message } = await sendGitHubReminders(projectId);
      setProblem(message ?? (failed > 0 ? `${failed} could not be sent. Try again tomorrow.` : undefined));
      if (sent > 0) notify(`${sent} ${sent === 1 ? "reminder" : "reminders"} sent`);
    });
  return (
    <>
      <Button onClick={send} disabled={pending || due === 0}>
        {pending ? "Sending…" : "Send reminder"}
      </Button>
      <p aria-live="polite" className="w-full text-xs text-muted-foreground">
        {problem ?? (due === 0 ? "Everyone on the list has had a reminder today." : `Emails ${due} ${due === 1 ? "person" : "people"}. At most one reminder each a day.`)}
      </p>
    </>
  );
}
