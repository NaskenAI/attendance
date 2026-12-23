import "server-only";
import { PostgrestClient } from "@supabase/postgrest-js";
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import type { Database } from "@/lib/database.types";

export type DatabaseClient = PostgrestClient<Database>;
type Caller = { role: "authenticated"; sub: string; session_id: string } | { role: "service_role" };

/** The audience and lifetime of a token. Each is made for one request to this app and never leaves the server. */
export const AUDIENCE = "attendance-data-api";
const LIFETIME_SECONDS = 300;

let signingKey: { pem: string; key: KeyObject; kid: string } | undefined;
function getSigningKey() {
  const pem = process.env.DATA_API_SIGNING_KEY;
  const kid = process.env.DATA_API_KEY_ID;
  if (!pem || !kid) throw new Error("DATA_API_SIGNING_KEY and DATA_API_KEY_ID must be set. See README.md.");
  // Vercel and .env files may keep line breaks as \n.
  if (signingKey?.pem !== pem) signingKey = { pem, kid, key: createPrivateKey(pem.replaceAll("\\n", "\n")) };
  return signingKey;
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Says who is asking. The database checks the signature and applies that person's rules. */
export function signToken(caller: Caller) {
  const { key, kid } = getSigningKey();
  const now = Math.floor(Date.now() / 1000);
  // A little in the past, for a database clock that is slightly behind.
  const body = `${encode({ alg: "ES256", typ: "JWT", kid })}.${encode({ ...caller, aud: AUDIENCE, iat: now - 30, exp: now + LIFETIME_SECONDS })}`;
  return `${body}.${sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

/** Without a caller the database refuses every request. */
export function connect(caller: Caller | null): DatabaseClient {
  const url = process.env.DATA_API_URL;
  if (!url) throw new Error("DATA_API_URL must be set. See README.md.");
  return new PostgrestClient<Database>(url, {
    headers: caller ? { Authorization: `Bearer ${signToken(caller)}` } : {},
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
  });
}
