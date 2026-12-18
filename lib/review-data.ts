import "server-only";
import { notFound, redirect } from "next/navigation";
import type { MyReviews, ProjectPulls, ProjectReviews, ReviewOptions, ReviewPeriodChoice } from "@/lib/reviews";
import { createClient } from "@/lib/supabase/server";

/** Longer than any sync can take. The database lets someone try again after this. */
const STUCK_AFTER_MS = 2 * 60_000;
/** The same 10 minutes as begin_pull_refresh in the database. */
const REFRESH_EVERY_MS = 10 * 60_000;

export async function listRepositories(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_repositories").select("full_name").eq("project_id", projectId).order("full_name");
  if (error) throw new Error("Could not load repositories", { cause: error });
  return data.map(({ full_name }) => full_name);
}

/** How up to date the copy of some repositories is, as one answer. */
export async function getSyncState(repositories: string[]) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("repository_syncs")
    .select("repo, status, started_at, synced_at, refreshed_at")
    .in("repo", repositories.map((name) => name.toLowerCase()));
  if (error) throw new Error("Could not load when GitHub was last read", { cause: error });
  const isStuck = (sync: (typeof data)[number]) => sync.status === "syncing" && Date.now() - Date.parse(sync.started_at) > STUCK_AFTER_MS;
  const named = (found: typeof data) => repositories.filter((name) => found.some(({ repo }) => repo === name.toLowerCase()));
  const waits = repositories.map((name) => {
    const refreshed = data.find(({ repo }) => repo === name.toLowerCase())?.refreshed_at;
    return refreshed ? Date.parse(refreshed) + REFRESH_EVERY_MS - Date.now() : 0;
  });
  const times = data.flatMap(({ synced_at }) => synced_at ?? []).sort();
  return {
    syncing: data.some((sync) => sync.status === "syncing" && !isStuck(sync)),
    failed: named(data.filter((sync) => sync.status === "failed" || isStuck(sync))),
    unreadable: named(data.filter(({ status }) => status === "unreadable")),
    /** The oldest, because the numbers are only as fresh as that. Null until one has been read. */
    updatedAt: times[0] ?? null,
    /** Minutes until someone can press Refresh again. 0 when at least one repository can be read now. */
    refreshIn: Math.max(0, Math.ceil(Math.min(...waits) / 60_000)),
  };
}
export type SyncState = Awaited<ReturnType<typeof getSyncState>>;

export async function getProjectReviews(projectId: string, { period, from, to }: ReviewPeriodChoice) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_reviews", { p_project_id: projectId, p_period: period, p_from: from, p_to: to });
  if (error) throw new Error("Could not load reviews", { cause: error });
  if (!data) notFound();
  return data as unknown as ProjectReviews;
}

/** Which of these GitHub accounts someone in the app has connected. Yes or no only. */
export async function getLinkedAccounts(projectId: string, ids: number[]) {
  if (ids.length === 0) return new Set<number>();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("github_accounts_linked", { p_project_id: projectId, p_ids: ids.slice(0, 1000) });
  if (error) throw new Error("Could not check GitHub accounts", { cause: error });
  return new Set(data);
}

/** The project's active employees who haven't connected GitHub, for everyone who can see the project. */
export async function getNotConnected(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("github_not_connected", { p_project_id: projectId });
  if (error) throw new Error("Could not load who has connected GitHub", { cause: error });
  return data as unknown as { id: string; name: string; has_email: boolean; reminded_today: boolean }[];
}

export async function getProjectPulls(projectId: string, { period, from, to }: ReviewPeriodChoice) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_pull_requests", { p_project_id: projectId, p_period: period, p_from: from, p_to: to });
  if (error) throw new Error("Could not load pull requests", { cause: error });
  if (!data) notFound();
  return data as unknown as ProjectPulls;
}

export async function getMyReviews() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_reviews");
  if (error) throw new Error("Could not load your reviews", { cause: error });
  // Access can end between the page's role check and this call.
  if (!data) redirect("/");
  return data as unknown as MyReviews;
}

export async function getReviewOptions() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_review_options");
  if (error) throw new Error("Could not load your pull requests", { cause: error });
  if (!data) redirect("/");
  return data as unknown as ReviewOptions;
}
