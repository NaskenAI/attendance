import "server-only";
import type { Sharing, SharedKind } from "@/lib/sharing";
import { createClient } from "@/lib/supabase/server";

/** The viewer's usual setting for one kind of item. */
export async function getSharing(kind: SharedKind) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("sharing_settings").select("sharing, shared_with, as_busy").eq("kind", kind).maybeSingle();
  if (error) throw new Error("Could not load your sharing setting", { cause: error });
  return { sharing: (data?.sharing ?? "private") as Sharing, people: data?.shared_with ?? [], asBusy: data?.as_busy ?? false };
}

export async function getPeopleToShareWith() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("people_to_share_with");
  if (error) throw new Error("Could not load people", { cause: error });
  return data;
}
