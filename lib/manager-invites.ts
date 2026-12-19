import "server-only";
import { emailConfig, sendEmail } from "@/lib/email";
import { employeeSignInEmail, managerInviteEmail } from "@/lib/email-content";
import { appUrl } from "@/lib/report-emails";
import { requestOrigin } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";

/** Invites and sign-in emails go out only when email is set up. Otherwise the page offers instructions to copy. */
export const isInviteEmailReady = () => Boolean(emailConfig());

/** The app's address for links and instructions. */
export const linkAddress = async () => appUrl(await requestOrigin());

export type PendingInvite = {
  id: string;
  email: string;
  full_name: string;
  invited_at: string;
  expires_at: string;
  invited_by: string | null;
  access: { project_id: string; project: string; level: "view" | "manage" }[];
};

/** Invites not used or revoked yet, newest first. Only the Owner can read them. */
export async function getPendingInvites(): Promise<PendingInvite[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("manager_invites")
    .select(
      "id, email, full_name, invited_at, expires_at, inviter:profiles!manager_invites_invited_by_fkey(full_name, email), access:manager_invite_access(project_id, level, project:projects!inner(name))",
    )
    .is("used_at", null)
    .is("revoked_at", null)
    .order("invited_at", { ascending: false });
  if (error) throw new Error("Could not load invites", { cause: error });
  return data.map(({ inviter, access, ...invite }) => ({
    ...invite,
    invited_by: inviter ? (inviter.full_name ?? inviter.email) : null,
    access: access.map(({ project_id, level, project }) => ({ project_id, level, project: project.name })).toSorted((a, b) => a.project.localeCompare(b.project)),
  }));
}

/** Sends the invite email the database has already counted. Says whether it went. No address is logged. */
export async function sendManagerInvite(inviteId: string, email: string) {
  const result = await sendEmail({ to: email, ...managerInviteEmail(email, { appUrl: await linkAddress() }), key: `manager-invite-${inviteId}-${Date.now()}` });
  if (!result.sent) console.error("Manager invite not sent:", result.reason);
  return result.sent;
}

/** Sends the sign-in email for a new employee, already counted by the database. */
export async function sendEmployeeSignIn(employeeId: string, { email, project }: { email: string; project: string }) {
  const result = await sendEmail({
    to: email,
    ...employeeSignInEmail(project, email, { appUrl: await linkAddress() }),
    key: `employee-sign-in-${employeeId}-${new Date().toISOString().slice(0, 10)}`,
  });
  if (!result.sent) console.error("Sign-in email not sent:", result.reason);
  return result.sent;
}
