import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { PeriodChoice } from "@/lib/periods";
import type { MyAttendance } from "@/lib/report";
import { createClient } from "@/lib/supabase/server";

export type MyAccount = {
  id: string;
  full_name: string;
  employee_id: string | null;
  email: string;
  start_date: string;
  project_id: string;
  project_name: string;
  timezone: string;
  share_reports: boolean;
};

/** The signed-in employee's own record. The database picks the person, never the caller. Once per request: the menu, the project's tabs and the page all use it. */
export const getMyAccount = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_account");
  if (error) throw new Error("Could not load your details", { cause: error });
  // Access can end between the page's role check and this call.
  if (!data) redirect("/");
  return data as unknown as MyAccount;
});

export async function getMyAttendance({ period, from, to }: PeriodChoice) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_attendance", { p_period: period, p_from: from, p_to: to });
  if (error) throw new Error("Could not load your attendance", { cause: error });
  if (!data) redirect("/");
  return data as unknown as MyAttendance;
}
