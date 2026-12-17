import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import type { Register } from "@/lib/register";
import { createClient } from "@/lib/supabase/server";

type Due = { day: string; start_time: string };
export type TodayStatus = "not_started" | "in_progress" | "done" | "cancelled";

/** A project on the admin start page. The SQL function projects_overview returns these. */
export type ProjectOverview = {
  id: string;
  name: string;
  /** Whether the viewer may change it, or only look. */
  can_manage: boolean;
  timezone: string;
  weekdays: number[];
  start_time: string | null;
  /** Today in the project's timezone. */
  day: string;
  today: {
    start_time: string;
    status: TodayStatus;
    /** Null until the meeting is started. */
    meeting_id: string | null;
    attended: number;
    expected: number;
  } | null;
  next: Due | null;
  /** The latest scheduled date in the past week that nobody recorded. */
  unrecorded: string | null;
  /** Attendance over the last 30 days. */
  percent: number | null;
  /** Reports that fall due this week, which cover last week. Null when reports are off. */
  reports: { week_start: string; due_on: string; expected: number; submitted: number; missing: number } | null;
  people: number;
};

type Overview = { employee_requests: number; admin_requests: number; projects: ProjectOverview[] };

async function loadOverview(params: { p_archived?: boolean; p_project_id?: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("projects_overview", params);
  if (error) throw new Error("Could not load projects", { cause: error });
  // Access can end between the page's role check and this call.
  if (!data) redirect("/");
  return data as unknown as Overview;
}

export const getProjectsOverview = (archived = false) => loadOverview({ p_archived: archived });

/** One project. The header and the page share it, so it is read once per request. */
export const getProjectOverview = cache(async (projectId: string) => {
  const { projects } = await loadOverview({ p_project_id: z.uuid().parse(projectId) });
  return projects[0] ?? notFound();
});

/** Everyone's marks at a project's last 12 meetings. */
export async function getRegister(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_register", { p_project_id: projectId });
  if (error) throw new Error("Could not load the register", { cause: error });
  if (!data) redirect("/");
  return data as unknown as Register;
}

/** The signed-in employee's own row. */
export async function getMyRegister() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_register");
  if (error) throw new Error("Could not load your register", { cause: error });
  if (!data) redirect("/");
  return data as unknown as Register;
}

export type MyProject = {
  description: string | null;
  day: string;
  weekdays: number[];
  start_time: string | null;
  /** Today's meetings the employee is expected at, and how each stands for them. */
  today: { start_time: string; status: "not_started" | "in_progress" | "attended" | "missed" | "cancelled" }[];
  next: Due | null;
};

/** The signed-in employee's project. The database picks the project, never the caller. */
export async function getMyProject() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_project");
  if (error) throw new Error("Could not load your project", { cause: error });
  if (!data) redirect("/");
  return data as unknown as MyProject;
}
