import type { StatusTone } from "@/components/status";

/** What became of one email to one person. */
export type DeliveryStatus = "held" | "refused" | "sending" | "sent" | "delivered" | "bounced" | "complaint" | "failed";

export const deliveryLabels: Record<DeliveryStatus, { label: string; tone: StatusTone }> = {
  held: { label: "Held: daily limit", tone: "warn" },
  refused: { label: "Not delivered", tone: "danger" },
  sending: { label: "Not confirmed yet", tone: "neutral" },
  sent: { label: "Sent", tone: "neutral" },
  delivered: { label: "Delivered", tone: "good" },
  bounced: { label: "Bounced", tone: "danger" },
  complaint: { label: "Marked as spam", tone: "danger" },
  failed: { label: "Not sent", tone: "danger" },
};

/** Why an answer from Gmail was not sent on. */
export type AnswerProblem = "loop" | "sender" | "unproven" | "automatic" | "access" | "person";
export const answerProblems: Record<AnswerProblem, string> = {
  loop: "it came from this site",
  sender: "it isn't from the manager this address belongs to",
  unproven: "the sender couldn't be verified",
  automatic: "it's an automatic reply",
  access: "the manager can no longer edit this project",
  person: "this person can't be emailed any more",
};

export const isProblem = (status: DeliveryStatus) => deliveryLabels[status].tone === "danger";

export type Conversation = {
  id: string;
  subject: string;
  last_activity_at: string;
  sent: number;
  received: number;
  problems: number;
  /** Waiting for the next day's limit. */
  held: number;
  people: string[];
};

export type RecordedEmail = {
  id: string;
  conversation_id: string;
  direction: "sent" | "received";
  from: string;
  from_address: string;
  problem: AnswerProblem | null;
  subject: string;
  happened_at: string;
  attachment_names: string[];
  recipients: { name: string; address: string; status: DeliveryStatus }[];
};

/** What app_emails returns: the emails the app sends by itself. */
export type AppEmail = {
  id: string;
  kind: "digest" | "reminder" | "submission" | "review" | "access";
  name: string | null;
  address: string;
  at: string;
  status: DeliveryStatus | "queued";
};
export const appEmailKinds: Record<AppEmail["kind"], string> = {
  digest: "Weekly digest",
  reminder: "Report reminder",
  submission: "Report submitted",
  review: "Review request",
  access: "Access request",
};

/** Looks for a subject in the reader's own Gmail, where the text of the email is. */
export const gmailSearch = (subject: string) =>
  `https://mail.google.com/mail/#search/${encodeURIComponent(`subject:"${subject.replace(/^((re|fwd?):\s*)+/i, "").replaceAll('"', " ")}"`)}`;
