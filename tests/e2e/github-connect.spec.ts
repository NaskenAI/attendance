import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/supabase";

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

test("an employee connects GitHub from their project home and comes back there", async ({ page, context }) => {
  // The stand-in GitHub always answers as one account, which another test may have connected.
  await sql("delete from public.github_accounts where github_user_id = 4242");
  const { join } = await makeProject();
  await signInAs(context, await join("Hana Example"));
  await page.goto("/my/project");
  const box = page.getByText(/^Connect your GitHub account so your commits, pull requests and reviews count under your name\./);
  await expect(box).toContainText("Until then, your work doesn't show in reviews or weekly reports.");
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(/\/my\/project\?github=connected$/);
  await expect(page.getByRole("status").filter({ hasText: "GitHub connected." })).toBeVisible();
  await expect(box).toHaveCount(0);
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
