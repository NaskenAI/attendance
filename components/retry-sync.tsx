"use client";

import { refreshFromGitHub, retrySync } from "@/app/github/actions";
import { SubmitButton } from "@/components/button";

export function RetrySync({ projectId }: { projectId?: string }) {
  return (
    <form action={() => retrySync(projectId)}>
      <SubmitButton variant="outline" pendingLabel="Starting…">
        Retry
      </SubmitButton>
    </form>
  );
}

/** Reads GitHub now. After that it waits 10 minutes, and says so. */
export function RefreshSync({ projectId, minutes }: { projectId: string; minutes: number }) {
  if (minutes > 0) return <p>You can refresh again in {minutes === 1 ? "1 minute" : `${minutes} minutes`}.</p>;
  return (
    <form action={() => refreshFromGitHub(projectId)}>
      <SubmitButton variant="outline" pendingLabel="Starting…">
        Refresh from GitHub
      </SubmitButton>
    </form>
  );
}
