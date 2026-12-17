import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { SharedToDo, ToDo } from "@/lib/to-dos";

export async function getMyToDos() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_to_dos");
  if (error) throw new Error("Could not load your to-dos", { cause: error });
  return data as unknown as ToDo[];
}

export async function getSharedToDos() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shared_to_dos");
  if (error) throw new Error("Could not load shared to-dos", { cause: error });
  return data as unknown as SharedToDo[];
}
