import "server-only";
import { z } from "zod";
import type { Database } from "@/lib/database.types";
import { emailPattern, tidy } from "@/lib/employee-import";
import { todayIn } from "@/lib/dates";
import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const PAGE_SIZE = 1000; // The most rows the API returns at once.

/** Every employee, archived ones included, in one project or in all of them. */
export async function listEmployees(projectId?: string) {
  const supabase = await createClient();
  const employees = [];
  for (;;) {
    let query = supabase
      .from("employees")
      .select("id, full_name, employee_id, email, status, profile_id, moved_to, left_on, signed_in, project:projects!inner(id, name, timezone)")
      .order("id")
      .range(employees.length, employees.length + PAGE_SIZE - 1);
    if (projectId) query = query.eq("project_id", projectId);
    const { data, error } = await query;
    if (error) throw new Error("Could not load employees", { cause: error });
    employees.push(...data);
    if (data.length < PAGE_SIZE) return employees;
  }
}

/**
 * A project's people by name only, for a tech lead who may view it but not see its
 * people's details. Shaped like listEmployees, with nothing personal.
 */
export async function listNames(project: { id: string; name: string; timezone: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_people", { p_project_id: project.id });
  if (error) throw new Error("Could not load the project's people", { cause: error });
  return data.map((person) => ({
    ...person,
    employee_id: null,
    email: null,
    profile_id: null,
    // Whether they signed in is not for them to know either.
    signed_in: null,
    project: { id: project.id, name: project.name, timezone: project.timezone },
  }));
}

/**
 * Someone on a project the viewer sees only as a tech lead with View: their name and
 * project, nothing more. Null when they aren't on one of those projects.
 */
export async function findViewedPerson(employeeId: string) {
  const views = (await getViewer())?.profile?.views ?? [];
  const supabase = await createClient();
  for (const project of views) {
    const { data, error } = await supabase.rpc("project_people", { p_project_id: project.id });
    if (error) throw new Error("Could not load the project's people", { cause: error });
    const person = data.find(({ id }) => id === employeeId);
    if (person) return { full_name: person.full_name, project_id: project.id };
  }
  return null;
}

/** On the Archived list: archived, or past their last working day even before the daily job archives them. */
export const isFormer = (employee: { status: string; left_on: string | null; project: { timezone: string } }) =>
  employee.status === "archived" || (employee.left_on !== null && employee.left_on < todayIn(employee.project.timezone));

export const employeeName = z
  .string()
  .transform(tidy)
  .pipe(z.string().min(1, "Enter the employee's name").max(120, "Use 120 characters or fewer"));

export const employeeCode = z
  .string()
  .transform(tidy)
  .pipe(z.string().max(40, "Use 40 characters or fewer"))
  .transform((value) => value || null);

/** Stored in lower case, so it matches the email Google gives at sign-in. */
export const employeeEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.union([z.literal(""), z.email({ pattern: emailPattern, error: "Enter a valid email address" }).max(254)]))
  .transform((value) => value || null);

export const emailTaken = "Another active employee has this email";
export const idTaken = "Another employee, in any project and active or archived, has this ID";

/** Which field broke a "must be unique" rule, as form errors. */
export function duplicateErrors(error: { code: string; message: string } | null) {
  if (error?.code !== "23505") return null;
  return error.message.includes("employees_active_email_key") ? { email: [emailTaken] } : { employee_id: [idTaken] };
}

/** The database lets only an admin add someone who asked to join, even by their email. Null for any other error. */
export const asksAdmin = (error: { code: string; message: string } | null) =>
  error?.code === "42501" && error.message.includes("asked to join")
    ? "Not saved. Someone with this email asked to join, so a manager has to decide."
    : null;

type Insert = Database["public"]["Tables"]["employees"]["Insert"];

/** A trigger fills an empty start date, which the generated types cannot know. */
export const newEmployee = (row: Omit<Insert, "start_date"> & { start_date?: string }) => row as Insert;
