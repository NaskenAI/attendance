import { handleEmailEvent } from "@/lib/inbound-email";
import { isTeamEmailReady } from "@/lib/team-email";
import { isSigned } from "@/lib/webhook-signature";

export const maxDuration = 120;

/** Resend calls this for each email received, and for what became of each email sent. */
export async function POST(request: Request) {
  const body = await request.text();
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret || !isSigned(body, request.headers, secret)) return Response.json({ error: "Not allowed" }, { status: 401 });
  if (!isTeamEmailReady()) return Response.json({ error: "Email isn't set up" }, { status: 503 });
  try {
    await handleEmailEvent(JSON.parse(body));
    return Response.json({ status: "ok" });
  } catch (error) {
    // No names, addresses or text in the logs.
    console.error("Email event failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Try again later" }, { status: 500 });
  }
}
