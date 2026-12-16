import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * Emails the super admin once about each new access request. It is off unless
 * both environment variables are set. A failed email never blocks sign-in: the
 * request is always listed on the Admins page.
 */
export async function notifyOfAccessRequest(supabase: SupabaseClient<Database>, appUrl: string) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.ACCESS_REQUEST_EMAIL_FROM;
  if (!key || !from) return;

  try {
    const { data, error } = await supabase.rpc("claim_request_notification");
    if (error) throw new Error(`claim failed: ${error.code}`);
    const request = data[0];
    if (!request) return; // Not a pending user, or already sent.

    const name = request.requester_name?.replace(/\s+/g, " ") ?? "Someone";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: request.recipient,
        subject: "New access request for Attendance",
        // Plain text only: the name is whatever the person chose.
        text: [
          `${name} (${request.requester_email}) has asked for access to Attendance.`,
          `Approve or reject the request: ${appUrl}/admins`,
        ].join("\n\n"),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`email service answered ${response.status}`);
  } catch (error) {
    // No names or addresses in the logs.
    console.error("Access request email not sent:", error instanceof Error ? error.message : "unknown error");
  }
}
