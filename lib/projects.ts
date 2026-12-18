import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/** Loads a project from an id in the address, or shows "not found". Read once per request. */
export const getProject = cache(async (id: unknown) => {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, description, timezone, start_date, low_attendance_threshold, archived, weekly_reports, report_due_weekday, share_reports, remind_day_before, work_due_days")
    .eq("id", parsed.data)
    .maybeSingle();
  if (error) throw new Error("Could not load the project", { cause: error });
  return data ?? notFound();
});

export type ProjectDetails = Awaited<ReturnType<typeof getProject>>;

/** A project's latest meeting schedule, or an empty one when it has none. */
export const getSchedule = cache(async (projectId: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_schedules")
    .select("weekdays, start_time")
    .eq("project_id", projectId)
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Could not load the schedule", { cause: error });
  return data ?? { weekdays: [], start_time: null };
});

/** Every project, for reports. Archived ones come last. */
export async function listProjects() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, name, archived").order("archived").order("name");
  if (error) throw new Error("Could not load projects", { cause: error });
  return data.map(({ id, name, archived }) => ({ id, name: archived ? `${name} (archived)` : name }));
}

/** Active projects the viewer may change, for choosing where to add someone. */
export async function listOpenProjects() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, name").eq("archived", false).order("name");
  if (error) throw new Error("Could not load projects", { cause: error });
  return data;
}
