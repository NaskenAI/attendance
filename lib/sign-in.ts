import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { cache } from "react";
import pg from "pg";

const DAY = 60 * 60 * 24;

function createAuth() {
  const { LOGIN_DATABASE_URL, APP_URL, BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (!LOGIN_DATABASE_URL || !APP_URL || !BETTER_AUTH_SECRET) {
    throw new Error("LOGIN_DATABASE_URL, APP_URL and BETTER_AUTH_SECRET must be set. See README.md.");
  }
  return betterAuth({
    // This role reaches the login schema and nothing else, and its search_path finds the tables there.
    database: new pg.Pool({ connectionString: LOGIN_DATABASE_URL, max: 5 }),
    baseURL: APP_URL,
    secret: BETTER_AUTH_SECRET,
    advanced: { database: { generateId: "uuid" } },
    // Google is the only way in. A changed address counts at the next sign-in, as the database checks it then.
    socialProviders: {
      google: {
        clientId: GOOGLE_CLIENT_ID ?? "",
        clientSecret: GOOGLE_CLIENT_SECRET ?? "",
        prompt: "select_account",
        overrideUserInfoOnSignIn: true,
      },
    },
    // Someone is their Google account, never just an email address: a reused address must not open an old account.
    account: { accountLinking: { enabled: false } },
    // Stays signed in while in use. The signed copy in the cookie saves a query on most requests; roles are
    // read from the database every time, so losing access never waits for it.
    session: { expiresIn: 60 * DAY, updateAge: DAY, cookieCache: { enabled: true, maxAge: 300 } },
    onAPIError: { errorURL: "/sign-in?error=1" },
    telemetry: { enabled: false },
    plugins: [nextCookies()],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;
/** Made on first use, so a build needs no secrets. */
export const getAuth = () => (auth ??= createAuth());

/** Who is signed in, from their cookie. What they may do is in lib/auth. */
export const getSession = cache(async () => {
  const found = await getAuth().api.getSession({ headers: await headers() });
  return found && { id: found.session.id, userId: found.user.id };
});
