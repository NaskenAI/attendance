"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accessLevels, type AccessChoice } from "@/lib/access-levels";
import { requireSuperAdmin } from "@/lib/auth";
import { duplicateErrors, employeeCode, employeeName } from "@/lib/employees";
import { APP_TIME_ZONE, formatDate, formatDay } from "@/lib/dates";
import { readFields, type FormState } from "@/lib/forms";
import { isInviteEmailReady, linkAddress, sendManagerInvite } from "@/lib/manager-invites";
import { signInInstructions } from "@/lib/sign-in-instructions";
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

const inviteSchema = z.object({
  full_name: z.string().trim().min(1, "Enter their full name").max(120, "Use 120 characters or fewer"),
  email: z.email("Enter the Google email they will sign in with").trim().toLowerCase().max(254, "Use 254 characters or fewer"),
});
type Access = { project_id: string; level: "view" | "manage" }[];

/** The project access chosen in an invite form: one select for each project, named access:<project id>. */
function accessFrom(formData: FormData): Access {
  return [...formData.entries()].flatMap(([key, value]) => {
    const project = key.startsWith("access:") ? z.uuid().safeParse(key.slice("access:".length)) : null;
    const level = z.enum(["view", "manage"]).safeParse(value);
    return project?.success && level.success ? [{ project_id: project.data, level: level.data }] : [];
  });
}

export type InviteState = FormState<"full_name" | "email"> & {
  /** Asked before adding someone rejected or revoked before. */
  confirm?: string;
  /** An employee already has this email. */
  employee?: { name: string; href: string };
  done?: { approved: boolean; name: string; email: string; emailed: boolean; instructions: string };
};

type InviteAnswer =
  | { status: "approved" | "invited"; id: string; emailed?: boolean }
  | { problem: "employee"; employee_id: string; name: string }
  | { problem: "confirm"; role: "rejected" | "revoked"; decided_at: string | null }
  | { problem: "manager" | "invited" }
  | { problem: "former_manager"; left_on: string };

/** Adds a manager by email: a pre-approved invite, or a manager at once for someone already waiting. */
export async function inviteManager(_previous: InviteState, formData: FormData): Promise<InviteState> {
  await requireSuperAdmin();
  const values = readFields(formData, ["full_name", "email"] as const);
  const parsed = inviteSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { full_name, email } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invite_manager", {
    p_email: email,
    p_full_name: full_name,
    p_access: accessFrom(formData),
    p_confirm: formData.get("confirm") === "1",
    p_email_them: isInviteEmailReady(),
  });
  if (error) return { values, message: "Not saved. Reload the page and try again." };
  const answer = data as unknown as InviteAnswer;
  if ("problem" in answer) {
    switch (answer.problem) {
      case "employee":
        return { values, employee: { name: answer.name, href: `/employees/${answer.employee_id}` } };
      case "confirm": {
        const when = answer.decided_at ? ` on ${formatDate(answer.decided_at, APP_TIME_ZONE)}` : "";
        return { values, confirm: `This email was ${answer.role}${when}. Add them anyway?` };
      }
      case "manager":
        return { values, errors: { email: ["They are already a manager."] } };
      case "former_manager":
        return { values, errors: { email: [`They were a manager until ${formatDay(answer.left_on)}. Use Restore on the Left tab.`] } };
      case "invited":
        return { values, errors: { email: ["They already have an invite. Change or renew it below."] } };
    }
  }
  const emailed = answer.status === "invited" && answer.emailed === true && (await sendManagerInvite(answer.id, email));
  revalidatePath("/", "layout");
  return { done: { approved: answer.status === "approved", name: full_name, email, emailed, instructions: signInInstructions(await linkAddress(), email) } };
}

export async function changeInvite(inviteId: string, formData: FormData): Promise<DecisionState> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_manager_invite", { p_invite_id: z.uuid().parse(inviteId), p_access: accessFrom(formData) });
  revalidatePath("/managers");
  return error ? { error: "Not saved. The invite may have been used or revoked. Reload the page." } : {};
}

export async function revokeInvite(inviteId: string): Promise<DecisionState> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_manager_invite", { p_invite_id: z.uuid().parse(inviteId) });
  revalidatePath("/managers");
  return error ? { error: "Not revoked. It may have been used already. Reload the page." } : {};
}

/** Another 30 days, and the email again when email is set up. */
export async function renewInvite(inviteId: string, email: string): Promise<DecisionState & { emailed?: boolean }> {
  await requireSuperAdmin();
  const id = z.uuid().parse(inviteId);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("renew_manager_invite", { p_invite_id: id, p_email_them: isInviteEmailReady() });
  if (error) return { error: "Not renewed. It may have been used or revoked. Reload the page." };
  const emailed = data === true && (await sendManagerInvite(id, z.email().parse(email)));
  revalidatePath("/managers");
  return { emailed };
}
