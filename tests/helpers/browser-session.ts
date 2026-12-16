import type { BrowserContext } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { accessTokenFor, stack } from "./supabase";

/** Puts the app's own session cookies in the browser, in place of Google's sign-in screen. */
export async function signInAs(context: BrowserContext, userId: string) {
  const jar: { name: string; value: string }[] = [];
  const client = createServerClient(stack.API_URL, stack.PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [],
      setAll: (cookies) => {
        jar.push(...cookies.map(({ name, value }) => ({ name, value })));
      },
    },
  });
  const { error } = await client.auth.setSession({
    access_token: accessTokenFor(userId),
    refresh_token: "not-used-in-tests",
  });
  if (error) throw error;
  await context.clearCookies();
  await context.addCookies(jar.map((cookie) => ({ ...cookie, domain: "localhost", path: "/" })));
}
