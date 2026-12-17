import "server-only";
import { after } from "next/server";
import { isGitHubReady, readPullRequests } from "@/lib/github";
import { beginPullSync, repositoriesToSync, savePullRequests, stopPullSync } from "@/lib/privileged";

/** Less than the two minutes after which the database lets someone try again. */
const BUDGET_MS = 60_000;

const reason = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

/** Reads what changed in one repository. Never throws: a failure is recorded, and the page shows it. */
async function sync(repo: string, { run, since }: { run: string; since: string }) {
  try {
    const pulls = await readPullRequests(repo, since, AbortSignal.timeout(BUDGET_MS));
    await (pulls ? savePullRequests(run, pulls) : stopPullSync(run, "unreadable"));
    return true;
  } catch (error) {
    // No repository names in the logs.
    console.error("Pull requests not read:", reason(error));
    await stopPullSync(run, "failed").catch(() => {});
    return false;
  }
}

/**
 * Brings repositories up to date once the response has been sent. One that was
 * tried in the last 15 minutes is left alone, unless `force` is set.
 */
export async function startSync(repositories: string[], { force = false } = {}) {
  if (!isGitHubReady()) return;
  try {
    const claims = await Promise.all(repositories.map(async (repo) => [repo, await beginPullSync(repo, force)] as const));
    const started = claims.flatMap(([repo, claim]) => (claim ? [{ repo, claim }] : []));
    if (started.length > 0) after(() => Promise.all(started.map(({ repo, claim }) => sync(repo, claim))));
  } catch (error) {
    console.error("Sync not started:", reason(error));
  }
}

/** The daily run, one repository at a time. What does not fit in the time waits for the next one. */
export async function syncEverything(budget = 200_000) {
  const counts = { synced: 0, failed: 0 };
  if (!isGitHubReady()) return counts;
  const stopAt = Date.now() + budget;
  for (const repo of await repositoriesToSync()) {
    if (Date.now() > stopAt) break;
    const claim = await beginPullSync(repo, true);
    if (claim) counts[(await sync(repo, claim)) ? "synced" : "failed"] += 1;
  }
  return counts;
}
