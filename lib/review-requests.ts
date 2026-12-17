import "server-only";
import { sendTogether } from "@/lib/email";
import { reviewRequestEmail } from "@/lib/email-content";
import { beginReviewRequests, hasSecretKey, recordDelivery } from "@/lib/privileged";
import { sentBy } from "@/lib/team-email";

export const isReviewEmailReady = () => Boolean(process.env.RESEND_API_KEY && hasSecretKey());

type Asking = { profileId: string; pullRequestId: string; reviewerIds: string[]; note: string };

/** Emails each reviewer. Nothing is changed on GitHub: the review happens there. */
export async function sendReviewRequests({ profileId, pullRequestId, reviewerIds, note }: Asking) {
  const request = await beginReviewRequests(profileId, pullRequestId, reviewerIds);
  if (request === "refused" || "problem" in request) return request;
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
  // Without a clear answer they stay "not confirmed", until a delivery event says more.
  if (result.sent || result.certain) {
    await Promise.all(
      recipients.map(({ id }, index) =>
        recordDelivery(id, result.sent ? { status: "sent", resendId: result.ids[index] } : { status: "failed" }),
      ),
    );
  }
  return { repo: request.repo, result };
}
