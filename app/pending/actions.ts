"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { employeeCode, employeeName } from "@/lib/employees";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  full_name: z.string().trim().min(1, "Enter your full name").max(120, "Use 120 characters or fewer"),
  organisation: z.string().trim().min(1, "Enter your organisation").max(160, "Use 160 characters or fewer"),
  request_reason: z.string().trim().min(1, "Enter a short reason").max(500, "Use 500 characters or fewer"),
});

const fields = ["full_name", "organisation", "request_reason"] as const;
export type RequestState = FormState<(typeof fields)[number]>;

export async function submitAccessRequest(_previous: RequestState, formData: FormData): Promise<RequestState> {
  const values = readFields(formData, fields);
  const parsed = requestSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  // The database checks that the caller is pending and limits how often.
  const supabase = await createClient();
  const { error, status } = await supabase.rpc("submit_access_request", {
    p_full_name: parsed.data.full_name,
    p_organisation: parsed.data.organisation,
    p_reason: parsed.data.request_reason,
  });
  if (error) {
    return {
      values,
      message:
        status === 429
          ? "You have updated this several times. Try again in an hour."
          : "Your details could not be saved. Reload the page and try again.",
    };
  }
  revalidatePath("/pending");
  return { saved: "Details saved.", values: parsed.data };
}

const employeeFields = ["full_name", "employee_id", "project_id"] as const;
const employeeRequestSchema = z.object({
  full_name: employeeName,
  employee_id: employeeCode,
  project_id: z.uuid("Choose a project"),
});
export type EmployeeRequestState = FormState<(typeof employeeFields)[number]>;

/** The email is never sent from here: the database takes it from the verified account. */
export async function submitEmployeeRequest(
  _previous: EmployeeRequestState,
  formData: FormData,
): Promise<EmployeeRequestState> {
  const values = readFields(formData, employeeFields);
  const parsed = employeeRequestSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  // The database checks that the caller is pending and has no open request.
  const supabase = await createClient();
  const { error, status } = await supabase.rpc("submit_employee_request", {
    p_full_name: parsed.data.full_name,
    p_project_id: parsed.data.project_id,
    p_employee_id: parsed.data.employee_id ?? undefined,
  });
  if (error && status !== 409) {
    return {
      values,
      message:
        status === 429
          ? "You have asked several times. Try again in an hour."
          : "Your request was not sent. Reload the page and try again.",
    };
  }
  revalidatePath("/pending");
  redirect("/pending");
}
