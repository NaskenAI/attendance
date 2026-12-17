import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { createAuthUser, createUserWithRole, ensureSuperAdmin, roleOf, sql } from "../helpers/supabase";

test("signed-out visitors reach only sign-in and privacy", async ({ page }) => {
  for (const path of ["/", "/projects", "/employees", "/reports", "/reports/export", "/admins", "/admins/audit", "/admins/requests", "/projects/00000000-0000-4000-8000-000000000001/settings", "/my/attendance", "/my/reports", "/my/files", "/my/project/files", "/pending", "/not-approved"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/sign-in");
  }
  await expectNoSidewaysScroll(page);
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("sign-in goes to Google asking only for identity scopes", async ({ page }) => {
  // Stop at the first hop to Supabase Auth; nothing is sent to Google.
  let authorize: URL | undefined;
  await page.route("**/auth/v1/authorize**", async (route) => {
    authorize = new URL(route.request().url());
    await route.fulfill({ body: "stopped" });
  });
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect.poll(() => authorize?.searchParams.get("provider")).toBe("google");
  expect(authorize?.searchParams.get("scopes")).toBe("openid email profile");
  expect(authorize?.searchParams.get("redirect_to")).toMatch(/\/auth\/callback$/);
});

test("rejected and revoked users see only the not-approved page", async ({ page, context }) => {
  for (const role of ["rejected", "revoked"] as const) {
    await signInAs(context, await createUserWithRole(role));
    for (const path of ["/", "/projects", "/employees", "/reports", "/reports/export?format=csv", "/admins/audit", "/admins/requests", "/projects/00000000-0000-4000-8000-000000000001/people", "/my/attendance", "/my/reports", "/my/project/files", "/pending"]) {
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

test("an admin can open only the employee requests under Admins", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  for (const path of ["/admins", "/admins/audit"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/");
  }
  await page.getByRole("link", { name: "Admins" }).click();
  await expect(page.getByRole("heading", { name: "Employee requests" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Admin lists" })).toHaveCount(0);
  for (const path of ["/my/attendance", "/my/reports", "/my/files", "/my/project/files"]) {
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
  await page.getByRole("link", { name: "Request admin access" }).click();
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Enter your organisation")).toBeVisible();
  await page.getByLabel("Full name").fill("Asha Rao");
  await page.getByLabel("Organisation").fill("Example College");
  await page.getByLabel("Why do you need access?").fill("I teach the networks project");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Details saved.")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await signInAs(context, superAdminId);
  await page.goto("/admins");
  const card = page.getByRole("listitem").filter({ hasText: email });
  await expect(card).toContainText("Example College");
  await expect(card).toContainText("I teach the networks project");
  await expectNoSidewaysScroll(page);
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(card).toHaveCount(0);
  expect(await roleOf(userId)).toBe("admin");

  await page.getByRole("link", { name: "Current admins" }).click();
  const own = page.getByRole("listitem").filter({ hasText: "permanent" });
  await expect(own).toHaveCount(1);
  await expect(own.getByRole("button")).toHaveCount(0);

  // Cancelling the confirmation changes nothing.
  page.once("dialog", (dialog) => dialog.dismiss());
  await card.getByRole("button", { name: "Revoke" }).click();
  expect(await roleOf(userId)).toBe("admin");
  page.once("dialog", (dialog) => dialog.accept());
  await card.getByRole("button", { name: "Revoke" }).click();
  await expect(card).toHaveCount(0);
  expect(await roleOf(userId)).toBe("revoked");

  await page.getByRole("link", { name: "Rejected and revoked" }).click();
  await card.getByRole("button", { name: "Restore" }).click();
  await expect(card).toHaveCount(0);
  const log = await sql("select action from public.audit_log where entity_id = $1 order by id", [userId]);
  expect(log.map((entry) => entry.action)).toEqual(["admin.approved", "admin.revoked", "admin.restored"]);
});
