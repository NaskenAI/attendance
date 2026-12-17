import { createUserWithRole, sql } from "./supabase";

const managers: string[] = [];
const projects: string[] = [];

export async function giveAccess(adminId: string, projectId: string, level: "view" | "manage" = "manage") {
  await sql(
    `insert into public.project_access (profile_id, project_id, level) values ($1, $2, $3)
     on conflict (profile_id, project_id) do update set level = excluded.level`,
    [adminId, projectId, level],
  );
}

/** An admin who manages every project that this test file adds with addProjectRow, before or after. */
export async function createManager() {
  const id = await createUserWithRole("admin");
  managers.push(id);
  for (const project of projects) await giveAccess(id, project);
  return id;
}

/** Adds rows as the database owner, so dates in the past can be fixed. */
export async function addProjectRow(name: string, options: { timezone?: string; threshold?: number } = {}) {
  const [row] = await sql<{ id: string }>(
    "insert into public.projects (name, timezone, low_attendance_threshold) values ($1, $2, $3) returning id",
    [name, options.timezone ?? "Asia/Kolkata", options.threshold ?? 75],
  );
  projects.push(row.id);
  for (const manager of managers) await giveAccess(manager, row.id);
  return row.id;
}

let counter = 0;
/** Employee IDs are unique across all projects, so each test needs its own. */
export function uniqueCode() {
  counter += 1;
  return `T${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}-${counter}`.toUpperCase();
}

export async function addEmployeeRow(
  projectId: string,
  name: string,
  options: { code?: string; added?: string; archived?: string; email?: string; start?: string } = {},
) {
  const [row] = await sql<{ id: string }>(
    "insert into public.employees (project_id, full_name, employee_id, created_at, email, start_date) values ($1, $2, $3, $4, $5, $6) returning id",
    [projectId, name, options.code ?? null, options.added ?? "2026-01-01T00:00:00Z", options.email ?? null, options.start ?? null],
  );
  if (options.archived) {
    await sql("update public.employees set status = 'archived' where id = $1", [row.id]);
    // The trigger sets archived_at only when the status changes, so this sticks.
    await sql("update public.employees set archived_at = $2 where id = $1", [row.id, options.archived]);
  }
  return row.id;
}

/** Puts a version of a schedule in force from a date, which the app never allows for the past. */
export async function addScheduleRow(projectId: string, from: string, weekdays: number[], time: string) {
  await sql(
    "insert into public.project_schedules (project_id, effective_from, weekdays, start_time) values ($1, $2, $3, $4)",
    [projectId, from, weekdays, time],
  );
}

type MeetingOptions = { time?: string; name?: string; cancelled?: string; notes?: string };

export async function addMeetingRow(projectId: string, date: string, options: MeetingOptions = {}) {
  const time = options.time ?? "09:00";
  const [row] = await sql<{ id: string }>(
    `insert into public.meetings (project_id, meeting_date, start_time, name, status, cancel_reason, notes)
     values ($1, $2, $3, coalesce($4, private.meeting_name($2, $3)), $5, $6, $7) returning id`,
    [
      projectId, date, time, options.name ?? null,
      options.cancelled ? "cancelled" : "held", options.cancelled ?? null, options.notes ?? null,
    ],
  );
  return row.id;
}

export async function tick(meetingId: string, employeeId: string) {
  await sql("insert into public.attendance (meeting_id, employee_id) values ($1, $2)", [meetingId, employeeId]);
}
