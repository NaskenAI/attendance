"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { collectAgain } from "@/app/github/actions";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";

export function CollectButton({ reportId, label }: { reportId: string; label: string }) {
  const [state, action] = useActionState(() => collectAgain(reportId), {});
  return (
    <form action={action} className="space-y-2">
      <SubmitButton variant="outline" pendingLabel="Starting…">
        {label}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

const CHECK_EVERY_MS = 3000;
const STOP_AFTER = 30;

/** Looks for the result every few seconds, and gives up after a minute and a half. */
export function Collecting({ label = "Collecting GitHub activity…" }: { label?: string }) {
  const router = useRouter();
  const [checks, setChecks] = useState(0);
  useEffect(() => {
    if (checks >= STOP_AFTER) return;
    const timer = setTimeout(() => {
      router.refresh();
      setChecks(checks + 1);
    }, CHECK_EVERY_MS);
    return () => clearTimeout(timer);
  }, [checks, router]);
  return (
    <p role="status" className="text-muted-foreground">
      {checks < STOP_AFTER ? label : "This is taking longer than usual. Reload the page later."}
    </p>
  );
}
