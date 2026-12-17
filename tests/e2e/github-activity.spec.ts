import { expect, test } from "@playwright/test";
import { addDays } from "@/lib/dates";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/supabase";

test("connect GitHub, submit a report and see its activity", async ({ page, context, request }) => {
  await sql("delete from public.github_accounts where github_user_id = 4242");
  const projectId = await addProjectRow(`GitHub ${Date.now()}`);
  await sql("update public.projects set reports_from = '2020-01-01' where id = $1", [projectId]);
  const [{ week }] = await sql<{ week: string }>("select date_trunc('week', now() at time zone 'Asia/Kolkata')::date::text as week");
  const email = uniqueEmail("coder");
  const employeeId = await addEmployeeRow(projectId, "Coder Example", { email, start: addDays(week, -7) });
  const userId = await createAuthUser(email);
  const adminId = await createUserWithRole("admin");

  // An admin lists the repositories and sees which can be read.
  await signInAs(context, adminId);
  await page.goto(`/projects/${projectId}/settings`);
  for (const [typed, saved] of [
    ["https://github.com/NaskenAI/demo/", "NaskenAI/demo"],
    ["elsewhere/public", "elsewhere/public"],
    ["NaskenAI/typo", "NaskenAI/typo"],
  ]) {
    await page.getByLabel("Add a repository").fill(typed);
    await page.getByRole("button", { name: "Add repository" }).click();
    await expect(page.getByText(`${saved} added`)).toBeVisible();
  }
  const repository = (name: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: name });
  await expect(repository("NaskenAI/demo")).toContainText("Readable");
  await expect(repository("elsewhere/public")).toContainText("App not installed on this repo");
  await expect(repository("elsewhere/public")).toContainText("An owner of elsewhere on GitHub has to install the app");
  await expect(repository("NaskenAI/typo")).toContainText("Not found");
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Remove NaskenAI/typo" }).click();
  await expect(repository("NaskenAI/typo")).toHaveCount(0);

  // The employee proves who they are to GitHub.
  await signInAs(context, userId);
  await page.goto("/my/github/callback?code=stolen&state=made-up");
  await expect(page.getByText("GitHub was not connected. Try again.")).toBeVisible();
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page.getByText("GitHub connected.")).toBeVisible();
  await expect(page.getByText("Connected as octo-example")).toBeVisible();
  await expect(page.getByText("won't appear")).toBeVisible();
  await expectNoSidewaysScroll(page);

  // The report is locked at once. The activity follows by itself.
  await page.goto(`/my/reports/${week}`);
  await page.getByLabel("What I did").fill("Export");
  await page.getByRole("button", { name: "Submit report" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Submit report" }).click();
  await expect(page.getByText("It is locked.")).toBeVisible();
  await expect(page.getByText("Collecting GitHub activity…")).toBeVisible();
  await expect(page.getByRole("link", { name: "a1b2c3d" }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Add <b>export</b> button")).toBeVisible();
  await expect(page.getByText("opened and merged this week")).toBeVisible();
  await expect(page.getByText("Could not be read: elsewhere/public")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Summary written by AI from the GitHub activity below")).toBeVisible();
  await expect(page.getByText("Added a button that downloads the report.")).toBeVisible();
  await expect(page.getByText("Rewrote everything")).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  // An admin sees the same. A failure keeps what was there and offers another try.
  await signInAs(context, adminId);
  const [{ id }] = await sql("select id from public.weekly_reports where employee_id = $1", [employeeId]);
  await page.goto(`/reports/weekly/${id}`);
  await expect(page.getByText("Add <b>export</b> button")).toBeVisible();
  await request.get("http://localhost:3199/fail-next");
  await page.getByRole("button", { name: "Refresh GitHub activity" }).click();
  await expect(page.getByText("Not collected.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Add <b>export</b> button")).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: "Refresh GitHub activity" })).toBeVisible({ timeout: 15_000 });

  // An admin can disconnect the account. The snapshot stays.
  await page.goto(`/employees/${employeeId}`);
  await expect(page.getByText("connected as octo-example")).toBeVisible();
  await page.getByRole("button", { name: "Disconnect GitHub" }).click();
  await expect(page.getByText("Only the employee can connect it")).toBeVisible();
  await page.goto(`/reports/weekly/${id}`);
  await expect(page.getByText("Add <b>export</b> button")).toBeVisible();
});
