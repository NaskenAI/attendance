import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Activity, Summary } from "@/lib/activity";
import type { Database, Json } from "@/lib/database.types";
import { supabaseEnv } from "@/lib/supabase/env";

/**
 * The only file that may use the Supabase secret key, which skips every access
 * rule. It exports a few narrow writes and never the client itself. A test
 * checks which files import it.
 */
function secretClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set");
  return createClient<Database>(supabaseEnv().url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const hasSecretKey = () => Boolean(process.env.SUPABASE_SECRET_KEY);

export type ActivityRun = {
  run: string;
  github_user_id: number;
  from: string;
  until: string;
  repositories: string[];
};

/** Starts an attempt. Check first that the caller may ask for this report. */
export async function beginActivity(reportId: string, retry: boolean): Promise<ActivityRun | "limit" | null> {
  const { data, error, status } = await secretClient().rpc("begin_activity", { p_report_id: reportId, p_retry: retry });
  if (status === 429) return "limit";
  if (error) throw new Error("Could not start collecting", { cause: error });
  return data as ActivityRun | null;
}

async function updateRun(run: string, values: Database["public"]["Tables"]["report_activity"]["Update"]) {
  const { error } = await secretClient().from("report_activity").update(values).eq("run", run);
  if (error) throw new Error("Could not save activity", { cause: error });
}

export const saveActivity = (run: string, activity: Activity) =>
  updateRun(run, {
    status: "collected",
    activity: activity as unknown as Json,
    summary: null,
    collected_at: new Date().toISOString(),
  });

export const saveSummary = (run: string, summary: Summary) => updateRun(run, { summary: summary as unknown as Json });

/** Keeps what an earlier attempt collected. */
export const failActivity = (run: string) => updateRun(run, { status: "failed" });

export async function saveLogin(githubUserId: number, login: string) {
  const { error } = await secretClient()
    .from("github_accounts")
    .update({ login })
    .eq("github_user_id", githubUserId)
    .neq("login", login);
  if (error) throw new Error("Could not save the username", { cause: error });
}

/** Call only with an account GitHub has just confirmed for this signed-in person. */
export async function connectGitHub(profileId: string, account: { id: number; login: string }) {
  const { error, status } = await secretClient().rpc("connect_github", {
    p_profile_id: profileId,
    p_github_user_id: account.id,
    p_login: account.login,
  });
  if (status === 409) return "taken";
  if (error) throw new Error("Could not connect the account", { cause: error });
  return "connected";
}
