import { createHmac } from "node:crypto";

/** Made up, for tests. */
export const WEBHOOK_SECRET = `whsec_${Buffer.from("only-for-tests-0123456789").toString("base64")}`;

/** The headers Resend sends with an event. */
export function signed(body: string, { secret = WEBHOOK_SECRET, at = Date.now() } = {}) {
  const id = "msg_test";
  const timestamp = String(Math.floor(at / 1000));
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` };
}
