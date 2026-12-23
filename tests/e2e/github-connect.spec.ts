import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/database";

async function makeProject() {
  const project = await addProjectRow(`Connect ${Date.now()}`);
  await sql("insert into public.project_repositories (project_id, full_name) values ($1, 'naskenai/demo')", [project]);
  const join = async (name: string) => {
    const email = uniqueEmail("connect");
    await addEmployeeRow(project, name, { email, start: "2026-01-01" });
    return createAuthUser(email);
  };
  return { project, join };
}

test("an employee connects GitHub from their project's Reviews tab and from Settings, and comes back there", async ({ page, context }) => {
  // The stand-in GitHub always answers as one account, which another test may have connected.
  await sql("delete from public.github_accounts where github_user_id = 4242");
  const { join } = await makeProject();
  await signInAs(context, await join("Hana Example"));

  // Old links to the connection on My attendance land on the Reviews tab.
  await page.goto("/my/attendance#github");
  await expect(page).toHaveURL(/\/my\/project\/reviews#github$/);
  const connection = page.locator("#github");
  await expect(connection.getByRole("heading", { name: "GitHub" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await connection.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(/\/my\/project\/reviews\?github=connected#github$/);
  await expect(page.getByRole("status").filter({ hasText: "GitHub connected." })).toBeVisible();
  await expect(connection).toContainText("Connected as");
  await connection.getByRole("button", { name: "Disconnect GitHub" }).click();
  await expect(connection.getByRole("button", { name: "Connect GitHub" })).toBeVisible();

  // The same from Settings, under Connected accounts.
  await page.goto("/settings");
  const accounts = page.getByRole("region", { name: "Connected accounts" });
  await accounts.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(/\/settings\?github=connected#github$/);
  await expect(accounts.getByRole("status").filter({ hasText: "GitHub connected." })).toBeVisible();
  await expect(accounts).toContainText("Connected as");
  await accounts.getByRole("button", { name: "Disconnect GitHub" }).click();
  await expect(accounts.getByRole("button", { name: "Connect GitHub" })).toBeVisible();
  // My attendance no longer has it.
  await page.goto("/my/attendance");
  await expect(page.getByRole("button", { name: "Connect GitHub" })).toHaveCount(0);
});

test("the Reviews tab lists who hasn't connected, with instructions for everyone who can see it", async ({ page, context }) => {
  const { project, join } = await makeProject();
  await join("Ivo Example");
  await join("Jun Example");
  const editor = await createUserWithRole("admin");
  const viewer = await createUserWithRole("admin");
  await giveAccess(editor, project);
  await giveAccess(viewer, project, "view");

  await signInAs(context, viewer);
  await page.goto(`/projects/${project}/reviews`);
  const section = page.getByRole("region", { name: /Not connected to GitHub yet/ });
  await expect(section.getByRole("heading")).toHaveText("Not connected to GitHub yet (2)");
  await expect(section.getByRole("listitem")).toHaveCount(2);
  await expect(section.getByRole("listitem").first()).toContainText("Ivo Example");
  await expect(section.getByRole("listitem").last()).toContainText("Jun Example");
  // The app's own address, from the request.
  await expect(section).toContainText("Sign in to the attendance app at http://localhost:");
  await expect(section).toContainText('open Reviews in your project (or Settings) and click "Connect GitHub"');
  await expect(section.getByRole("button", { name: "Copy instructions" })).toBeVisible();
  await expect(section.getByRole("button", { name: "Send reminder" })).toHaveCount(0);

  // Email isn't set up in these tests, so even an editor gets no button, and no mention of it.
  // The one-reminder-a-day limit is tested in tests/db/github-reminders.test.ts.
  await signInAs(context, editor);
  await page.goto(`/projects/${project}/reviews`);
  await expect(section.getByRole("button", { name: "Copy instructions" })).toBeVisible();
  await expect(section.getByRole("button", { name: "Send reminder" })).toHaveCount(0);
  await expect(section).not.toContainText(/remind|email/i);
  await expectNoSidewaysScroll(page);
});
