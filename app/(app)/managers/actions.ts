"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accessLevels, type AccessChoice } from "@/lib/access-levels";
import { requireSuperAdmin } from "@/lib/auth";
import { duplicateErrors, employeeCode, employeeName } from "@/lib/employees";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const decisionSchema = z.object({
  id: z.uuid(),
  decision: z.enum(["approve", "reject", "revoke", "restore"]),
});

export type DecisionState = { error?: string };

export async function decideAccess(_previous: DecisionState, formData: FormData): Promise<DecisionState> {
  await requireSuperAdmin();
  const parsed = decisionSchema.safeParse({ id: formData.get("id"), decision: formData.get("decision") });
  if (!parsed.success) return { error: "That request was not valid." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_access", {
    p_profile_id: parsed.data.id,
    p_decision: parsed.data.decision,
  });
  revalidatePath("/", "layout");
  return error ? { error: "Not saved. Their access may have changed already; check the list and try again." } : {};
}

const employeeFields = ["project_id", "full_name", "employee_id", "start_date", "level"] as const;
const levelSchema = z.enum(Object.keys(accessLevels) as [AccessChoice, ...AccessChoice[]]);
const makeEmployeeSchema = z.object({
  project_id: z.uuid("Choose a project"),
  full_name: employeeName,
  employee_id: employeeCode,
  start_date: z.union([z.literal(""), z.iso.date("Enter a valid date")]),
  level: levelSchema,
});
export type MakeEmployeeState = FormState<(typeof employeeFields)[number]>;

/** Takes away an admin's access and adds them to a project as an employee, all or nothing. */
export async function makeEmployee(id: string, _previous: MakeEmployeeState, formData: FormData): Promise<MakeEmployeeState> {
  await requireSuperAdmin();
  const profileId = z.uuid().parse(id);
  const values = readFields(formData, employeeFields);
  const parsed = makeEmployeeSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  const { project_id, full_name, employee_id, start_date, level } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_employee", {
    p_profile_id: profileId,
    p_project_id: project_id,
    p_full_name: full_name,
    p_employee_id: employee_id ?? undefined,
    p_start_date: start_date || undefined,
    p_level: level === "none" ? undefined : level,
  });
  const duplicate = duplicateErrors(error);
  if (duplicate) {
    return duplicate.email
      ? { values, message: "They are already on another project as an employee. Archive that record first." }
      : { values, errors: duplicate };
  }
  if (error) return { values, message: "Nothing was changed. Reload the page and try again." };
  revalidatePath("/", "layout");
  return { values };
}

const accessSchema = z.object({
  profileId: z.uuid(),
  projectId: z.uuid(),
  level: levelSchema,
});
const accessNotSaved = { error: "Access not saved. Reload the page and try again." };

export async function setAccess(profileId: string, projectId: string, level: AccessChoice): Promise<DecisionState> {
  await requireSuperAdmin();
  const parsed = accessSchema.safeParse({ profileId, projectId, level });
  if (!parsed.success) return accessNotSaved;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_project_access", {
    p_profile_id: parsed.data.profileId,
    p_project_id: parsed.data.projectId,
    p_level: parsed.data.level === "none" ? undefined : parsed.data.level,
  });
  revalidatePath("/", "layout");
  if (error?.message === "a tech lead can only view other projects") return { error: "A tech lead can have only View on other projects." };
  if (error?.message === "only a tech lead can view other projects") return { error: "Only a tech lead can view other projects. Make them tech lead of their own project first." };
  return error ? accessNotSaved : {};
}

export async function manageAllProjects(profileId: string): Promise<DecisionState> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("manage_all_projects", { p_profile_id: z.uuid().parse(profileId) });
  revalidatePath("/", "layout");
  return error ? accessNotSaved : {};
}
