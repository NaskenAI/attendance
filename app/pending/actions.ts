"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  full_name: z.string().trim().min(1, "Enter your full name").max(120, "Use 120 characters or fewer"),
  organisation: z.string().trim().min(1, "Enter your organisation").max(160, "Use 160 characters or fewer"),
  request_reason: z.string().trim().min(1, "Enter a short reason").max(500, "Use 500 characters or fewer"),
});

type Field = keyof z.infer<typeof requestSchema>;
export type RequestState = {
  saved?: boolean;
  message?: string;
  errors?: Partial<Record<Field, string[]>>;
  values?: Partial<Record<Field, string>>;
};

export async function submitAccessRequest(_previous: RequestState, formData: FormData): Promise<RequestState> {
  const text = (name: Field) => String(formData.get(name) ?? "");
  const values = {
    full_name: text("full_name"),
    organisation: text("organisation"),
    request_reason: text("request_reason"),
  };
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
  return { saved: true, values: parsed.data };
}
