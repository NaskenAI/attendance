"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEmployee } from "@/lib/auth";
import type { FormState } from "@/lib/forms";
import { isReviewEmailReady, sendReviewRequests } from "@/lib/review-requests";
import { MAX_NOTE, MAX_REVIEWERS, type RequestProblem } from "@/lib/reviews";
import { startSync } from "@/lib/sync-reviews";

const schema = z.object({
  pull: z.uuid("Choose a pull request"),
  reviewers: z.array(z.uuid()).min(1, "Choose at least one reviewer").max(MAX_REVIEWERS, `Choose ${MAX_REVIEWERS} reviewers or fewer`),
  // The browser sends line breaks as two characters.
  note: z.string().transform((text) => text.replaceAll("\r\n", "\n").trim()).pipe(z.string().max(MAX_NOTE, `Use ${MAX_NOTE} characters or fewer`)),
});

export type RequestFormState = FormState<"pull" | "reviewers" | "note">;

function explain(problem: RequestProblem) {
  if (problem.problem === "asked") return `Not sent. ${problem.names.join(" and ")} already got a request for this pull request in the last 24 hours.`;
  const left = problem.left === 0 ? "no more" : `only ${problem.left} more`;
  return problem.problem === "requests"
    ? `Not sent. You can send ${left} requests today. The limit starts again at midnight UTC.`
    : `Not sent. The site can send ${left} emails today. The limit starts again at midnight UTC.`;
}

export async function requestReview(_previous: RequestFormState, formData: FormData): Promise<RequestFormState> {
  const profile = await requireEmployee();
  const values = { note: String(formData.get("note") ?? "") };
  const parsed = schema.safeParse({ pull: formData.get("pull"), reviewers: [...new Set(formData.getAll("reviewers"))], note: values.note });
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  if (!isReviewEmailReady()) return { values, message: "Email isn't set up, so requests can't be sent." };

  const { pull, reviewers, note } = parsed.data;
  const outcome = await sendReviewRequests({ profileId: profile.id, pullRequestId: pull, reviewerIds: reviewers, note });
  if (outcome === "refused") {
    return { values, message: "Not sent. The pull request is no longer open, or someone you chose can't be asked. Reload the page and choose again." };
  }
  if ("problem" in outcome) return { values, message: explain(outcome) };
  revalidatePath("/my/reviews");
  if (!outcome.result.sent) {
    return {
      values,
      message: outcome.result.limited
        ? "Not sent. The email service's limit for today is reached. It starts again at midnight UTC."
        : outcome.result.certain
          ? "Not sent. The email service refused it. Try again later."
          : "The email service didn't answer, so it may or may not have been sent. Look under My requests in a few minutes before trying again.",
    };
  }
  await startSync([outcome.repo], { force: true });
  redirect("/my/reviews?sent=1");
}
