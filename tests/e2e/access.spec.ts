import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, openMenu, signInAs } from "../helpers/browser-session";
import { createAuthUser, createUserWithRole, ensureSuperAdmin, roleOf, sql } from "../helpers/database";

test("signed-out visitors reach only sign-in and privacy", async ({ page }) => {
  for (const path of ["/", "/projects", "/employees", "/reports", "/reports/export", "/managers", "/managers/audit", "/managers/requests", "/projects/00000000-0000-4000-8000-000000000001/settings", "/my/attendance", "/my/project/reports", "/my/files", "/my/project/files", "/pending", "/not-approved"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/sign-in");
  }
  await expectNoSidewaysScroll(page);
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("sign-in goes to Google asking only for identity scopes", async ({ page }) => {
  // Stop at the first hop to Google; nothing is sent there.
  let google: URL | undefined;
  await page.route("https://accounts.google.com/**", async (route) => {
    google = new URL(route.request().url());
    await route.fulfill({ body: "stopped" });
  });
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect.poll(() => google?.searchParams.get("client_id")).toBe("test-google-client");
  expect(google?.searchParams.get("scope")?.split(" ").toSorted()).toEqual(["email", "openid", "profile"]);
  expect(google?.searchParams.get("prompt")).toBe("select_account");
  expect(google?.searchParams.get("redirect_uri")).toBe("http://localhost:3100/api/auth/callback/google");
});

test("another address of the site leads to the one where sign-in works, except for /api", async ({ request }) => {
  const at = (path: string) => request.get(path, { headers: { host: "attendance-abc.vercel.app" }, maxRedirects: 0 });
  for (const path of ["/", "/sign-in", "/projects?show=archived"]) {
    const answer = await at(path);
    expect(answer.status()).toBe(307);
    expect(answer.headers().location).toBe(`http://localhost:3100${path}`);
  }
  expect((await at("/api/cron/emails")).status()).toBe(401);
});

test("rejected and revoked users see only the not-approved page", async ({ page, context }) => {
  for (const role of ["rejected", "revoked"] as const) {
    await signInAs(context, await createUserWithRole(role));
    for (const path of ["/", "/projects", "/employees", "/reports", "/reports/export?format=csv", "/managers/audit", "/managers/requests", "/projects/00000000-0000-4000-8000-000000000001/people", "/my/attendance", "/my/project/reports", "/my/project/files", "/pending"]) {
      await page.goto(path);
      await expect(page).toHaveURL("/not-approved");
    }
    await expect(page.getByRole("heading", { name: "Access not approved" })).toBeVisible();
    for (const part of ["attendance", "notes"]) {
      const url = `/meetings/00000000-0000-4000-8000-000000000001/${part}`;
      expect((await page.request.post(url, { data: {} })).status()).toBe(403);
    }
  }
});

test("old addresses of the managers pages still work", async ({ page, context }) => {
  await signInAs(context, await ensureSuperAdmin());
  // Without a list named, /managers stays on manager requests while one waits, or opens another list.
  for (const path of ["", "/access", "/requests", "?tab=current"]) {
    await page.goto(`/admins${path}`);
    await expect(page).toHaveURL(path ? `/managers${path}` : /\/managers(\?tab=current|\/requests)?$/);
    await expect(page.getByRole("navigation", { name: "People lists" })).toBeVisible();
  }
  // The audit log moved on to Settings, with its filter.
  // Two redirects, the second inside a streamed page, so the first navigation is cut short on purpose.
  await page.goto("/admins/audit?action=access.changed").catch((error: Error) => {
    if (!error.message.includes("ERR_ABORTED")) throw error;
  });
  await expect(page).toHaveURL("/settings/audit?action=access.changed");
  await expect(page.getByRole("heading", { level: 1, name: "Audit log" })).toBeVisible();
});

test("a manager without projects is told to ask, and cannot open the manager pages", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  for (const path of ["/projects", "/employees", "/reports"]) {
    await page.goto(path);
    await expect(page.getByText("You don't have access to any projects yet. Ask the owner.")).toBeVisible();
  }
  for (const path of ["/managers", "/managers/access", "/managers/audit", "/settings/audit", "/managers/requests", "/projects/new"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/");
  }
  const menu = await openMenu(page);
  await expect(menu.getByRole("link", { name: "Projects" })).toBeVisible();
  await expect(menu.getByRole("link", { name: /Managers|Requests/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Close" }).click();
  for (const path of ["/my/attendance", "/my/project/reports", "/my/files", "/my/project/files"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/");
  }
});

test("request, approve, revoke and restore", async ({ page, context }) => {
  const superAdminId = await ensureSuperAdmin();
  const email = `a.rather.long.address.for.a.small.phone.${Date.now()}@department.example.com`;
  const userId = await createAuthUser(email);

  await signInAs(context, userId);
  await page.goto("/");
  await expect(page).toHaveURL("/pending");
  await page.getByRole("link", { name: "Request manager access" }).click();
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Enter your organisation")).toBeVisible();
  await page.getByLabel("Full name").fill("Asha Rao");
  await page.getByLabel("Organisation").fill("Example College");
  await page.getByLabel("Why do you need access?").fill("I teach the networks project");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Details saved")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await signInAs(context, superAdminId);
  await page.goto("/managers");
  const card = page.getByRole("row").filter({ hasText: email });
  await expect(card).toContainText("Example College");
  await expect(card).toContainText("I teach the networks project");
  await expectNoSidewaysScroll(page);
  const dialog = page.getByRole("alertdialog");
  await card.getByRole("button", { name: "Approve" }).click();
  await dialog.getByRole("button", { name: "Approve" }).click();
  // Rows are hidden from this query while a dialog is open.
  await expect(dialog).toHaveCount(0);
  await expect(card).toHaveCount(0);
  expect(await roleOf(userId)).toBe("admin");

  await page.getByRole("navigation", { name: "People lists" }).getByRole("link", { name: "Managers" }).click();
  const own = page.getByRole("row").filter({ hasText: "permanent" });
  await expect(own).toHaveCount(1);
  await expect(own.getByRole("button")).toHaveCount(0);

  // Cancelling the confirmation changes nothing.
  await card.getByRole("button", { name: "Revoke" }).click();
  await expect(dialog).toContainText(`${email} is locked out straight away and loses access to every project. They can't be added as an employee afterwards.`);
  await expect(dialog).toContainText("choose Make employee instead");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await roleOf(userId)).toBe("admin");
  await card.getByRole("button", { name: "Revoke" }).click();
  await dialog.getByRole("button", { name: "Revoke" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toHaveCount(0);
  expect(await roleOf(userId)).toBe("revoked");

  await page.getByRole("link", { name: "Rejected and revoked" }).click();
  await card.getByRole("button", { name: "Restore" }).click();
  await dialog.getByRole("button", { name: "Restore" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toHaveCount(0);
  const log = await sql("select action from public.audit_log where entity_id = $1 order by id", [userId]);
  expect(log.map((entry) => entry.action)).toEqual(["admin.approved", "admin.revoked", "admin.restored"]);
});

test("the theme is light until someone chooses, and stays as chosen", async ({ page, context }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [light, dark] = ["rgb(247, 248, 250)", "rgb(17, 20, 24)"];
  // A device set to dark changes nothing by itself.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/sign-in");
  expect(await background()).toBe(light);
  await page.getByRole("button", { name: "Match my device" }).click();
  await expect.poll(background).toBe(dark);
  await page.getByRole("button", { name: "Light" }).click();
  await expect.poll(background).toBe(light);
  const cookie = (await context.cookies()).find(({ name }) => name === "theme");
  expect(cookie).toMatchObject({ value: "light", path: "/", sameSite: "Lax" });
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 364 * 24 * 60 * 60);

  // Settings has the same choice, under Display; the account menu opens Settings.
  await signInAs(context, await createUserWithRole("admin"));
  await page.goto("/");
  await openMenu(page);
  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  for (const [name, colour] of [["Dark", dark], ["Light", light]]) {
    await page.getByRole("radio", { name }).click();
    await expect.poll(background).toBe(colour);
    await page.reload();
    expect(await background()).toBe(colour);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", name === "Dark" ? "#111418" : "#F7F8FA");
  }
});

test("the theme can be chosen without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Dark" }).click();
  await page.goto("/privacy");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await context.close();
});
