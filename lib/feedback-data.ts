import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Feedback, FeedbackThread, InboxFilter } from "@/lib/feedback";

async function call<T>(name: string, args: Record<string, unknown> = {}) {
  const supabase = await createClient();
  // The database checks who may read each one.
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw new Error(`Could not load ${name.replaceAll("_", " ")}`, { cause: error });
  return data as unknown as T;
}

export const getMyFeedback = () => call<Feedback[]>("my_feedback");
export const getFeedbackBadges = () => call<{ unseen: number; new: number }>("feedback_badges");
export const getOwnerName = () => call<string | null>("feedback_owner_name");
export const getSenders = () => call<{ id: string; name: string }[]>("feedback_senders");
export const getInbox = ({ kind, status, impact, sender, from, to, q }: InboxFilter) =>
  call<Feedback[]>("feedback_inbox", { p_kind: kind, p_status: status, p_impact: impact, p_sender: sender, p_from: from, p_to: to, p_search: q });

/** Opening it clears the sender's dot. */
export const openFeedback = (id: string) => call<FeedbackThread | null>("open_feedback", { p_feedback_id: id });

/** A link to the screenshot that works for five minutes. Storage lets only the sender and the owner make one. */
export async function screenshotLink(name: string) {
  const supabase = await createClient();
  const { data } = await supabase.storage.from("feedback").createSignedUrl(name, 300);
  return data?.signedUrl ?? null;
}

/** The app version, short, from the deployment. Empty when running locally. */
export const appVersion = () => process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null;
