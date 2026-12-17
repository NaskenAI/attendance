import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { emailConfig, sendEmail } from "@/lib/email";

/**
 * Emails the super admin once about each new access request. It is off unless
 * email is set up. A failed email never blocks sign-in: the
 * request is always listed on the Admins page.
 */
export async function notifyOfAccessRequest(supabase: SupabaseClient<Database>, userId: string, appUrl: string) {
  if (!emailConfig()) return;

  try {
    const { data, error } = await supabase.rpc("claim_request_notification");
    if (error) throw new Error(`claim failed: ${error.code}`);
    const request = data[0];
    if (!request) return; // Not a pending user, or already sent.

    const name = request.requester_name?.replace(/\s+/g, " ") ?? "Someone";
    const result = await sendEmail({
      to: request.recipient,
      subject: "New access request for Attendance",
      // Plain text only: the name is whatever the person chose.
      text: [
        `${name} (${request.requester_email}) has asked for access to Attendance.`,
        `Approve or reject the request: ${appUrl}/managers`,
      ].join("\n\n"),
      tags: [{ name: "recipient", value: userId }],
    });
    if (!result.sent) throw new Error(result.reason);
  } catch (error) {
    // No names or addresses in the logs.
    console.error("Access request email not sent:", error instanceof Error ? error.message : "unknown error");
  }
}
