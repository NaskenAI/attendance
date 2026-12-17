import { Collecting } from "@/components/collect-activity";
import { RetrySync } from "@/components/retry-sync";
import { Status } from "@/components/status";
import type { SyncState } from "@/lib/review-data";
import { formatWait } from "@/lib/reviews";

/** How fresh the numbers are, and what to do when GitHub could not be read. */
export function SyncLine({ state, projectId }: { state: SyncState; /** Left out on the employee's own pages. */ projectId?: string }) {
  const { syncing, failed, unreadable, updatedAt } = state;
  const updated = updatedAt && `Updated ${formatWait(updatedAt)} ago`;
  return (
    <div className="space-y-2 text-muted-foreground">
      {syncing ? (
        <Collecting label={updatedAt ? `${updated}. Getting newer changes from GitHub…` : "Getting the last 90 days from GitHub…"} />
      ) : failed.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Status tone="danger">Couldn&apos;t reach GitHub</Status>
          {updated && <span>{updated}</span>}
          <RetrySync projectId={projectId} />
        </div>
      ) : (
        updated && <p>{updated}</p>
      )}
      {unreadable.length > 0 && (
        <p className="break-words">
          The GitHub app can&apos;t read {unreadable.join(", ")}.{" "}
          {projectId ? "The project's settings say what to do." : "An admin can see why in the project's settings."}
        </p>
      )}
    </div>
  );
}
