"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { duplicateErrors, employeeCode, employeeName } from "@/lib/employees";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const approveFields = ["full_name", "employee_id", "project_id", "start_date"] as const;
const approveSchema = z.object({
  full_name: employeeName,
  employee_id: employeeCode,
  project_id: z.uuid("Choose a project"),
  start_date: z.union([z.literal(""), z.iso.date("Enter a valid date")]),
});
export type ApproveState = FormState<(typeof approveFields)[number]>;

const gone = "Not saved. The request may have been decided already; reload the page and check.";

export async function approveRequest(id: string, _previous: ApproveState, formData: FormData): Promise<ApproveState> {
  await requireAdmin();
  const profileId = z.uuid().parse(id);
  const values = readFields(formData, approveFields);
  const parsed = approveSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_employee_request", {
    p_profile_id: profileId,
    p_full_name: parsed.data.full_name,
    p_project_id: parsed.data.project_id,
    p_employee_id: parsed.data.employee_id ?? undefined,
    p_start_date: parsed.data.start_date || undefined,
  });
  const duplicate = duplicateErrors(error);
  if (duplicate) {
    return duplicate.email ? { values, message: `${duplicate.email[0]}.` } : { values, errors: duplicate };
  }
  if (error) return { values, message: gone };
  revalidatePath("/admins/requests");
  return { values };
}

export type RejectState = FormState<"reason">;

export async function rejectRequest(id: string, _previous: RejectState, formData: FormData): Promise<RejectState> {
  await requireAdmin();
  const profileId = z.uuid().parse(id);
  const values = readFields(formData, ["reason"]);
  const reason = values.reason.trim();
  if (reason.length > 300) return { values, errors: { reason: ["Use 300 characters or fewer"] } };

  const supabase = await createClient();
  const { error } = await supabase.rpc("reject_employee_request", {
    p_profile_id: profileId,
    p_reason: reason || undefined,
  });
  if (error) return { values, message: gone };
  revalidatePath("/admins/requests");
  return {};
}
