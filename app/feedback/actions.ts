"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { feedbackUpdateEmail } from "@/lib/email-content";
import { appVersion } from "@/lib/feedback-data";
import { feedbackPage } from "@/lib/feedback";
import { readFields, type FormState } from "@/lib/forms";
import { checkUpload, uploadLink, type ImageType } from "@/lib/private-files";
import { appUrl, isReportEmailReady } from "@/lib/report-emails";
import { requestOrigin } from "@/lib/request-origin";
import { createClient } from "@/lib/database/server";

const tryAgain = "Not sent. Reload the page and try again.";

/**
 * A one-time link to upload the screenshot straight to the private bucket, so a large image never passes through
 * the app's server. The database checks the folder belongs to the person asking.
 */
export async function screenshotUpload(type: ImageType, size: number): Promise<{ path: string; url: string } | { message: string }> {
  const profile = await requireMember();
  const path = `${profile.id}/${crypto.randomUUID()}.${type === "image/png" ? "png" : "jpg"}`;
  const url = await uploadLink("feedback", path, type, size);
  if (!url) return { message: "The screenshot couldn't be added. Send without it, or try again." };
  return { path, url };
}

export type FeedbackState = FormState<"kind" | "title" | "details" | "impact" | "page" | "time_zone" | "browser" | "screenshot">;
const schema = z.object({
  kind: z.enum(["bug", "idea"], "Choose what this is about"),
  title: z.string().trim().min(1, "Give it a title").max(150, "Use 150 characters or fewer"),
  details: z.string().trim().max(5000, "Use 5,000 characters or fewer"),
  impact: z.enum(["blocks", "slows", "nice"], "Choose how much it affects your work"),
  page: z.string().transform(feedbackPage),
  time_zone: z.string().regex(/^[A-Za-z0-9_+/-]{1,64}$/).nullable().catch(null),
  browser: z.string().max(120).nullable().catch(null),
  screenshot: z.string().max(200).transform((value) => value || null),
});

export async function sendFeedback(_previous: FeedbackState, formData: FormData): Promise<FeedbackState> {
  const profile = await requireMember();
  const values = readFields(formData, ["kind", "title", "details", "impact", "page", "time_zone", "browser", "screenshot"]);
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { kind, title, details, impact, page, time_zone, browser, screenshot } = parsed.data;
  if (screenshot?.startsWith(`${profile.id}/`)) await checkUpload("feedback", screenshot);
  const { data, error } = await (await createClient()).rpc("send_feedback", {
    p_kind: kind, p_title: title, p_details: details, p_impact: impact, p_page: page as string, p_app_version: appVersion() as string,
    p_time_zone: time_zone as string, p_browser: browser as string, p_screenshot: screenshot ?? undefined,
  });
  if (error?.code === "22023" && screenshot) return { values, errors: { screenshot: ["This screenshot can't be used. Choose it again."] } };
  if (error) return { values, message: tryAgain };
  revalidatePath("/feedback", "layout");
  redirect(`/feedback/new?sent=${data}`);
}

export type ReplyState = FormState<"note" | "reason" | "fixed_in">;

/** After the owner writes, the sender gets one email, if email is set up and today's limit has room. */
async function tellSender(id: string) {
  if (!isReportEmailReady()) return;
  const supabase = await createClient();
  const { data: address } = await supabase.rpc("claim_feedback_email", { p_feedback_id: id });
  if (!address) return;
  const { data: request } = await supabase.from("feedback").select("title").eq("id", id).single();
  const content = feedbackUpdateEmail(request?.title ?? "Your request", { appUrl: appUrl(await requestOrigin()), id });
  await sendEmail({ to: address, ...content, key: `feedback-${id}-${Date.now()}` });
}

export async function replyFeedback(id: string, _previous: ReplyState, formData: FormData): Promise<ReplyState> {
  const profile = await requireMember();
  const values = readFields(formData, ["note"]);
  const note = z.string().trim().min(1, "Write a reply").max(5000, "Use 5,000 characters or fewer").safeParse(values.note);
  if (!note.success) return { values, errors: { note: z.flattenError(note.error).formErrors } };
  const { error } = await (await createClient()).rpc("reply_feedback", { p_feedback_id: z.uuid().parse(id), p_note: note.data });
  if (error) return { values, message: "Not sent. Reload the page and try again." };
  if (profile.role === "super_admin") await tellSender(id);
  revalidatePath("/feedback", "layout");
  return {};
}

const statusSchema = z
  .object({
    status: z.enum(["new", "planned", "in_progress", "done", "wont_do"]),
    reason: z.string().trim().max(2000, "Use 2,000 characters or fewer"),
    fixed_in: z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Enter an https link to the pull request" }).max(300)]),
  })
  .refine(({ status, reason }) => status !== "wont_do" || reason, { path: ["reason"], message: "Say why it won't be done" });

export async function setFeedbackStatus(id: string, status: string, _previous: ReplyState, formData: FormData): Promise<ReplyState> {
  await requireMember();
  const values = readFields(formData, ["reason", "fixed_in"]);
  const parsed = statusSchema.safeParse({ ...values, status });
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { reason, fixed_in } = parsed.data;
  const { error } = await (await createClient()).rpc("set_feedback_status", {
    p_feedback_id: z.uuid().parse(id), p_status: parsed.data.status, p_reason: reason || undefined, p_fixed_in: fixed_in || undefined,
  });
  if (error) return { values, message: "Not saved. Reload the page and try again." };
  await tellSender(id);
  revalidatePath("/feedback", "layout");
  return {};
}
