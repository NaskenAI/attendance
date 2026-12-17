import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, openFromMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, createManager } from "../helpers/project-data";
import { createAuthUser, sql, uniqueEmail } from "../helpers/supabase";

test("ask for a review, and see it as the requester, the reviewer and a manager", async ({ page, context, request }) => {
  // The stand-in for GitHub knows one account and one repository, and the daily limit is shared.
  await sql("delete from public.github_accounts where github_user_id = 4242");
  await sql("delete from public.pull_requests where repo = 'naskenai/demo'");
  await sql("delete from public.repository_syncs where repo = 'naskenai/demo'");
  await sql("delete from public.email_conversations");
  await sql("delete from public.email_log");
  await sql("delete from public.review_requests");
  const projectId = await addProjectRow(`Reviews ${Date.now()}`);
  await sql("insert into public.project_repositories (project_id, full_name) values ($1, 'NaskenAI/demo')", [projectId]);
  const [asha, ben] = [uniqueEmail("asha"), uniqueEmail("ben")];
  const ashaId = await addEmployeeRow(projectId, "Asha Example", { email: asha });
  await addEmployeeRow(projectId, "Ben Example", { email: ben });
  await addEmployeeRow(projectId, "Chetan Example");
  const [ashaUser, benUser] = [await createAuthUser(asha), await createAuthUser(ben)];

  // Before connecting, the page says what to do first.
  await signInAs(context, ashaUser);
  await page.goto("/");
  await page.getByRole("link", { name: "Request a review" }).click();
  await expect(page.getByText("Connect your GitHub account first.")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, 4242, 'octo-example')", [ashaId]);

  // Opening the page started a sync, and the pull request that is still open can be chosen.
  await page.reload();
  const form = page.getByRole("main");
  await expect(form.getByText("NaskenAI/demo#8, 12 files, 240 added, 80 removed")).toBeVisible({ timeout: 15_000 });
  await expect(form.getByText("Export to CSV")).toHaveCount(0);
  await expect(form.getByRole("checkbox", { name: /Chetan Example/ })).toBeDisabled();
  await expect(form.getByText("Hasn't connected GitHub")).toBeVisible();
  const send = page.getByRole("button", { name: "Send review request" });
  await expect(send).toBeDisabled();
  await form.getByRole("checkbox", { name: /Ben Example/ }).check();
  await page.getByLabel("Note (optional)").fill("The totals are in the last row.");
  await expectNoSidewaysScroll(page);
  await send.click();

  await expect(page).toHaveURL("/my/reviews");
  await expect(page.getByText("Review request sent")).toBeVisible();
  const mine = page.getByRole("table", { name: "Reviews I asked for" });
  await expect(mine.getByRole("row").filter({ hasText: "Show totals under the table" })).toContainText("Ben Example: waiting");
  await expect(page.getByText("You gave 0 reviews, received 1, and 1 of your pull requests was merged.")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.goto("/my/reviews/request");
  await expect(page.getByText("Asked in the last 24 hours")).toBeVisible();

  await signInAs(context, benUser);
  await page.goto("/");
  await openFromMenu(page, "Reviews");
  const waiting = page.getByRole("table", { name: "Waiting for my review" });
  await expect(waiting).toContainText("Asha Example");
  await expect(waiting.getByRole("link", { name: "Review Show totals under the table on GitHub" })).toHaveAttribute("href", "https://github.com/NaskenAI/demo/pull/8");
  // The numbers for everyone are not for employees.
  expect((await page.request.get(`/projects/${projectId}/reviews`, { maxRedirects: 0 })).status()).not.toBe(200);

  await signInAs(context, await createManager());
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Reviews" }).click();
  await expect(page.getByText("In the last 30 days: 2 pull requests opened, 1 merged, a median of 1 day to first review and 2 days to merge.")).toBeVisible();
  await expect(page.getByText(/^Updated .* ago$/)).toBeVisible();
  const people = page.getByRole("table", { name: "Reviews for each person" });
  await expect(people.getByRole("row").filter({ hasText: "outside-example" })).toContainText("Not on this project");
  const mark = page.getByRole("button", { name: "outside-example gave Asha Example 1 review" });
  await mark.click();
  await expect(page.getByRole("tooltip")).toContainText("1 review");
  await expect(page.getByRole("table", { name: "Open pull requests waiting for review" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download reviews as CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/reviews.*\.csv$/);

  // When GitHub can't be read the page says so, and Retry brings it up to date.
  await sql("update public.repository_syncs set started_at = now() - interval '20 minutes', synced_at = now() - interval '20 minutes' where repo = 'naskenai/demo'");
  await request.post("http://localhost:3199/fail-next");
  await page.reload();
  await expect(page.getByText("Couldn't reach GitHub")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Updated 20 minutes ago")).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Couldn't reach GitHub")).toHaveCount(0);
  await expect(page.getByText("Updated less than a minute ago", { exact: true })).toBeVisible({ timeout: 15_000 });
});
