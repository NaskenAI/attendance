import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/** Loads a class from an id in the address, or shows "not found". */
export async function getClass(id: unknown) {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("classes")
    .select("id, name, description, timezone, term_start_date, low_attendance_threshold, archived")
    .eq("id", parsed.data)
    .maybeSingle();
  if (error) throw new Error("Could not load the class", { cause: error });
  return data ?? notFound();
}
