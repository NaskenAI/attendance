"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireSuperAdmin } from "@/lib/auth";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/database/server";

export type LeaveState = FormState<"last_day" | "note">;

const leaveSchema = z.object({
  last_day: z.iso.date("Enter their last working day"),
  note: z.string().trim().max(1000, "Use at most 1,000 characters"),
});
const tryAgain = "Not changed. Reload the page and try again.";

function refresh() {
  revalidatePath("/", "layout");
}

/** For an employee, or with `manager` for a manager. The database checks who may, and the dates. */
export async function markAsLeft(kind: "employee" | "manager", id: string, _previous: LeaveState, formData: FormData): Promise<LeaveState> {
  await (kind === "manager" ? requireSuperAdmin() : requireAdmin());
  const values = readFields(formData, ["last_day", "note"]);
  const parsed = leaveSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const supabase = await createClient();
  const { last_day, note } = parsed.data;
  const { error } =
    kind === "manager"
      ? await supabase.rpc("mark_manager_as_left", { p_profile_id: z.uuid().parse(id), p_last_day: last_day, p_note: note || undefined })
      : await supabase.rpc("mark_as_left", { p_employee_id: z.uuid().parse(id), p_last_day: last_day, p_note: note || undefined });
  if (error?.code === "PT422") {
    return { values, errors: { last_day: [kind === "manager" ? "Choose a day after they joined, and within a year" : "Choose a day from their start date, and within a year"] } };
  }
  if (error) return { values, message: tryAgain };
  refresh();
  return { saved: "Marked as left" };
}

export async function restoreLeaver(kind: "employee" | "manager", id: string): Promise<{ message?: string }> {
  await (kind === "manager" ? requireSuperAdmin() : requireAdmin());
  const supabase = await createClient();
  const { error } =
    kind === "manager"
      ? await supabase.rpc("restore_manager", { p_profile_id: z.uuid().parse(id) })
      : await supabase.rpc("restore_leaver", { p_employee_id: z.uuid().parse(id) });
  if (error?.code === "23505") return { message: "Someone active has the same email. Change one of them first." };
  if (error) return { message: tryAgain };
  refresh();
  return {};
}

/** For someone who asks to be erased. The owner types their name. */
export async function eraseFormerEmployee(id: string, confirm: string): Promise<{ message?: string }> {
  await requireSuperAdmin();
  const { error } = await (await createClient()).rpc("erase_former_employee", { p_employee_id: z.uuid().parse(id), p_confirm: confirm });
  if (error?.code === "PT422") return { message: "Type their name exactly as shown." };
  if (error) return { message: tryAgain };
  refresh();
  return {};
}

export type RetentionState = FormState<"years">;

export async function setRetention(_previous: RetentionState, formData: FormData): Promise<RetentionState> {
  await requireSuperAdmin();
  const values = readFields(formData, ["years"]);
  const parsed = z
    .union([z.literal("").transform(() => null), z.coerce.number().int("Enter whole years").min(1, "At least 1 year").max(50, "At most 50 years")])
    .safeParse(values.years);
  if (!parsed.success) return { values, errors: { years: z.flattenError(parsed.error).formErrors } };
  const { error } = await (await createClient()).rpc("set_retention", { p_years: parsed.data as number });
  if (error) return { values, message: tryAgain };
  refresh();
  return { values, saved: "Setting saved" };
}
