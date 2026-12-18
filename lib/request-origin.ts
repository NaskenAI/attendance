import "server-only";
import { headers } from "next/headers";

/** The address this request came to, such as https://attendance.example.org. Never hard-coded. */
export async function requestOrigin() {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const protocol = list.get("x-forwarded-proto") ?? (local ? "http" : "https");
  return `${protocol === "http" ? "http" : "https"}://${host}`;
}
