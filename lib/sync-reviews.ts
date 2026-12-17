import "server-only";
import { after } from "next/server";
import { isGitHubReady, readPullRequests } from "@/lib/github";
import { beginPullRefresh, beginPullSync, repositoriesToSync, savePullRequests, stopPullSync } from "@/lib/privileged";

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

/** Starts the syncs the database allows, and runs them once the response has been sent. Returns how many. */
async function start(repositories: string[], begin: (repo: string) => ReturnType<typeof beginPullSync>) {
  if (!isGitHubReady()) return 0;
  try {
    const claims = await Promise.all(repositories.map(async (repo) => [repo, await begin(repo)] as const));
    const started = claims.flatMap(([repo, claim]) => (claim ? [{ repo, claim }] : []));
    if (started.length > 0) after(() => Promise.all(started.map(({ repo, claim }) => sync(repo, claim))));
    return started.length;
  } catch (error) {
    console.error("Sync not started:", reason(error));
    return 0;
  }
}

/** Leaves alone a repository that was tried in the last 15 minutes, unless `force` is set. */
export const startSync = (repositories: string[], { force = false } = {}) => start(repositories, (repo) => beginPullSync(repo, force));

/** For someone about to choose a pull request: reads what changed, even when the last sync is only minutes old. */
export const syncForRequest = (repositories: string[]) => start(repositories, (repo) => beginPullRefresh(repo, false));

/** For the Refresh button, which works once in 10 minutes for each repository. */
export const refreshRepositories = (repositories: string[]) => start(repositories, (repo) => beginPullRefresh(repo, true));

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
