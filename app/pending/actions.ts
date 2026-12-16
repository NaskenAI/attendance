"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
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
