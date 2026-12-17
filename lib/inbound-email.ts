import "server-only";
import { z } from "zod";
import { callEmailService, sendAsPerson, type OutgoingEmail } from "@/lib/email";
import type { DeliveryStatus } from "@/lib/email-record";
import { logSentEmail, receiveReply, recordDelivery, type Forward, type ReceivedDetails } from "@/lib/privileged";
import { LOG_ADDRESS, RECEIVING_DOMAIN, sentBy } from "@/lib/team-email";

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
  // Other emails, such as weekly digests, have no tag and are not followed.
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
    const forward = await receiveReply(token, details);
    if (forward) return forward.waiting ? forwardReply(forward, details) : undefined;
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
  authentication: z.object({ dmarc: z.string().nullish() }).nullish(),
});

async function fetchJson(path: string) {
  const response = await callEmailService(path, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`email service answered ${response.status}`);
  return response.json();
}

// Replies ------------------------------------------------------------------------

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

/** Sends the whole reply on to the admin. What it says passes through and is not kept. */
async function forwardReply(forward: Forward, details: ReceivedDetails) {
  const email = fullEmail.parse(await fetchJson(`/emails/receiving/${encodeURIComponent(details.id)}?html_format=cid`));
  const attachments = details.attachmentNames.length > 0 ? await getAttachments(details.id) : [];
  const note = [
    `Reply from ${details.from}, about ${forward.project_name}. Your answer goes straight to them.`,
    attachments === "too large" && `The attachments were too large to forward: ${details.attachmentNames.join(", ")}. Ask for a link instead.`,
  ].filter((line) => line !== false).join(" ");
  const result = await sendAsPerson(
    {
      from: sentBy(forward.person ?? details.from),
      to: forward.address,
      reply_to: details.from,
      subject: details.subject,
      text: `${note}\n\n${email.text ?? ""}`,
      ...(email.html && { html: `<p style="color:#5b6470;font-size:13px">${escapeHtml(note)}</p>${email.html}` }),
      ...(Array.isArray(attachments) && attachments.length > 0 && { attachments }),
      tags: [{ name: "recipient", value: forward.recipient_id }],
    },
    `forward-${forward.recipient_id}`,
  );
  if (result.sent) return recordDelivery(forward.recipient_id, { status: "sent", resendId: result.id ?? undefined });
  // The email service repeats the event for about a day, which is also long enough for a new daily limit.
  if (result.limited || !result.certain) throw new Error(result.reason);
  await recordDelivery(forward.recipient_id, { status: "failed" });
}

// Copies of emails written in Gmail ------------------------------------------------

/** The ids of the emails this one answers. */
function answersIn(headers: Record<string, unknown> | null | undefined) {
  const text = Object.entries(headers ?? {})
    .filter(([name]) => ["in-reply-to", "references"].includes(name.toLowerCase()))
    .map(([, value]) => String(value))
    .join(" ");
  return [...new Set(text.match(/<[^<>\s]+>/g) ?? [])].slice(-50);
}

/**
 * Anyone can write any From address, so this needs proof. DMARC passes only when
 * SPF or DKIM passes for the From address's own domain. SPF or DKIM alone can
 * pass for a forger's domain.
 */
async function logCopy(details: ReceivedDetails) {
  const email = fullEmail.parse(await fetchJson(`/emails/receiving/${encodeURIComponent(details.id)}?html_format=cid`));
  const senders = addressesIn([[email.from]]);
  const genuine = email.authentication?.dmarc === "pass" && senders.length === 1 && senders[0] === details.from;
  if (!genuine || !details.from.endsWith(`@${COMPANY_DOMAIN}`)) return dropped("the log address takes only proven company email");
  const logged = await logSentEmail(details, addressesIn([email.to, email.cc]), answersIn(email.headers));
  if (logged === 0) dropped("already logged, not from an admin, or to nobody in their projects");
}
