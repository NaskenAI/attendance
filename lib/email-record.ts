import type { StatusTone } from "@/components/status";

/** What became of one email to one person. */
export type DeliveryStatus = "sending" | "sent" | "delivered" | "bounced" | "complaint" | "failed";

export const deliveryLabels: Record<DeliveryStatus, { label: string; tone: StatusTone }> = {
  sending: { label: "Not confirmed yet", tone: "neutral" },
  sent: { label: "Sent", tone: "neutral" },
  delivered: { label: "Delivered", tone: "good" },
  bounced: { label: "Bounced", tone: "danger" },
  complaint: { label: "Marked as spam", tone: "danger" },
  failed: { label: "Not sent", tone: "danger" },
};

export const isProblem = (status: DeliveryStatus) => deliveryLabels[status].tone === "danger";

export type Conversation = {
  id: string;
  subject: string;
  last_activity_at: string;
  sent: number;
  received: number;
  problems: number;
  people: string[];
};

export type RecordedEmail = {
  id: string;
  conversation_id: string;
  direction: "sent" | "received";
  from: string;
  from_address: string;
  subject: string;
  happened_at: string;
  attachment_names: string[];
  recipients: { name: string; address: string; status: DeliveryStatus }[];
};

/** Looks for a subject in the reader's own Gmail, where the text of the email is. */
export const gmailSearch = (subject: string) =>
  `https://mail.google.com/mail/#search/${encodeURIComponent(`subject:"${subject.replace(/^((re|fwd?):\s*)+/i, "").replaceAll('"', " ")}"`)}`;
