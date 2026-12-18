import "server-only";
import type { KnowledgeDraft, KnowledgeDraftFull, KnowledgeFull, KnowledgeHome, KnowledgeScopes, KnowledgeVersion } from "@/lib/knowledge";
import { markdownImages } from "@/lib/markdown";
import { createClient } from "@/lib/supabase/server";

async function call<T>(name: string, args: Record<string, unknown> = {}) {
  const supabase = await createClient();
  // The database checks who may read each one.
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw new Error(`Could not load ${name.replaceAll("_", " ")}`, { cause: error });
  return data as unknown as T;
}

export const getKnowledgeHome = (search?: string) => call<KnowledgeHome>("knowledge_home", { p_search: search });
export const getScopes = () => call<KnowledgeScopes>("knowledge_scopes");
export const getKnowledgePage = (id: string) => call<KnowledgeFull | null>("knowledge_page", { p_page_id: id });
export const getHistory = (id: string) => call<KnowledgeVersion[] | null>("knowledge_history", { p_page_id: id });
export const getVersion = (id: string, number: number) =>
  call<{ number: number; title: string; body: string; author: string | null; at: string } | null>("knowledge_version", { p_page_id: id, p_number: number });
export const getReaders = (id: string) => call<{ id: string; name: string; confirmed_at: string | null }[]>("knowledge_readers", { p_page_id: id });
export const getDraft = (id: string) => call<KnowledgeDraftFull | null>("knowledge_draft", { p_draft_id: id });
export const getMyDrafts = () => call<KnowledgeDraft[]>("my_knowledge_drafts");
export const getToReview = () => call<KnowledgeDraft[]>("knowledge_to_review");

/** Five-minute links for the private images a text uses. Storage signs only what the viewer may read. */
export async function signImages(...sources: string[]) {
  const names = [...new Set(sources.flatMap(markdownImages))];
  if (names.length === 0) return {};
  const { data } = await (await createClient()).storage.from("knowledge").createSignedUrls(names, 300);
  return Object.fromEntries((data ?? []).flatMap(({ path, signedUrl }) => (path && signedUrl ? [[path, signedUrl]] : [])));
}
