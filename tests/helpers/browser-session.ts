import { expect, type BrowserContext, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { accessTokenFor, sql, stack } from "./supabase";

/** Puts the app's own session cookies in the browser, in place of Google's sign-in screen. */
/** Signs the browser in as a user. A session id makes it a separate sign-in, as after signing out and in again. */
export async function signInAs(context: BrowserContext, userId: string, session?: string) {
  const jar: { name: string; value: string }[] = [];
  const client = createServerClient(stack.API_URL, stack.PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [],
      setAll: (cookies) => {
        jar.push(...cookies.map(({ name, value }) => ({ name, value })));
      },
    },
  });
  // Auth accepts a session id only for a session it knows, as after a real sign-in.
  if (session) await sql("insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ($1, $2, now(), now(), 'aal1')", [session, userId]);
  const { error } = await client.auth.setSession({
    access_token: accessTokenFor(userId, session ? { session_id: session } : {}),
    refresh_token: "not-used-in-tests",
  });
  if (error) throw error;
  await context.clearCookies();
  await context.addCookies(jar.map((cookie) => ({ ...cookie, domain: "localhost", path: "/" })));
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}

/** Opens the menu, which on a phone is behind a button. */
export async function openMenu(page: Page) {
  await page.getByRole("button", { name: "Open menu" }).click();
  return page.getByRole("navigation", { name: "Main" });
}

export async function openFromMenu(page: Page, name: string) {
  await (await openMenu(page)).getByRole("link", { name }).click();
}

export async function openFromAccountMenu(page: Page, name: string) {
  await openMenu(page);
  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("menuitem", { name }).click();
}

/** Chooses from one of the app's own drop-down lists. */
export async function choose(page: Page, field: string, option: string) {
  await page.getByLabel(field, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
