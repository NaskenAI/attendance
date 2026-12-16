"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin, requireSuperAdmin } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { MAX_IMPORT_ROWS, matchKey } from "@/lib/employee-import";
import { employeeCode, employeeName } from "@/lib/employees";
import { createClient } from "@/lib/supabase/server";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer`)
    .transform((value) => value || null);

const employeeSchema = z.object({
  full_name: employeeName,
  employee_id: employeeCode,
  email: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.email("Enter a valid email address").max(254)]))
    .transform((value) => value || null),
  phone: z
    .string()
    .trim()
    .regex(/^$|^[+(\d][\d\s().-]{2,31}$/, "Enter a valid phone number")
    .transform((value) => value || null),
  notes: optionalText(1000),
});

const fields = ["full_name", "employee_id", "email", "phone", "notes"] as const;
export type EmployeeFormState = FormState<(typeof fields)[number]>;

const UNIQUE_VIOLATION = "23505";
const idTaken = "Another employee, in any project and active or archived, has this ID";
const notSaved = "The employee was not saved. Check your connection and try again.";

async function isOpenProject(projectId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("projects").select("id").eq("id", projectId).eq("archived", false).maybeSingle();
  return data !== null;
}

export async function addEmployee(
  projectId: string,
  _previous: EmployeeFormState,
  formData: FormData,
): Promise<EmployeeFormState> {
  await requireAdmin();
  const project_id = z.uuid().parse(projectId);
  const values = readFields(formData, fields);
  const parsed = employeeSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  if (!(await isOpenProject(project_id))) return { values, message: "This project is archived. Restore it first." };

  const supabase = await createClient();
  const { error } = await supabase.from("employees").insert({ project_id, ...parsed.data });
  if (error?.code === UNIQUE_VIOLATION) return { values, errors: { employee_id: [idTaken] } };
  if (error) return { values, message: notSaved };
  revalidatePath("/employees");
  return { saved: `${parsed.data.full_name} added. You can add another.` };
}

export async function updateEmployee(
  employeeId: string,
  _previous: EmployeeFormState,
  formData: FormData,
): Promise<EmployeeFormState> {
  await requireAdmin();
  const id = z.uuid().parse(employeeId);
  const values = readFields(formData, fields);
  const parsed = employeeSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase.from("employees").update(parsed.data).eq("id", id).select("id");
  if (error?.code === UNIQUE_VIOLATION) return { values, errors: { employee_id: [idTaken] } };
  if (error || data.length === 0) return { values, message: notSaved };
  revalidatePath("/employees");
  return { values, saved: "Employee saved." };
}

export async function setEmployeeStatus(employeeId: string, status: "active" | "archived") {
  await requireAdmin();
  const values = z.object({ id: z.uuid(), status: z.enum(["active", "archived"]) }).parse({ id: employeeId, status });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .update({ status: values.status })
    .eq("id", values.id)
    .select("id");
  if (error || data.length === 0) throw new Error("Could not change the employee", { cause: error });
  revalidatePath("/employees");
}

export async function deleteEmployee(
  employeeId: string,
  _previous: FormState<"confirmation">,
  formData: FormData,
): Promise<FormState<"confirmation">> {
  await requireSuperAdmin();
  const id = z.uuid().parse(employeeId);
  const values = readFields(formData, ["confirmation"]);
  const supabase = await createClient();
  const { data: employee } = await supabase.from("employees").select("full_name, project_id").eq("id", id).maybeSingle();
  if (!employee) return { values, message: "This employee no longer exists." };
  if (matchKey(values.confirmation) !== matchKey(employee.full_name)) {
    return { values, errors: { confirmation: ["This does not match the employee's name"] } };
  }

  const { data, error } = await supabase.from("employees").delete().eq("id", id).select("id");
  if (error || data.length === 0) return { values, message: "The employee was not deleted. Try again." };
  revalidatePath("/employees");
  redirect(`/employees?project=${employee.project_id}`);
}

const importSchema = z
  .array(
    z.object({
      full_name: employeeName,
      employee_id: z
        .string()
        .nullable()
        .transform((value) => value ?? "")
        .pipe(employeeCode),
    }),
  )
  .min(1)
  .max(MAX_IMPORT_ROWS);

/** Adds every row or none. Returns an error, or redirects to the project. */
export async function importEmployees(
  projectId: string,
  rows: { full_name: string; employee_id: string | null }[],
): Promise<{ error: string }> {
  await requireAdmin();
  const project_id = z.uuid().parse(projectId);
  const parsed = importSchema.safeParse(rows);
  if (!parsed.success) return { error: "Some rows are not valid. No employees were added." };
  if (!(await isOpenProject(project_id))) return { error: "This project is archived. Restore it first." };

  const supabase = await createClient();
  const { error } = await supabase.from("employees").insert(parsed.data.map((row) => ({ project_id, ...row })));
  revalidatePath("/employees");
  if (error?.code === UNIQUE_VIOLATION) {
    return { error: "A employee ID is already in use. No employees were added. Check the list again." };
  }
  if (error) return { error: "No employees were added. Check your connection and try again." };
  redirect(`/employees?project=${project_id}&added=${parsed.data.length}`);
}
