import "server-only";
import { cache } from "react";
import { noAttention, type Attention, type ReadKind } from "@/lib/attention-state";
import { isGitHubReady } from "@/lib/github";
import { createClient } from "@/lib/supabase/server";

/**
 * Everything that needs the viewer: To do, New for you, unread counts, tips and settings. One database call per page
 * load: cache() shares the answer between the sidebar, the bell, the tab title and the page itself. This is the only
 * place that asks for it (a test checks).
 */
export const getAttention = cache(async (): Promise<Attention> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_attention", { p_github: isGitHubReady() });
  if (error || !data) return noAttention;
  return data as unknown as Attention;
});

/** Which of the rows a list shows are unread for the viewer. */
export async function getUnread(kind: ReadKind, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const supabase = await createClient();
  const { data } = await supabase.rpc("unread_items", { p_kind: kind, p_ids: ids.slice(0, 500) });
  return new Set((data as string[] | null) ?? []);
}

/** The viewer's review requests still waiting for them, with their pull request's address. */
export async function getWaitingRequests(): Promise<{ id: string; url: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_waiting_review_requests");
  return (data as { id: string; url: string }[] | null) ?? [];
}

/** Opening an item marks it read for the viewer. */
export async function markOpened(kind: ReadKind, id: string) {
  const supabase = await createClient();
  await supabase.rpc("mark_read", { p_kind: kind, p_ids: [id] });
}
