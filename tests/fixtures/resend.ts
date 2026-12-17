/*
 * What Resend sends to the webhook, and what it returns for a received email, in
 * the shape its documentation gives. Every address, id and name is made up.
 */
let count = 0;
const id = () => `00000000-0000-4000-8000-${String(Date.now()).slice(-6)}${String(++count).padStart(6, "0")}`;
const now = () => new Date().toISOString();

type Received = { from: string; to: string; messageId: string; subject?: string; attachments?: { id?: string; filename: string }[] };
export const receivedEvent = ({ from, to, messageId, subject = "Re: Plan for Friday", attachments = [] }: Received) => ({
  type: "email.received",
  created_at: now(),
  data: {
    email_id: id(),
    created_at: now(),
    from,
    to: [to],
    bcc: [],
    cc: [],
    received_for: [to],
    message_id: messageId,
    subject,
    attachments: attachments.map((file) => ({ content_type: "application/pdf", content_disposition: "attachment", content_id: null, ...file })),
  },
});

type Delivered = { recipient: string; to: string; messageId: string };
export const deliveredEvent = ({ recipient, to, messageId }: Delivered) => ({
  type: "email.delivered",
  created_at: now(),
  data: {
    email_id: id(),
    created_at: now(),
    from: "Attendance <team@updates.nasken.ai>",
    to: [to],
    subject: "Plan for Friday",
    message_id: messageId,
    tags: { recipient },
  },
});

type Answer = { from: string; to: string; messageId: string; inReplyTo?: string; text: string };
/** An answer from Gmail. The company's DMARC policy is "none", which Resend reports as "gray". */
export const gmailAnswer = ({ from, to, messageId, inReplyTo = "", text }: Answer) => ({
  object: "email",
  id: id(),
  from,
  to: [to],
  cc: [],
  bcc: [],
  reply_to: [],
  subject: "Re: Plan for Friday",
  message_id: messageId,
  text,
  html: null,
  headers: {
    "mime-version": "1.0",
    "message-id": messageId,
    ...(inReplyTo && { "in-reply-to": inReplyTo, references: inReplyTo }),
    "return-path": `<${from.match(/<(.+)>/)?.[1] ?? from}>`,
    "content-type": "text/plain; charset=UTF-8",
  } as Record<string, string>,
  authentication: { spf: "pass", dkim: "pass", dmarc: "gray" },
  attachments: [],
});

/** What Gmail's vacation responder adds. */
export const outOfOffice = {
  subject: "Out of office Re: Plan for Friday",
  headers: { "auto-submitted": "auto-replied", precedence: "bulk", "x-autoreply": "yes" },
};
