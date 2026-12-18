import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import type { Database } from "@/lib/database.types";

// Everything here talks to the local Supabase stack only.
type LocalStack = { API_URL: string; DB_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string; JWT_SECRET: string };

export const stack: LocalStack = JSON.parse(
  execFileSync("npx", ["supabase", "status", "-o", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }),
);
if (new URL(stack.API_URL).hostname !== "127.0.0.1") {
  throw new Error("Refusing to run tests against anything but the local stack");
}

export const SUPER_ADMIN_EMAIL = "sandeshgv@nasken.ai";
export type Role = Database["public"]["Enums"]["user_role"];

/** Direct database access as the owner, for arranging data and checking results. */
export const db = new pg.Pool({ connectionString: stack.DB_URL, max: 4, allowExitOnIdle: true });

export async function sql<T extends pg.QueryResultRow>(text: string, values: unknown[] = []) {
  return (await db.query<T>(text, values)).rows;
}

type GoogleUserOptions = {
  emailVerified?: boolean;
  confirmed?: boolean;
  provider?: string;
  password?: string;
  userMetadata?: object;
};

/** Writes the rows Supabase Auth writes for a Google sign-in, in the same order. */
export async function createAuthUser(email: string, options: GoogleUserOptions = {}) {
  const {
    emailVerified = true,
    confirmed = true,
    provider = "google",
    password = "",
    userMetadata = {},
  } = options;
  const client = await db.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ id: string }>(
      `insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
         raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token,
         recovery_token, email_change, email_change_token_new)
       values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated',
         'authenticated', $1, $2, jsonb_build_object('provider', $3::text), $4, now(), now(),
         '', '', '', '')
       returning id`,
      [email, password, provider, userMetadata],
    );
    const id = rows[0].id;
    await client.query(
      `insert into auth.identities (provider_id, user_id, provider, identity_data, created_at, updated_at)
       values ($1::text, $1::uuid, $2, $3, now(), now())`,
      [id, provider, { sub: id, email, email_verified: emailVerified, full_name: "Test Person" }],
    );
    if (confirmed) {
      await client.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    }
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
  const [existing] = await sql<{ id: string }>("select id from auth.users where email = $1", [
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

export function accessTokenFor(userId: string, claims: Record<string, string> = {}) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    iss: `${stack.API_URL}/auth/v1`,
    sub: userId,
    aud: "authenticated",
    role: "authenticated",
    // A little in the past, so a clock a second ahead of the database never makes it "issued in the future".
    iat: now - 300,
    exp: now + 3600,
    ...claims,
  })}`;
  return `${body}.${createHmac("sha256", stack.JWT_SECRET).update(body).digest("base64url")}`;
}

/** An API client signed in as the given user, or signed out when there is none. Claims such as session_id go in its token. */
export function apiClient(userId?: string, claims?: Record<string, string>) {
  return createClient<Database>(stack.API_URL, stack.PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(userId ? { accessToken: async () => accessTokenFor(userId, claims) } : {}),
  });
}

export async function roleOf(userId: string) {
  const [row] = await sql<{ role: Role }>("select role from public.profiles where id = $1", [userId]);
  return row?.role;
}
