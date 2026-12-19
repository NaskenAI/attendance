"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { canManage } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { githubReminderEmail } from "@/lib/email-content";
import { getProject } from "@/lib/projects";
import { appUrl, isReportEmailReady } from "@/lib/report-emails";
import { createClient } from "@/lib/supabase/server";

type Claimed = { id: string; name: string; email: string }[];

/**
 * Emails everyone on the not-connected list who hasn't had a reminder today. The database chooses who, writes each
 * to the audit log, and keeps to one a day; this only sends.
 */
export async function sendGitHubReminders(projectId: string): Promise<{ sent?: number; failed?: number; message?: string }> {
  await requireProjectViewer();
  const project = await getProject(z.uuid().parse(projectId));
  if (!(await canManage(project.id)) || !isReportEmailReady()) return { message: "Not sent. Reload the page and try again." };
  const { data, error } = await (await createClient()).rpc("claim_github_reminders", { p_project_id: project.id });
  if (error) return { message: "Not sent. Reload the page and try again." };
  const people = data as unknown as Claimed;
  if (people.length === 0) return { message: "Everyone on the list already had a reminder today, or today's emails are used up." };
  const url = appUrl((await headers()).get("origin") ?? "");
  const content = githubReminderEmail(project.name, { appUrl: url });
  const day = new Date().toISOString().slice(0, 10);
  let sent = 0;
  for (const person of people) {
    const result = await sendEmail({ to: person.email, ...content, key: `github-reminder-${person.id}-${day}` });
    if (result.sent) sent += 1;
    // No addresses or names in the logs.
    else console.error("GitHub reminder not sent:", result.reason);
    if (!result.sent && result.limited) break;
  }
  revalidatePath(`/projects/${project.id}/reports`);
  return { sent, failed: people.length - sent };
}
