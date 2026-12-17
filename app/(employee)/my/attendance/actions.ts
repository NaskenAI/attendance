"use server";

import { revalidatePath } from "next/cache";
import { requireEmployee } from "@/lib/auth";
import { employeeName } from "@/lib/employees";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

export type NameState = FormState<"full_name">;

export async function saveMyName(_previous: NameState, formData: FormData): Promise<NameState> {
  await requireEmployee();
  const values = readFields(formData, ["full_name"]);
  const parsed = employeeName.safeParse(values.full_name);
  if (!parsed.success) return { values, errors: { full_name: [parsed.error.issues[0].message] } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_name", { p_full_name: parsed.data });
  if (error) return { values, message: "Your name was not saved. Reload the page and try again." };
  revalidatePath("/my/attendance");
  return { values: { full_name: parsed.data }, saved: "Name saved." };
}
