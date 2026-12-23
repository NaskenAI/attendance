import "server-only";
import { createClient } from "@/lib/database/server";

/** Reports the employee's team has submitted, newest week first. Empty unless the project shares them. */
export async function getTeamReports() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("team_reports");
  if (error) throw new Error("Could not load the team's reports", { cause: error });
  return data;
}
