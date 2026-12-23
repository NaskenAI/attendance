import { createPrivateKey, sign } from "node:crypto";
import { PostgrestClient } from "@supabase/postgrest-js";
import pg from "pg";
import type { Database } from "@/lib/database.types";
import { localSettings } from "../../scripts/local-settings.mts";

/** Everything here talks to the database on this computer only: its address is fixed in scripts/local-settings.mts. */
export const stack = localSettings();

export const SUPER_ADMIN_EMAIL = "sandeshgv@nasken.ai";
export type Role = Database["public"]["Enums"]["user_role"];

/** Direct database access as the owner, for arranging data and checking results. */
export const db = new pg.Pool({ connectionString: stack.owner_url, max: 4, allowExitOnIdle: true });

export async function sql<T extends pg.QueryResultRow>(text: string, values: unknown[] = []) {
  return (await db.query<T>(text, values)).rows;
}

type GoogleUserOptions = { emailVerified?: boolean; provider?: string; password?: string; name?: string };

/** Writes the rows the sign-in library writes for a Google sign-in, in the same order. */
export async function createAuthUser(email: string, options: GoogleUserOptions = {}) {
  const { emailVerified = true, provider = "google", password = null, name = "Test Person" } = options;
  const client = await db.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ id: string }>(
      `insert into login."user" (name, email, "emailVerified") values ($1, lower($2), $3) returning id`,
      [name, email, emailVerified],
    );
    const id = rows[0].id;
    await client.query(`insert into login.account ("accountId", "providerId", "userId", password) values ($1::text, $2, $1::uuid, $3)`, [id, provider, password]);
    await client.query("commit");
    return id;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/** The super admin cannot be deleted, so test runs on the same database share it. */
export async function ensureSuperAdmin() {
  const [existing] = await sql<{ id: string }>(`select id from login."user" where email = $1`, [
    SUPER_ADMIN_EMAIL,
  ]);
  return existing?.id ?? createAuthUser(SUPER_ADMIN_EMAIL);
}

let counter = 0;
export function uniqueEmail(prefix: string) {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}@example.com`;
}

export async function createUserWithRole(role: Exclude<Role, "super_admin">) {
  const id = await createAuthUser(uniqueEmail(role));
  if (role === "employee") {
    await sql(
      `with project as (insert into public.projects (name, timezone) values ('Own project', 'Asia/Kolkata') returning id)
       insert into public.employees (project_id, full_name, email)
       select project.id, 'Test Employee', p.email from project, public.profiles p where p.id = $1`,
      [id],
    );
  } else if (role !== "pending") {
    await sql("update public.profiles set role = $2 where id = $1", [id, role]);
  }
  return id;
}

/** Signed here and not with the app's own function, so a mistake there cannot hide itself. */
export function accessTokenFor(claims: Record<string, string>) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "ES256", typ: "JWT", kid: stack.env.DATA_API_KEY_ID })}.${encode({ role: "authenticated", aud: "attendance-data-api", iat: now - 300, exp: now + 3600, ...claims })}`;
  const key = createPrivateKey(stack.env.DATA_API_SIGNING_KEY);
  return `${body}.${sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

/** An API client signed in as the given user, or signed out when there is none. Claims such as session_id go in its token. */
export function apiClient(userId?: string, claims?: Record<string, string>) {
  return new PostgrestClient<Database>(stack.env.DATA_API_URL, {
    headers: userId ? { Authorization: `Bearer ${accessTokenFor({ sub: userId, ...claims })}` } : {},
  });
}

export async function roleOf(userId: string) {
  const [row] = await sql<{ role: Role }>("select role from public.profiles where id = $1", [userId]);
  return row?.role;
}
