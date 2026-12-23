"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin, requireProjectViewer, requireSuperAdmin } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { MAX_IMPORT_ROWS, matchKey, type EmployeeRow } from "@/lib/employee-import";
import { asksAdmin, duplicateErrors, emailTaken, employeeCode, employeeEmail, employeeName, newEmployee } from "@/lib/employees";
import { isInviteEmailReady, linkAddress, sendEmployeeSignIn } from "@/lib/manager-invites";
import { employeeSignInInstructions } from "@/lib/sign-in-instructions";
import { createClient } from "@/lib/database/server";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer`)
    .transform((value) => value || null);

const employeeSchema = z.object({
  full_name: employeeName,
  employee_id: employeeCode,
  email: employeeEmail,
  // Left empty for a new employee, the database uses today in the project's timezone.
  start_date: z.union([z.literal(""), z.iso.date("Enter a valid date")]).transform((value) => value || undefined),
  phone: z
    .string()
    .trim()
    .regex(/^$|^[+(\d][\d\s().-]{2,31}$/, "Enter a valid phone number")
    .transform((value) => value || null),
  notes: optionalText(1000),
});

const fields = ["full_name", "employee_id", "email", "start_date", "phone", "notes"] as const;
export type EmployeeFormState = FormState<(typeof fields)[number]> & {
  /** After adding someone with an email: how they sign in, and whether they were emailed it. */
  signIn?: { name: string; instructions: string; emailed: boolean };
};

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
  await requireProjectViewer();
  const project_id = z.uuid().parse(projectId);
  const values = readFields(formData, fields);
  const parsed = employeeSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  if (!(await isOpenProject(project_id))) return { values, message: "This project is archived. Restore it first." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("employees").insert(newEmployee({ project_id, ...parsed.data })).select("id").single();
  const duplicate = duplicateErrors(error);
  if (duplicate) return { values, errors: duplicate };
  if (error) return { values, message: asksAdmin(error) ?? notSaved };
  revalidatePath("/", "layout");
  const { full_name, email } = parsed.data;
  if (!email) return { saved: `${full_name} added` };
  return { saved: `${full_name} added`, signIn: { name: full_name, instructions: employeeSignInInstructions(await linkAddress(), email), emailed: await emailSignIn(data.id) } };
}

/** Emails a new employee how to sign in, when email is set up and the day's emails allow. Says whether it went. */
async function emailSignIn(employeeId: string) {
  if (!isInviteEmailReady()) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("claim_sign_in_email", { p_employee_id: employeeId });
  if (error || !data) return false;
  return sendEmployeeSignIn(employeeId, data as unknown as { email: string; project: string });
}

export async function updateEmployee(
  employeeId: string,
  _previous: EmployeeFormState,
  formData: FormData,
): Promise<EmployeeFormState> {
  await requireProjectViewer();
  const id = z.uuid().parse(employeeId);
  const values = readFields(formData, fields);
  const parsed = employeeSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  if (!parsed.data.start_date) return { values, errors: { start_date: ["Enter a start date"] } };

  const supabase = await createClient();
  const { data, error } = await supabase.from("employees").update(parsed.data).eq("id", id).select("id");
  const duplicate = duplicateErrors(error);
  if (duplicate) return { values, errors: duplicate };
  if (error || data.length === 0) return { values, message: asksAdmin(error) ?? notSaved };
  revalidatePath("/", "layout");
  return { values, saved: "Employee saved" };
}

export async function setEmployeeStatus(
  employeeId: string,
  status: "active" | "archived",
): Promise<{ message?: string }> {
  await requireProjectViewer();
  const values = z.object({ id: z.uuid(), status: z.enum(["active", "archived"]) }).parse({ id: employeeId, status });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .update({ status: values.status })
    .eq("id", values.id)
    .select("id");
  if (duplicateErrors(error)) return { message: `${emailTaken}. Change one of them first.` };
  if (asksAdmin(error)) return { message: asksAdmin(error)! };
  if (error || data.length === 0) return { message: "Not changed. Check your connection and try again." };
  revalidatePath("/", "layout");
  return {};
}

/** Archives their record and unlinks it. They start with no project access. */
export async function makeAdmin(employeeId: string): Promise<{ error?: string }> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_admin", { p_employee_id: z.uuid().parse(employeeId) });
  if (error) return { error: "Not changed. Reload the page and try again." };
  revalidatePath("/", "layout");
  return {};
}

const moveSchema = z.object({ project_id: z.uuid("Choose a project"), date: z.iso.date("Enter a valid date") });
export type MoveEmployeeState = FormState<"project_id" | "date">;

/** Closes their record here and opens one on the new project. The database checks who may. */
export async function moveEmployee(employeeId: string, _previous: MoveEmployeeState, formData: FormData): Promise<MoveEmployeeState> {
  await requireAdmin();
  const id = z.uuid().parse(employeeId);
  const values = readFields(formData, ["project_id", "date"]);
  const parsed = moveSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("move_employee", {
    p_employee_id: id,
    p_project_id: parsed.data.project_id,
    p_date: parsed.data.date,
  });
  if (error?.code === "PT422") {
    return { values, errors: { date: ["Choose a date from their start date up to today"] } };
  }
  if (error) return { values, message: "Not moved. Reload the page and try again." };
  revalidatePath("/", "layout");
  redirect(`/employees/${data}?moved=1`);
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
  revalidatePath("/", "layout");
  redirect(`/projects/${employee.project_id}/people`);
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
      email: z
        .string()
        .nullable()
        .transform((value) => value ?? "")
        .pipe(employeeEmail),
    }),
  )
  .min(1)
  .max(MAX_IMPORT_ROWS);

/** Adds every row or none. Returns an error, or redirects to the project. */
export async function importEmployees(
  projectId: string,
  rows: EmployeeRow[],
): Promise<{ error: string }> {
  await requireProjectViewer();
  const project_id = z.uuid().parse(projectId);
  const parsed = importSchema.safeParse(rows);
  if (!parsed.success) return { error: "Some rows are not valid. No employees were added." };
  if (!(await isOpenProject(project_id))) return { error: "This project is archived. Restore it first." };

  const supabase = await createClient();
  const { error } = await supabase.from("employees").insert(parsed.data.map((row) => newEmployee({ project_id, ...row })));
  revalidatePath("/", "layout");
  if (duplicateErrors(error)) {
    return { error: "An employee ID or email is already in use, perhaps in a project you cannot see. No employees were added." };
  }
  if (asksAdmin(error)) {
    return { error: "Someone in the list asked to join, so a manager has to decide about them. No employees were added." };
  }
  if (error) return { error: "No employees were added. Check your connection and try again." };
  redirect(`/projects/${project_id}/people?added=${parsed.data.length}`);
}
