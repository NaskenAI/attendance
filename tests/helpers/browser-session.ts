import { expect, type BrowserContext, type Page } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { sql, stack } from "./database";

/**
 * Puts the app's own session cookie in the browser, in place of Google's sign-in screen. Each call is a separate
 * sign-in, as after signing out and in again. The panel that opens by itself in a new session would cover the page,
 * so it counts as already seen, unless the test names the session.
 */
export async function signInAs(context: BrowserContext, userId: string, named?: string) {
  const session = named ?? randomUUID();
  const token = randomUUID();
  await sql(`insert into login.session (id, token, "userId", "expiresAt", "updatedAt") values ($1, $2, $3, now() + interval '1 day', now())`, [session, token, userId]);
  if (!named) {
    await sql(
      `insert into public.attention_settings (profile_id, panel_session) select id, $2 from public.profiles where id = $1
       on conflict (profile_id) do update set panel_session = excluded.panel_session`,
      [userId, session],
    );
  }
  const signature = createHmac("sha256", stack.env.BETTER_AUTH_SECRET).update(token).digest("base64");
  await context.clearCookies();
  await context.addCookies([{ name: "better-auth.session_token", value: encodeURIComponent(`${token}.${signature}`), domain: "localhost", path: "/" }]);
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
