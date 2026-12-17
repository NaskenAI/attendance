import "server-only";
import { cache } from "react";
import { addDays, todayIn } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { mondayOf, previousRange, type Clock, type MyTime, type ProjectEntry, type ProjectTime, type Range, type SharedEntry, type Sharing } from "@/lib/time";

/** The viewer's clock, for the control on every page. */
export const getClock = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_clock");
  if (error || !data) throw new Error("Could not load your clock", { cause: error });
  return data as unknown as Clock;
});

/** The viewer's own timezone, and what day it is there. */
export async function getMyToday() {
  const { timezone } = await getClock();
  return { timezone, today: todayIn(timezone) };
}

/** The viewer's time in a range and, for comparing, in the one before it. */
export async function getMyTime(range: Range, today?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_time", { p_from: today ? previousRange(range, today).from : range.from, p_to: range.to });
  if (error || !data) throw new Error("Could not load your time", { cause: error });
  return data as unknown as MyTime;
}

export const getThisWeek = (today: string) => getMyTime({ from: mondayOf(today), to: addDays(mondayOf(today), 6) });

export async function getTimeSettings() {
  const supabase = await createClient();
  const [settings, sharing] = await Promise.all([
    supabase.from("time_settings").select("timezone, daily_minutes, weekly_minutes").maybeSingle(),
    supabase.from("sharing_settings").select("sharing, shared_with").eq("kind", "time").maybeSingle(),
  ]);
  const error = settings.error ?? sharing.error;
  if (error) throw new Error("Could not load your time settings", { cause: error });
  return {
    timezone: settings.data?.timezone ?? null,
    daily: settings.data?.daily_minutes ?? null,
    weekly: settings.data?.weekly_minutes ?? null,
    sharing: (sharing.data?.sharing ?? "private") as Sharing,
    sharedWith: sharing.data?.shared_with ?? [],
  };
}

export async function getLabels() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("time_labels").select("id, name, archived").order("name");
  if (error) throw new Error("Could not load your labels", { cause: error });
  return data;
}

export async function getPeopleToShareWith() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("people_to_share_with");
  if (error) throw new Error("Could not load people", { cause: error });
  return data;
}

export async function getSharedTime({ from, to }: Range) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shared_time", { p_from: from, p_to: to });
  if (error) throw new Error("Could not load shared time", { cause: error });
  return data as unknown as SharedEntry[];
}

export async function getProjectTime({ from, to }: Range, projectId?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_time", { p_from: from, p_to: to, p_project_id: projectId });
  if (error) throw new Error("Could not load project time", { cause: error });
  return data as unknown as ProjectTime;
}

export async function getProjectEntries({ from, to }: Range, projectId?: string, personId?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_time_entries", {
    p_from: from,
    p_to: to,
    p_project_id: projectId,
    p_person_id: personId,
  });
  if (error) throw new Error("Could not load time entries", { cause: error });
  return data as unknown as ProjectEntry[];
}

/** One person's time on the project in the week of a report. Null for someone who may not see it. */
export async function getReportMinutes(employeeId: string, week: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("report_minutes", { p_employee_id: employeeId, p_week: week });
  if (error) throw new Error("Could not load the week's time", { cause: error });
  return data as number | null;
}
