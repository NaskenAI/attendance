import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { sendTogether } from "@/lib/email";
import { reviewRequestEmail } from "@/lib/email-content";
import { emailReviewRequests, hasSecretKey, recordDelivery, unclaimReviewEmails } from "@/lib/privileged";
import type { RequestMade, RequestProblem } from "@/lib/reviews";
import { sentBy } from "@/lib/team-email";

export const isReviewEmailReady = () => Boolean(process.env.RESEND_API_KEY && hasSecretKey());

type Asking = { profileId: string; pullRequestId: string; reviewerIds: string[]; note: string };

/**
 * Asks for a review in the app, with the requester's own session: the reviewers see it at once. When email is set up,
 * each reviewer with an address is also emailed. Nothing is changed on GitHub: the review happens there.
 */
export async function requestReviews(supabase: SupabaseClient<Database>, { profileId, pullRequestId, reviewerIds, note }: Asking) {
  const { data, error } = await supabase.rpc("request_review", { p_pull_request_id: pullRequestId, p_reviewer_ids: reviewerIds });
  if (error?.code === "22023" || error?.code === "42501") return "refused" as const;
  if (error) throw new Error("Could not ask for the review", { cause: error });
  const made = data as unknown as RequestMade | RequestProblem;
  if ("problem" in made) return made;
  return { ...made, email: isReviewEmailReady() ? await emailReviewers(profileId, made.ids, note) : ("off" as const) };
}

async function emailReviewers(profileId: string, requestIds: string[], note: string) {
  const request = await emailReviewRequests(profileId, requestIds);
  if (request === null) return "nobody" as const;
  if ("problem" in request) return request;
  const content = reviewRequestEmail(request, note);
  const { recipients } = request;
  const result = await sendTogether(
    recipients.map(({ id, address }) => ({
      from: sentBy(request.requester),
      to: address,
      reply_to: request.reply_to,
      ...content,
      tags: [{ name: "recipient", value: id }],
    })),
    `review-${recipients[0].id}`,
  );
  // Without a clear answer they stay "not confirmed", until a delivery event says more. One that certainly didn't
  // go out leaves the request as it was, in the app only.
  if (result.sent) {
    await Promise.all(recipients.map(({ id }, index) => recordDelivery(id, { status: "sent", resendId: result.ids[index] })));
  } else if (result.certain) {
    await unclaimReviewEmails(recipients.map(({ id }) => id));
  }
  return result;
}
