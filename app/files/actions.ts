"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fileSchema } from "@/lib/files";
import { readFields, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const fields = ["title", "purpose", "kind", "url"] as const;
export type FileFormState = FormState<(typeof fields)[number]>;

function refresh() {
  revalidatePath("/projects", "layout");
  revalidatePath("/my/files");
}

/** Adds a link when `fileId` is null, otherwise changes it. Row Level Security decides who may. */
export async function saveFile(
  projectId: string,
  fileId: string | null,
  _previous: FileFormState,
  formData: FormData,
): Promise<FileFormState> {
  const ids = z.object({ project: z.uuid(), file: z.uuid().nullable() }).parse({ project: projectId, file: fileId });
  const values = readFields(formData, fields);
  const parsed = fileSchema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const supabase = await createClient();
  if (ids.file) {
    const { data, error } = await supabase.from("project_files").update(parsed.data).eq("id", ids.file).select("id");
    if (error || data.length === 0) return { values, message: "Not saved. Reload the page and try again." };
  } else {
    const { error } = await supabase.from("project_files").insert({ ...parsed.data, project_id: ids.project });
    if (error) return { values, message: "Not added. Reload the page and try again." };
  }
  refresh();
  return { saved: ids.file ? "Link saved." : "Link added." };
}

export async function deleteFile(fileId: string): Promise<{ message?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_files").delete().eq("id", z.uuid().parse(fileId)).select("id");
  if (error || data.length === 0) return { message: "Not deleted. Reload the page and try again." };
  refresh();
  return {};
}
