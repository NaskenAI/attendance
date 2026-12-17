import "server-only";
import { after } from "next/server";
import { summarise } from "@/lib/activity-summary";
import { collectActivity, isGitHubReady } from "@/lib/github";
import { beginActivity, failActivity, saveActivity, saveLogin, saveSummary, type ActivityRun } from "@/lib/privileged";

/** Less than the two minutes after which the database lets someone try again. */
const BUDGET_MS = 60_000;

const reason = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

async function collect(run: ActivityRun) {
  let collected;
  try {
    collected = await collectActivity(run, AbortSignal.timeout(BUDGET_MS));
    await saveActivity(run.run, collected.activity);
  } catch (error) {
    // No names or messages in the logs.
    console.error("GitHub activity not collected:", reason(error));
    await failActivity(run.run).catch(() => {});
    return;
  }
  // Both are extras: the list is already saved.
  await saveLogin(run.github_user_id, collected.login).catch((error) => console.error(reason(error)));
  try {
    const summary = await summarise(collected.activity, collected.details);
    if (summary) await saveSummary(run.run, summary);
  } catch (error) {
    console.error("Summary not written:", error instanceof Error ? error.name : "unknown error");
  }
}

/**
 * Collects a submitted report's GitHub activity once the response has been
 * sent. Never throws: a report does not depend on GitHub. The caller has
 * already checked that the viewer may ask for this report.
 */
export async function startCollecting(reportId: string, { retry = false } = {}): Promise<"started" | "limit" | "nothing"> {
  if (!isGitHubReady()) return "nothing";
  try {
    const run = await beginActivity(reportId, retry);
    if (!run) return "nothing";
    if (run === "limit") return "limit";
    after(() => collect(run));
    return "started";
  } catch (error) {
    console.error("GitHub activity not started:", reason(error));
    return "nothing";
  }
}
