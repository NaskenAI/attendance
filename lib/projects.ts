import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/** Loads a project from an id in the address, or shows "not found". */
export async function getProject(id: unknown) {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, description, timezone, start_date, low_attendance_threshold, archived, weekly_reports, report_due_weekday, share_reports, remind_day_before")
    .eq("id", parsed.data)
    .maybeSingle();
  if (error) throw new Error("Could not load the project", { cause: error });
  return data ?? notFound();
}

export type ProjectDetails = Awaited<ReturnType<typeof getProject>>;

/** A project's latest meeting schedule, or an empty one when it has none. */
export async function getSchedule(projectId: string) {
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
}

/**
 * The projects to offer in a picker, and the chosen one. With only one active
 * project there is nothing to choose, so it is selected straight away.
 */
export async function chooseProject(id: string | string[] | undefined) {
  const supabase = await createClient();
  const { data: active, error } = await supabase
    .from("projects")
    .select("id, name")
    .eq("archived", false)
    .order("name");
  if (error) throw new Error("Could not load projects", { cause: error });

  const projectId = id ?? (active.length === 1 ? active[0].id : undefined);
  const selected = projectId === undefined ? undefined : await getProject(projectId);
  // An archived project is reached from other pages, so the picker must still name it.
  const projects = selected?.archived ? [{ id: selected.id, name: `${selected.name} (archived)` }, ...active] : active;
  return { projects, selected };
}

/** Every project, for reports. Archived ones come last. */
export async function listProjects() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, name, archived").order("archived").order("name");
  if (error) throw new Error("Could not load projects", { cause: error });
  return data.map(({ id, name, archived }) => ({ id, name: archived ? `${name} (archived)` : name }));
}
