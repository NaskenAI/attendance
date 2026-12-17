"use client";

import { retrySync } from "@/app/github/actions";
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
