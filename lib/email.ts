import "server-only";

/** The sender and key, or null when email is not set up. */
export function emailConfig() {
  const key = process.env.RESEND_API_KEY;
  // The second is the older name, still accepted.
  const from = process.env.EMAIL_FROM || process.env.ACCESS_REQUEST_EMAIL_FROM;
  return key && from ? { key, from } : null;
}

/** Browser tests put a stand-in on this computer. Any other address is ignored. */
function address() {
  const test = process.env.RESEND_TEST_URL;
  return test && new URL(test).hostname === "localhost" ? test : "https://api.resend.com";
}

/** Asks the email service for something. The key has to be set. */
export const callEmailService = (path: string, init: RequestInit = {}) =>
  fetch(`${address()}${path}`, {
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
    ...init,
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "User-Agent": "attendance", ...init.headers },
  });

type Failure = {
  sent: false;
  /** The service said no, so trying again later cannot send it twice. */
  certain: boolean;
  /** Stop sending for now. */
  limited: boolean;
  reason: string;
};
export type SendResult = { sent: true; id: string | null } | Failure;

/** Sends once. A key makes it safe to ask again when no answer came: Resend keeps it for 24 hours. */
async function post(path: string, body: unknown, key?: string, timeout = 5000): Promise<{ sent: true; body: unknown } | Failure> {
  const request = () =>
    callEmailService(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key && { "Idempotency-Key": key }) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  let response;
  try {
    response = await request().catch((error) => {
      if (key) return request();
      throw error;
    });
  } catch {
    return { sent: false, certain: false, limited: false, reason: "no answer from the email service" };
  }
  if (response.ok) return { sent: true, body: await response.json().catch(() => null) };
  return {
    sent: false,
    // 409: another request with this key is still running, or has already been answered.
    certain: response.status !== 409,
    limited: response.status === 429,
    reason: `email service answered ${response.status}`,
  };
}

type Email = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Resend sends only one email for each key within 24 hours, so a lost answer can be asked for again. */
  key?: string;
  /** Comes back with every delivery event. */
  tags?: { name: string; value: string }[];
};

/** Sends one of the app's own emails, from the app's own address. */
export async function sendEmail({ key, ...email }: Email): Promise<SendResult> {
  const config = emailConfig();
  if (!config) return { sent: false, certain: true, limited: true, reason: "email is not set up" };
  const result = await post("/emails", { from: config.from, ...email }, key);
  return result.sent ? { sent: true, id: (result.body as { id?: string } | null)?.id ?? null } : result;
}

/** An email on someone's behalf, in the form Resend takes. */
export type OutgoingEmail = {
  from: string;
  to: string;
  reply_to: string;
  subject: string;
  text?: string;
  html?: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: string; content_type?: string; content_id?: string }[];
  /** Come back with every delivery event. */
  tags: { name: string; value: string }[];
};

export async function sendAsPerson(email: OutgoingEmail, key: string): Promise<SendResult> {
  const result = await post("/emails", email, key, 30_000);
  return result.sent ? { sent: true, id: (result.body as { id?: string } | null)?.id ?? null } : result;
}

/** Sends up to 100 emails in one request: all of them, or none. The ids are in the same order. */
export async function sendTogether(emails: OutgoingEmail[], key: string) {
  const result = await post("/emails/batch", emails, key, 15_000);
  if (!result.sent) return result;
  const { data = [] } = (result.body ?? {}) as { data?: { id: string }[] };
  return { sent: true as const, ids: data.map(({ id }) => id) };
}
