import { expect, test } from "@playwright/test";
import { addProjectRow } from "../helpers/project-data";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { createAuthUser, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

test("the owner adds a manager by email, who is one on first sign-in", async ({ page, context }) => {
  const project = `Invite project ${Date.now()}`;
  const projectId = await addProjectRow(project);
  const email = uniqueEmail("invited-manager");
  await signInAs(context, await ensureSuperAdmin());

  await page.goto("/managers?tab=current");
  await page.getByRole("button", { name: "Add manager" }).click();
  const dialog = page.getByRole("dialog", { name: "Add manager" });
  await dialog.getByLabel("Full name").fill("Mira Example");
  await dialog.getByLabel("Google email").fill(email);
  await dialog.getByLabel(project).click();
  await page.getByRole("option", { name: "View" }).click();
  await dialog.getByRole("button", { name: "Add manager" }).click();
  // The app's own emails are off in these tests, so the Owner gets the instructions to send.
  await expect(dialog).toContainText("Invite saved. It lasts 30 days. Send them these instructions:");
  await expect(dialog).toContainText(`with your Google account ${email}. You'll see the projects you've been given.`);
  await expect(dialog.getByRole("button", { name: "Copy sign-in instructions" })).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  const invites = page.getByRole("table", { name: "Pending invites" });
  await expect(invites.getByRole("row").filter({ hasText: email })).toContainText(`View on ${project}`);
  await expect(invites.getByRole("button", { name: `Copy sign-in instructions: ${email}` })).toBeVisible();
  await expectNoSidewaysScroll(page);

  // An employee's email is refused, with a link to them.
  const staff = uniqueEmail("staff");
  await sql("insert into public.employees (project_id, full_name, email) values ($1, 'Sam Staff', $2)", [projectId, staff]);
  await page.getByRole("button", { name: "Add manager" }).click();
  await dialog.getByLabel("Full name").fill("Sam Staff");
  await dialog.getByLabel("Google email").fill(staff);
  await dialog.getByRole("button", { name: "Add manager" }).click();
  await expect(dialog.getByRole("alert")).toContainText("This email belongs to an employee, Sam Staff.");
  await expect(dialog.getByRole("link", { name: "Make manager on their page" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Signing in with that Google account makes them a manager with exactly that access.
  const id = await createAuthUser(email);
  expect(await sql("select role::text from public.profiles where id = $1", [id])).toEqual([{ role: "admin" }]);
  expect(await sql("select project_id, level::text from public.project_access where profile_id = $1", [id])).toEqual([{ project_id: projectId, level: "view" }]);
  await page.reload();
  await expect(page.getByRole("table", { name: "Current managers" })).toContainText(email);
  await expect(page.getByRole("table", { name: "Pending invites" }).getByText(email)).toHaveCount(0);
});

test("a new employee comes with sign-in instructions, and shows as not signed in yet", async ({ page, context }) => {
  const projectId = await addProjectRow(`Sign-in project ${Date.now()}`);
  const email = uniqueEmail("new-employee");
  await signInAs(context, await ensureSuperAdmin());
  await page.goto(`/employees/new?project=${projectId}`);
  await page.getByLabel("Full name").fill("Nia Example");
  await page.getByLabel("Email (optional)").fill(email);
  await page.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Nia Example can sign in now. Send them these instructions:" })).toContainText(
    `with your Google account ${email}.`,
  );
  await expect(page.getByRole("button", { name: "Copy sign-in instructions" })).toBeVisible();

  await page.goto(`/projects/${projectId}/people`);
  await expect(page.getByRole("row").filter({ hasText: "Nia Example" })).toContainText("Not signed in yet");
  await createAuthUser(email);
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: "Nia Example" })).not.toContainText("Not signed in yet");
});
