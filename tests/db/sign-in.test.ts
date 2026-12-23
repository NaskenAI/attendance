import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addEmployeeRow, addProjectRow } from "../helpers/project-data";
import { db, roleOf, sql, stack, uniqueEmail } from "../helpers/database";

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ set: () => {}, getAll: () => [] }) }));

const APP = "http://localhost:3000";
beforeAll(() => {
  for (const [name, value] of Object.entries({ ...stack.env, APP_URL: APP, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" })) vi.stubEnv(name, value);
});
afterAll(() => db.end());

type Person = { sub: string; email: string; name?: string; email_verified?: boolean };
const cookiesOf = (headers: Headers) => headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");

/** Goes through the app's real sign-in, with only Google's answer made up. */
async function signIn(person: Person) {
  const { getAuth } = await import("@/lib/sign-in");
  const { GET } = await import("@/app/api/auth/callback/google/route");
  const started = await getAuth().api.signInSocial({
    body: { provider: "google", callbackURL: "/auth/callback", errorCallbackURL: "/sign-in?error=1", disableRedirect: true },
    headers: new Headers({ origin: APP }),
    returnHeaders: true,
  });
  const google = new URL(started.response.url!);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const id_token = `${encode({ alg: "RS256" })}.${encode({ iss: "https://accounts.google.com", aud: "client", iat: now, exp: now + 600, name: "Test Person", email_verified: true, ...person })}.x`;
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (!String(input instanceof Request ? input.url : input).startsWith("https://oauth2.googleapis.com/token")) throw new Error(`Unexpected request: ${input}`);
    return Response.json({ access_token: "google-access", refresh_token: "google-refresh", id_token, token_type: "Bearer", expires_in: 3600 });
  });
  try {
    const back = `${APP}/api/auth/callback/google?code=one-time&state=${google.searchParams.get("state")}`;
    const { NextRequest } = await import("next/server");
    const response = await GET(new NextRequest(back, { headers: { cookie: cookiesOf(started.headers) } }));
    const cookie = cookiesOf(response.headers);
    const session = cookie.includes("session_token") ? await getAuth().api.getSession({ headers: new Headers({ cookie }) }) : null;
    return { google, to: response.headers.get("location") ?? "", userId: session?.user.id };
  } finally {
    fetched.mockRestore();
  }
}

/** Someone moved from Supabase: their old id, and their Google account's number. */
async function movedPerson() {
  const person = { id: crypto.randomUUID(), sub: String(Date.now()) + Math.floor(Math.random() * 1000), email: uniqueEmail("moved") };
  await sql(`insert into login."user" (id, name, email, "emailVerified") values ($1, 'Moved Person', $2, true)`, [person.id, person.email]);
  await sql(`insert into login.account ("accountId", "providerId", "userId") values ($1, 'google', $2)`, [person.sub, person.id]);
  return person;
}

describe("signing in with Google", () => {
  it("asks which account to use, and comes back to the one open address", async () => {
    const { google, to } = await signIn({ sub: "1" + Date.now(), email: uniqueEmail("new") });
    expect(google.origin).toBe("https://accounts.google.com");
    expect(google.searchParams.get("redirect_uri")).toBe(`${APP}/api/auth/callback/google`);
    expect(google.searchParams.get("prompt")).toBe("select_account");
    expect(to).toMatch(/\/auth\/callback$/);
  });

  it("gives a new person a pending profile, and keeps none of Google's tokens", async () => {
    const { userId } = await signIn({ sub: "2" + Date.now(), email: uniqueEmail("NEW"), name: "Asha Example" });
    expect(await roleOf(userId!)).toBe("pending");
    expect(await sql("select full_name from public.profiles where id = $1", [userId])).toEqual([{ full_name: "Asha Example" }]);
    expect(await sql(`select "accessToken", "refreshToken", "idToken" from login.account where "userId" = $1`, [userId])).toEqual([{ accessToken: null, refreshToken: null, idToken: null }]);
  });

  it("gives someone moved from Supabase their old id and record", async () => {
    const person = await movedPerson();
    const record = await addEmployeeRow(await addProjectRow("Moved project"), "Moved Person", { email: person.email });
    expect((await signIn(person)).userId).toBe(person.id);
    expect(await roleOf(person.id)).toBe("employee");
    expect(await sql("select profile_id from public.employees where id = $1", [record])).toEqual([{ profile_id: person.id }]);
  });

  it("refuses another Google account that has the same address", async () => {
    const person = await movedPerson();
    const { userId, to } = await signIn({ sub: "3" + Date.now(), email: person.email });
    expect(userId).toBeUndefined();
    expect(to).toContain("/sign-in?error=");
    expect(await sql(`select 1 from login.account where "userId" = $1`, [person.id])).toHaveLength(1);
  });

  it("ends an employee's access when their Google address has changed", async () => {
    const person = await movedPerson();
    await addEmployeeRow(await addProjectRow("Changed project"), "Moved Person", { email: person.email });
    expect(await roleOf(person.id)).toBe("employee");
    expect((await signIn({ ...person, email: uniqueEmail("changed") })).userId).toBe(person.id);
    expect(await roleOf(person.id)).toBe("pending");
  });

  it("gives no profile for an address Google has not verified", async () => {
    const { userId } = await signIn({ sub: "4" + Date.now(), email: uniqueEmail("unverified"), email_verified: false });
    expect(userId && (await roleOf(userId))).toBeUndefined();
  });
});

it("signs people in through a role that can't reach the app's data", async () => {
  const login = new pg.Client({ connectionString: stack.env.LOGIN_DATABASE_URL });
  await login.connect();
  try {
    expect((await login.query(`select count(*) from "user"`)).rowCount).toBe(1);
    await expect(login.query("select 1 from public.profiles")).rejects.toThrow("permission denied");
    await expect(login.query("set role authenticated")).rejects.toThrow("permission denied");
    await expect(login.query("set role service_role")).rejects.toThrow("permission denied");
  } finally {
    await login.end();
  }
});
