"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireManager } from "@/lib/access";
import { readFields, type FormState } from "@/lib/forms";
import { isTeamEmailReady, sendTeamEmail } from "@/lib/team-email";

const schema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "Enter a subject")
    .max(200, "Use 200 characters or fewer")
    // A line break could add a header to the email.
    .transform((text) => text.replace(/\s+/g, " ")),
  message: z.string().trim().min(1, "Enter a message").max(10_000, "Use 10,000 characters or fewer"),
});
const people = z.array(z.uuid()).min(1, "Choose at least one person").max(90, "Choose 90 people or fewer");

export type EmailFormState = FormState<"subject" | "message" | "people">;

export async function emailTeam(projectId: string, _previous: EmailFormState, formData: FormData): Promise<EmailFormState> {
  const project = z.uuid().parse(projectId);
  const profile = await requireManager(project);
  const values = readFields(formData, ["subject", "message"]);
  const parsed = schema.safeParse(values);
  const chosen = people.safeParse([...new Set(formData.getAll("people"))]);
  if (!parsed.success || !chosen.success) {
    return {
      values,
      errors: {
        ...(parsed.error && z.flattenError(parsed.error).fieldErrors),
        ...(chosen.error && { people: [chosen.error.issues[0].message] }),
      },
    };
  }
  if (!isTeamEmailReady()) return { values, message: "Email isn't set up." };

  const outcome = await sendTeamEmail({
    senderId: profile.id,
    projectId: project,
    subject: parsed.data.subject,
    text: parsed.data.message,
    employeeIds: chosen.data,
  });
  if (outcome === "refused") return { values, message: "Someone you chose can no longer be emailed. Reload the page and choose again." };
  if ("left" in outcome) {
    return {
      values,
      message: `Not sent. This goes to ${chosen.data.length} people and only ${outcome.left} more emails can be sent today. The limit starts again at midnight UTC.`,
    };
  }
  revalidatePath(`/projects/${project}/email`);
  if (!outcome.result.sent) {
    return {
      values,
      message: outcome.result.limited
        ? "Not sent. The email service's limit for today is reached. It starts again at midnight UTC."
        : outcome.result.certain
          ? "Not sent. The email service refused it. Try again later."
          : "The email service didn't answer, so it may or may not have been sent. Look at the Email tab in a few minutes before trying again.",
    };
  }
  redirect(`/projects/${project}/email/${outcome.conversationId}?sent=1`);
}
