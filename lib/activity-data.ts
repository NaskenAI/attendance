import "server-only";
import { isGitHubReady } from "@/lib/github";
import { createClient } from "@/lib/supabase/server";

export type MyGitHub = { employee_id: string; login: string | null; repositories: string[] };

/** The signed-in employee's GitHub account, and the repositories their project uses. */
export async function getMyGitHub() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_github");
  if (error) throw new Error("Could not load your GitHub details", { cause: error });
  return data as unknown as MyGitHub | null;
}

/** Longer than any attempt can take. The database lets someone try again after this. */
const STUCK_AFTER_MS = 2 * 60_000;

/** A report's snapshot, read as the viewer, with what decides whether it can be collected. */
export async function getReportActivity(reportId: string, employeeId: string, viewer: "employee" | "admin") {
  const supabase = await createClient();
  const snapshot = supabase
    .from("report_activity")
    .select("status, activity, summary, retries, started_at, collected_at")
    .eq("report_id", reportId)
    .maybeSingle();
  const setup = viewer === "employee" ? getMyGitHub() : getEmployeeGitHub(employeeId);
  const [{ data: saved, error }, github] = await Promise.all([snapshot, setup]);
  if (error) throw new Error("Could not load GitHub activity", { cause: error });
  return {
    saved,
    ready: isGitHubReady(),
    connected: Boolean(github?.login),
    hasRepositories: Boolean(github?.repositories.length),
    stuck: saved?.status === "collecting" && Date.now() - Date.parse(saved.started_at) > STUCK_AFTER_MS,
  };
}

async function getEmployeeGitHub(employeeId: string) {
  const supabase = await createClient();
  const [login, { data, error }] = await Promise.all([
    getGitHubLogin(employeeId),
    supabase.from("employees").select("project:projects!inner(project_repositories(full_name))").eq("id", employeeId).maybeSingle(),
  ]);
  if (error) throw new Error("Could not load GitHub details", { cause: error });
  return data && { login, repositories: data.project.project_repositories };
}

/** An employee's GitHub username. Someone who moved away keeps theirs on their earlier records. */
export async function getGitHubLogin(employeeId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("employee_github", { p_employee_id: employeeId });
  if (error) throw new Error("Could not load GitHub details", { cause: error });
  return data as string | null;
}
