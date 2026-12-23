import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, openFromAccountMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, createManager } from "../helpers/project-data";
import { apiClient, createAuthUser, sql, uniqueEmail } from "../helpers/database";

test("share reports with the team, and change email settings", async ({ page, context, request }) => {
  const projectId = await addProjectRow(`Emails ${Date.now()}`);
  await sql("update public.projects set reports_from = '2020-01-01', report_due_weekday = 7 where id = $1", [projectId]);
  const [{ week }] = await sql<{ week: string }>("select (date_trunc('week', now() at time zone 'Asia/Kolkata')::date - 7)::text as week");
  const add = async (name: string) => {
    const email = uniqueEmail("team");
    await addEmployeeRow(projectId, name, { email, start: "2026-01-05" });
    return createAuthUser(email);
  };
  const reader = await add("Reader Example");
  const writer = apiClient(await add("<b>Writer</b>"));
  await writer.rpc("save_my_report", { p_week_start: week, p_done: "Built the form", p_next_steps: "", p_blockers: "", p_submit: true });

  await signInAs(context, reader);
  await page.goto("/my/project/reports");
  await expect(page.getByRole("heading", { name: "Team reports" })).toHaveCount(0);
  await page.goto("/my/project/reports/team");
  await expect(page.getByText("Your project does not share reports")).toBeVisible();

  await signInAs(context, await createManager());
  await page.goto(`/projects/${projectId}/settings`);
  await expect(page.getByText("Email isn't set up, so no digests or reminders are sent.")).toBeVisible();
  await page.getByLabel("Share reports with the team").check();
  await page.getByLabel("Remind employees the day before the due date").check();
  await page.getByRole("button", { name: "Save project" }).click();
  await expect(page.getByText("Project saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Share reports with the team")).toBeChecked();
  await expect(page.getByLabel("Remind employees the day before the due date")).toBeChecked();

  await openFromAccountMenu(page, "Settings");
  await expect(page.getByText("Email isn't set up, so nothing is sent yet")).toBeVisible();
  await page.getByLabel("Send me the weekly digest").uncheck();
  await page.getByLabel("Email me each time someone submits").check();
  await page.getByRole("button", { name: "Save email settings" }).click();
  await expect(page.getByText("Email settings saved").first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Send me the weekly digest")).not.toBeChecked();
  await expect(page.getByLabel("Email me each time someone submits")).toBeChecked();
  await expectNoSidewaysScroll(page);

  await signInAs(context, reader);
  await page.goto("/my/project/reports");
  // The team's reports are under the reader's own, on the same tab.
  await page.getByRole("link", { name: "All team reports" }).click();
  await page.getByRole("link", { name: "<b>Writer</b>" }).click();
  await expect(page.getByRole("heading", { name: "<b>Writer</b>" })).toBeVisible();
  await expect(page.getByText("Built the form")).toBeVisible();
  await expect(page.getByText("GitHub")).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  await openFromAccountMenu(page, "Settings");
  await expect(page.getByLabel("Send me the weekly digest")).toBeChecked();
  await expect(page.getByLabel("Email me each time someone submits")).toHaveCount(0);

  // The daily job is reachable without signing in, but only with its secret.
  const job = (headers: Record<string, string> = {}) => request.get("/api/cron/emails", { headers, maxRedirects: 0 });
  expect((await job()).status()).toBe(401);
  const allowed = await job({ Authorization: "Bearer test-cron-secret" });
  // The same job reads pull requests, which does not depend on email.
  expect(await allowed.json()).toMatchObject({ status: "Email isn't set up", reviews: { failed: 0 } });
});
