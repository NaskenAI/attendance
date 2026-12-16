import "server-only";
import { z } from "zod";
import { tidy } from "@/lib/employee-import";
import { createClient } from "@/lib/supabase/server";

const PAGE_SIZE = 1000; // The most rows the API returns at once.

/** Every employee, archived ones included, in one project or in all of them. */
export async function listEmployees(projectId?: string) {
  const supabase = await createClient();
  const employees = [];
  for (;;) {
    let query = supabase
      .from("employees")
      .select("id, full_name, employee_id, status, project:projects!inner(id, name)")
      .order("id")
      .range(employees.length, employees.length + PAGE_SIZE - 1);
    if (projectId) query = query.eq("project_id", projectId);
    const { data, error } = await query;
    if (error) throw new Error("Could not load employees", { cause: error });
    employees.push(...data);
    if (data.length < PAGE_SIZE) return employees;
  }
}

export const employeeName = z
  .string()
  .transform(tidy)
  .pipe(z.string().min(1, "Enter the employee's name").max(120, "Use 120 characters or fewer"));

export const employeeCode = z
  .string()
  .transform(tidy)
  .pipe(z.string().max(40, "Use 40 characters or fewer"))
  .transform((value) => value || null);
