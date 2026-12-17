import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_SECONDS = 5 * 60;

/**
 * Checks that Resend sent this request. It signs webhooks the way Svix does:
 * HMAC-SHA256 over the id, the time and the exact body. A header can hold
 * several signatures while a secret is being replaced.
 */
export function isSigned(body: string, headers: Headers, secret: string, now = Date.now()) {
  const [id, timestamp, signatures] = ["svix-id", "svix-timestamp", "svix-signature"].map((name) => headers.get(name));
  if (!id || !timestamp || !signatures) return false;
  // An old request could be someone sending a copy again.
  if (!(Math.abs(now / 1000 - Number(timestamp)) <= TOLERANCE_SECONDS)) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(" ").some((item) => {
    const [version, signature = ""] = item.split(",");
    const given = Buffer.from(signature, "base64");
    return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
  });
}
