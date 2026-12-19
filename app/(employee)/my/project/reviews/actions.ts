"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEmployee } from "@/lib/auth";
import type { FormState } from "@/lib/forms";
import { requestReviews } from "@/lib/review-requests";
import { type EmailProblem, MAX_NOTE, MAX_REVIEWERS, type RequestProblem } from "@/lib/reviews";
import { createClient } from "@/lib/supabase/server";
import { startSync } from "@/lib/sync-reviews";

const schema = z.object({
  pull: z.uuid("Choose a pull request"),
  reviewers: z.array(z.uuid()).min(1, "Choose at least one reviewer").max(MAX_REVIEWERS, `Choose ${MAX_REVIEWERS} reviewers or fewer`),
  // The browser sends line breaks as two characters.
  note: z.string().transform((text) => text.replaceAll("\r\n", "\n").trim()).pipe(z.string().max(MAX_NOTE, `Use ${MAX_NOTE} characters or fewer`)),
});

export type RequestFormState = FormState<"pull" | "reviewers" | "note">;

function explain(problem: RequestProblem) {
  if (problem.problem === "asked") {
    return `Not sent. ${problem.names.join(" and ")} already ${problem.names.length === 1 ? "has" : "have"} a request for this pull request, from the last 24 hours or on GitHub.`;
  }
  const left = problem.left === 0 ? "no more" : `only ${problem.left} more`;
  return `Not sent. You can send ${left} requests today. The limit starts again at midnight UTC.`;
}

/** Which email problem to mention after the requests were made, by its code in the address. Null when there is none. */
function emailProblem(email: Exclude<Awaited<ReturnType<typeof requestReviews>>, "refused" | RequestProblem>["email"]): EmailProblem | null {
  if (email === "off" || email === "nobody") return null;
  if ("problem" in email) return "limit";
  if (email.sent) return null;
  if (email.limited) return "service-limit";
  return email.certain ? "refused" : "unsure";
}

export async function requestReview(_previous: RequestFormState, formData: FormData): Promise<RequestFormState> {
  const profile = await requireEmployee();
  const values = { note: String(formData.get("note") ?? "") };
  const parsed = schema.safeParse({ pull: formData.get("pull"), reviewers: [...new Set(formData.getAll("reviewers"))], note: values.note });
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };

  const { pull, reviewers, note } = parsed.data;
  const outcome = await requestReviews(await createClient(), { profileId: profile.id, pullRequestId: pull, reviewerIds: reviewers, note });
  if (outcome === "refused") {
    return { values, message: "Not sent. The pull request is no longer open, or someone you chose can't be asked. Reload the page and choose again." };
  }
  if ("problem" in outcome) return { values, message: explain(outcome) };
  revalidatePath("/my/project/reviews");
  await startSync([outcome.repo], { force: true });
  const problem = emailProblem(outcome.email);
  redirect(problem ? `/my/project/reviews?sent=1&email=${problem}` : "/my/project/reviews?sent=1");
}
