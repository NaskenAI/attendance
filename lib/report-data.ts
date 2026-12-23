import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { PeriodChoice } from "@/lib/periods";
import type { AttendanceReport, Checklist } from "@/lib/report";
import { findViewedPerson } from "@/lib/employees";
import { createClient } from "@/lib/database/server";

export async function getChecklist(meetingId: unknown) {
  const id = z.uuid().safeParse(meetingId);
  if (!id.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("meeting_checklist", { p_meeting_id: id.data });
  if (error) throw new Error("Could not load the meeting", { cause: error });
  return (data as unknown as Checklist | null) ?? notFound();
}

type Options = PeriodChoice & {
  /** Leave out for all projects. */
  projectId?: string;
  employeeId?: string;
  includeNotes?: boolean;
};

export async function getReport({ projectId, employeeId, includeNotes, period, from, to }: Options) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("attendance_report", {
    p_project_id: projectId,
    p_period: period,
    p_from: from,
    p_to: to,
    p_employee_id: employeeId,
    p_include_notes: includeNotes,
  });
  if (error) throw new Error("Could not load the report", { cause: error });
  return (data as unknown as AttendanceReport | null) ?? notFound();
}

/** A report on one employee's own meetings. */
export async function getEmployeeReport(employeeId: unknown, choice: PeriodChoice) {
  const id = z.uuid().safeParse(employeeId);
  if (!id.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.from("employees").select("project_id").eq("id", id.data).maybeSingle();
  if (error) throw new Error("Could not load the employee", { cause: error });
  // A tech lead viewing another project can't read its people's rows, only their names.
  const found = data ?? (await findViewedPerson(id.data));
  if (!found) notFound();
  const report = await getReport({ ...choice, projectId: found.project_id, employeeId: id.data });
  return { report, employee: report.employees[0] ?? notFound() };
}
