import "server-only";

/** The sender and key, or null when email is not set up. */
export function emailConfig() {
  const key = process.env.RESEND_API_KEY;
  // The second is the older name, still accepted.
  const from = process.env.EMAIL_FROM || process.env.ACCESS_REQUEST_EMAIL_FROM;
  return key && from ? { key, from } : null;
}

export type SendResult =
  | { sent: true; id: string | null }
  /** `certain`: the service said no, so trying again later cannot send it twice. `limited`: stop sending for now. */
  | { sent: false; certain: boolean; limited: boolean; reason: string };

type Email = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Resend sends only one email for each key within 24 hours, so a lost answer can be asked for again. */
  key?: string;
};

export async function sendEmail({ key, ...email }: Email): Promise<SendResult> {
  const config = emailConfig();
  if (!config) return { sent: false, certain: true, limited: true, reason: "email is not set up" };
  const request = () =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.key}`,
        "Content-Type": "application/json",
        ...(key && { "Idempotency-Key": key }),
      },
      body: JSON.stringify({ from: config.from, ...email }),
      signal: AbortSignal.timeout(5000),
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
  if (response.ok) {
    const body = (await response.json().catch(() => null)) as { id?: string } | null;
    return { sent: true, id: body?.id ?? null };
  }
  return {
    sent: false,
    // 409: another request with this key is still running, or has already been answered.
    certain: response.status !== 409,
    limited: response.status === 429,
    reason: `email service answered ${response.status}`,
  };
}
