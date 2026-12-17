import "server-only";
import { sendTogether } from "@/lib/email";
import { beginTeamEmail, hasSecretKey, recordDelivery } from "@/lib/privileged";

/** Emails people send through the site come from here. The domain is set up for sending only. */
export const SENDING_DOMAIN = "updates.nasken.ai";
const TEAM_SENDER = `team@${SENDING_DOMAIN}`;
/** Receives replies. Never nasken.ai itself: its mail has to keep going to Google. */
export const RECEIVING_DOMAIN = "team.nasken.ai";
export const LOG_ADDRESS = `log@${RECEIVING_DOMAIN}`;

export const replyAddress = (token: string) => `reply+${token}@${RECEIVING_DOMAIN}`;

/** Without the webhook secret, replies would be lost, so nothing can be sent either. */
export const isTeamEmailReady = () =>
  Boolean(process.env.RESEND_API_KEY && process.env.RESEND_WEBHOOK_SECRET && hasSecretKey());

/** The sender's name as it shows in a mailbox. Characters that could add another address are left out. */
export function sentBy(name: string, { via = true } = {}) {
  const safe = name.replace(/[^\p{L}\p{M}\p{N} .'()@_-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return `"${safe || "Someone"}${via ? " via Attendance" : ""}" <${TEAM_SENDER}>`;
}

type Message = { senderId: string; projectId: string; subject: string; text: string; employeeIds: string[] };

/** Emails each person on their own, so that nobody sees the others' addresses and each reply has its own address. */
export async function sendTeamEmail({ senderId, projectId, subject, text, employeeIds }: Message) {
  const email = await beginTeamEmail(senderId, projectId, subject, employeeIds);
  if (email === "refused" || "left" in email) return email;
  const { recipients, sender, project_name } = email;
  const result = await sendTogether(
    recipients.map(({ id, address, token }) => ({
      from: sentBy(sender),
      to: address,
      reply_to: replyAddress(token),
      subject,
      text: `${text}\n\n-- \n${sender} sent this to the ${project_name} team through Attendance. A reply goes to ${sender}.`,
      tags: [{ name: "recipient", value: id }],
    })),
    `team-${email.email_id}`,
  );
  // Without a clear answer they stay "not confirmed", until a delivery event says more.
  if (result.sent || result.certain) {
    await Promise.all(
      recipients.map(({ id }, index) =>
        recordDelivery(id, result.sent ? { status: "sent", resendId: result.ids[index] } : { status: "failed" }),
      ),
    );
  }
  return { conversationId: email.conversation_id, people: recipients.length, result };
}
