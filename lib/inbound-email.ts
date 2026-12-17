import "server-only";
import { z } from "zod";
import { callEmailService, sendAsPerson, type OutgoingEmail } from "@/lib/email";
import type { AnswerProblem, DeliveryStatus } from "@/lib/email-record";
import {
  holdEmail,
  logSentEmail,
  receiveAnswer,
  receiveReply,
  recordDelivery,
  releaseHeldEmail,
  replyAddressOwner,
  type Forward,
  type ReceivedDetails,
} from "@/lib/privileged";
import { LOG_ADDRESS, RECEIVING_DOMAIN, replyAddress, SENDING_DOMAIN, sentBy } from "@/lib/team-email";

const COMPANY_DOMAIN = "nasken.ai";
/** The email service takes 40 MB after encoding, which adds a third. */
const MAX_ATTACHMENT_BYTES = 28 * 1024 * 1024;

const addresses = z.array(z.string()).nullish();
const receivedEvent = z.object({
  type: z.literal("email.received"),
  data: z.object({
    email_id: z.string(),
    from: z.string(),
    to: addresses,
    cc: addresses,
    bcc: addresses,
    received_for: addresses,
    message_id: z.string().nullish(),
    subject: z.string().nullish(),
    attachments: z.array(z.object({ filename: z.string().nullish() })).nullish(),
  }),
});
const statuses: Record<string, DeliveryStatus> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complaint",
  "email.failed": "failed",
  "email.suppressed": "failed",
};
const deliveryEvent = z.object({
  type: z.string(),
  data: z.object({
    email_id: z.string(),
    message_id: z.string().nullish(),
    tags: z.object({ recipient: z.uuid() }),
  }),
});

/** No addresses, names or subjects: only that it happened. */
const dropped = (why: string) => console.warn(`Dropped an email: ${why}`);

/** Every address in some text, without names, in lower case. */
export const addressesIn = (texts: (string[] | null | undefined)[]) => [
  ...new Set(texts.flatMap((list) => list ?? []).flatMap((text) => text.toLowerCase().match(/[^\s<>,;:"]+@[^\s<>,;:"]+/g) ?? [])),
];

/** Handles one event from the email service. An error makes it send the event again later. */
export async function handleEmailEvent(event: unknown) {
  const received = receivedEvent.safeParse(event);
  if (received.success) return receive(received.data.data);

  const delivery = deliveryEvent.safeParse(event);
  // An email without the tag is not followed.
  if (!delivery.success || !Object.hasOwn(statuses, delivery.data.type)) return;
  const { email_id, message_id, tags } = delivery.data.data;
  await recordDelivery(tags.recipient, {
    status: statuses[delivery.data.type],
    resendId: email_id,
    messageId: message_id ?? undefined,
  });
}

async function receive(data: z.infer<typeof receivedEvent>["data"]) {
  // A blind copy is in no header that its writer made, only in those of the server that took it.
  const reached = addressesIn([data.to, data.cc, data.bcc, data.received_for]);
  const tokens = reached.flatMap((address) => {
    const [name, domain] = address.split("@");
    return domain === RECEIVING_DOMAIN && /^reply\+[0-9a-f]{32}$/.test(name) ? [name.slice("reply+".length)] : [];
  });
  const details: ReceivedDetails = {
    id: data.email_id,
    from: addressesIn([[data.from]])[0] ?? "unknown",
    subject: data.subject?.trim() || "(no subject)",
    attachmentNames: (data.attachments ?? []).map(({ filename }) => (filename || "Unnamed file").slice(0, 255)).slice(0, 100),
    messageId: data.message_id ?? undefined,
  };
  for (const token of tokens) {
    const owner = await replyAddressOwner(token);
    const forward = owner === "admin" ? await readAnswer(token, details) : owner && (await receiveReply(token, details));
    if (!forward) continue;
    if (forward.waiting) await sendOn(forward);
    return;
  }
  if (reached.includes(LOG_ADDRESS)) return logCopy(details);
  dropped("no valid reply address");
}

const fullEmail = z.object({
  from: z.string(),
  to: addresses,
  cc: addresses,
  text: z.string().nullish(),
  html: z.string().nullish(),
  headers: z.record(z.string(), z.unknown()).nullish(),
  authentication: z.object({ dkim: z.string().nullish(), dmarc: z.string().nullish() }).nullish(),
});
type FullEmail = z.infer<typeof fullEmail>;

class EmailServiceError extends Error {
  constructor(readonly status: number) {
    super(`email service answered ${status}`);
  }
}

async function fetchJson(path: string) {
  const response = await callEmailService(path, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new EmailServiceError(response.status);
  return response.json();
}

const fetchEmail = async (id: string) => fullEmail.parse(await fetchJson(`/emails/receiving/${encodeURIComponent(id)}?html_format=cid`));

/** A header's values as text. Names can come in any case. */
const header = ({ headers }: FullEmail, ...names: string[]) =>
  Object.entries(headers ?? {})
    .filter(([name]) => names.includes(name.toLowerCase()))
    .map(([, value]) => String(value))
    .join(" ");

/**
 * Anyone can write any From address, so this needs proof that SPF or DKIM passed
 * for that address's own domain. That is what DMARC "pass" says. A domain whose
 * DMARC policy is "none" never gets a "pass": the service calls it "gray". Then
 * only DKIM proves it, because its "pass" is kept for a signature by the From
 * domain. SPF alone can pass for a forger's domain.
 */
function isGenuine(email: FullEmail, from: string) {
  const senders = addressesIn([[email.from]]);
  const { dkim, dmarc } = email.authentication ?? {};
  return senders.length === 1 && senders[0] === from && (dmarc === "pass" || (dmarc === "gray" && dkim === "pass"));
}

/** Out-of-office notes, and anything else that no person wrote. */
function isAutomatic(email: FullEmail, subject: string) {
  const submitted = header(email, "auto-submitted").trim().toLowerCase();
  return (
    (submitted !== "" && !/^no\b/.test(submitted)) ||
    /\b(bulk|auto_reply|junk)\b/i.test(header(email, "precedence")) ||
    header(email, "x-autoreply", "x-autorespond") !== "" ||
    header(email, "return-path").trim() === "<>" ||
    /^(out of (the )?office|auto(matic)?[ -]?(reply|response))\b/i.test(subject)
  );
}

/** The ids of the emails this one answers. */
const answersIn = (email: FullEmail) => [...new Set(header(email, "in-reply-to", "references").match(/<[^<>\s]+>/g) ?? [])].slice(-50);

// Conversations --------------------------------------------------------------------

/** Records an admin's answer, with what is wrong with it if anything is. */
async function readAnswer(token: string, details: ReceivedDetails) {
  const email = await fetchEmail(details.id);
  const domain = details.from.split("@")[1];
  let problem: AnswerProblem | null = null;
  if (domain === SENDING_DOMAIN || domain === RECEIVING_DOMAIN) problem = "loop";
  // Without headers nobody can tell whether a person wrote it.
  else if (!email.headers || !isGenuine(email, details.from)) problem = "unproven";
  else if (isAutomatic(email, details.subject)) problem = "automatic";
  return receiveAnswer(token, details, { answers: answersIn(email), problem });
}

const attachmentList = z.object({
  data: z.array(
    z.object({
      filename: z.string().nullish(),
      size: z.number().nullish(),
      content_type: z.string().nullish(),
      content_id: z.string().nullish(),
      download_url: z.url(),
    }),
  ),
});

async function getAttachments(id: string): Promise<OutgoingEmail["attachments"] | "too large"> {
  const { data } = attachmentList.parse(await fetchJson(`/emails/receiving/${encodeURIComponent(id)}/attachments?limit=100`));
  if (data.reduce((total, { size }) => total + (size ?? 0), 0) > MAX_ATTACHMENT_BYTES) return "too large";
  return Promise.all(
    data.map(async (file) => {
      const response = await fetch(file.download_url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`an attachment answered ${response.status}`);
      return {
        filename: file.filename || "Unnamed file",
        content: Buffer.from(await response.arrayBuffer()).toString("base64"),
        ...(file.content_type && { content_type: file.content_type }),
        ...(file.content_id && { content_id: file.content_id.replace(/^<|>$/g, "") }),
      };
    }),
  );
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]!);

/** The whole email as it goes to the other side. What it says passes through and is not kept. */
async function passOn(forward: Forward) {
  const email = await fetchEmail(forward.received_id);
  const attachments = forward.attachment_names.length > 0 ? await getAttachments(forward.received_id) : [];
  const note = [
    forward.to_admin &&
      `Reply from ${forward.person}${forward.from === "unknown" ? "" : ` (${forward.from})`}, about ${forward.project_name}. Reply to this email to answer. Attendance records it and sends it on.`,
    attachments === "too large" &&
      `The attachments were too large to send on: ${forward.attachment_names.join(", ")}. Ask for a link instead.`,
  ].filter((line) => line !== false).join(" ");
  const message: OutgoingEmail = {
    // An admin's answer reads as theirs. A forward says that it came through here.
    from: forward.to_admin ? sentBy(forward.person) : sentBy(forward.admin, { via: false }),
    to: forward.address,
    reply_to: replyAddress(forward.reply_token),
    subject: forward.subject,
    text: [note, email.text || (email.html ? "" : "(This email has no text.)")].filter(Boolean).join("\n\n"),
    ...(email.html && { html: `${note && `<p style="color:#5b6470;font-size:13px">${escapeHtml(note)}</p>`}${email.html}` }),
    ...(Array.isArray(attachments) && attachments.length > 0 && { attachments }),
    ...(forward.thread.length > 0 && { headers: { "In-Reply-To": forward.thread.at(-1)!, References: forward.thread.join(" ") } }),
    tags: [{ name: "recipient", value: forward.recipient_id }],
  };
  // An HTML email without a text version: left out, the email service makes one.
  if (message.text === "") delete message.text;
  return sendAsPerson(message, `forward-${forward.recipient_id}`);
}

async function sendOn(forward: Forward) {
  const result = await passOn(forward);
  if (result.sent) return recordDelivery(forward.recipient_id, { status: "sent", resendId: result.id ?? undefined });
  // The email service repeats the event for about a day, which is also long enough for a new daily limit.
  if (result.limited || !result.certain) throw new Error(result.reason);
  await recordDelivery(forward.recipient_id, { status: "failed" });
}

/** Sends what was held at the daily limit, oldest first. Their text is still with the email service. */
export async function sendHeldEmails(budget = 60_000) {
  const stopAt = Date.now() + budget;
  let sent = 0;
  while (Date.now() < stopAt) {
    const forward = await releaseHeldEmail();
    if (!forward) break;
    let result;
    try {
      result = await passOn(forward);
    } catch (error) {
      // The service keeps an email for a limited time. Anything else can work tomorrow.
      if (error instanceof EmailServiceError && error.status === 404) {
        await recordDelivery(forward.recipient_id, { status: "failed" });
        continue;
      }
      await holdEmail(forward.recipient_id);
      throw error;
    }
    if (result.sent) {
      await recordDelivery(forward.recipient_id, { status: "sent", resendId: result.id ?? undefined });
      sent += 1;
    } else if (result.limited) {
      await holdEmail(forward.recipient_id);
      break;
    } else if (result.certain) {
      await recordDelivery(forward.recipient_id, { status: "failed" });
    }
  }
  return sent;
}

// Copies of emails written in Gmail ------------------------------------------------

/** Records an email an admin started in Gmail and copied to the log address. */
async function logCopy(details: ReceivedDetails) {
  const email = await fetchEmail(details.id);
  if (!isGenuine(email, details.from) || !details.from.endsWith(`@${COMPANY_DOMAIN}`)) {
    return dropped("the log address takes only proven company email");
  }
  const logged = await logSentEmail(details, addressesIn([email.to, email.cc]), answersIn(email));
  if (logged === 0) dropped("already logged, not from a manager, or to nobody in their projects");
}
