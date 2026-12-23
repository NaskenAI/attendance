import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, openFromMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, createManager, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/database";

test("ask for a review, and see it as the requester, the reviewer and a manager", async ({ page, context, request }) => {
  // Three people's pages, and several waits for a sync.
  test.slow();
  await request.post("http://localhost:3199/reset-pulls");
  // The stand-in for GitHub knows one account and one repository, and the daily limit is shared.
  await sql("delete from public.github_accounts where github_user_id = 4242");
  await sql("delete from public.pull_requests where repo = 'naskenai/demo'");
  await sql("delete from public.repository_syncs where repo = 'naskenai/demo'");
  await sql("delete from public.email_conversations");
  await sql("delete from public.email_log");
  await sql("delete from public.review_requests");
  const projectName = `Pull checks ${Date.now()}`;
  const projectId = await addProjectRow(projectName);
  await sql("insert into public.project_repositories (project_id, full_name) values ($1, 'NaskenAI/demo')", [projectId]);
  const [asha, ben] = [uniqueEmail("asha"), uniqueEmail("ben")];
  const ashaId = await addEmployeeRow(projectId, "Asha Example", { email: asha });
  await addEmployeeRow(projectId, "Ben Example", { email: ben });
  await addEmployeeRow(projectId, "Chetan Example");
  const [ashaUser, benUser] = [await createAuthUser(asha), await createAuthUser(ben)];

  // Before connecting, the page says what to do first.
  await signInAs(context, ashaUser);
  await page.goto("/my/project");
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Reviews" }).click();
  await page.getByRole("link", { name: "Request a review" }).click();
  // The Reviews tab shows a connect box too, so wait for the request page.
  await expect(page).toHaveURL("/my/project/reviews/request");
  await expect(page.getByText(/^Connect your GitHub account so your commits, pull requests and reviews count under your name\./)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, 4242, 'octo-example')", [ashaId]);

  // Opening the page started a sync, and the pull request that is still open can be chosen.
  await page.reload();
  const form = page.getByRole("main");
  await expect(form.getByText("NaskenAI/demo#8, 12 files, 240 added, 80 removed")).toBeVisible({ timeout: 15_000 });
  await expect(form.getByText("Export to CSV")).toHaveCount(0);
  // Without an email address they can still be asked: they see it in the app.
  await expect(form.getByRole("checkbox", { name: /Chetan Example/ })).toBeEnabled();
  await expect(form.getByText("Hasn't connected GitHub")).toHaveCount(2);
  const send = page.getByRole("button", { name: "Send review request" });
  await expect(send).toBeDisabled();
  await form.getByRole("checkbox", { name: /Ben Example/ }).check();
  await page.getByLabel("Note (optional)").fill("The totals are in the last row.");
  await expectNoSidewaysScroll(page);
  await send.click();

  await expect(page).toHaveURL("/my/project/reviews");
  await expect(page.getByText("Review requested", { exact: true })).toBeVisible();
  const mine = page.getByRole("table", { name: "Reviews I asked for" });
  await expect(mine.getByRole("row").filter({ hasText: "Show totals under the table" })).toContainText("Ben Example: waiting");
  await expect(page.getByText("You gave 0 reviews, received 1, and 1 of your pull requests was merged.")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.goto("/my/project/reviews/request");
  await expect(page.getByText("Asked in the last 24 hours")).toBeVisible();

  // One opened a minute ago can be chosen, because opening the page reads GitHub again.
  await sql("update public.repository_syncs set started_at = now() - interval '1 minute' where repo = 'naskenai/demo'");
  await request.post("http://localhost:3199/open-pull");
  await page.reload();
  await expect(form.getByText("Fix the date in the header")).toBeVisible({ timeout: 15_000 });

  await signInAs(context, benUser);
  await page.goto("/");
  // Reviews is a tab of the project, which the menu names.
  await openFromMenu(page, projectName);
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Reviews" }).click();
  const waiting = page.getByRole("table", { name: "Waiting for my review" });
  await expect(waiting).toContainText("Asha Example");
  await expect(waiting).toContainText("Asked here");
  await expect(waiting.getByRole("link", { name: "Review Show totals under the table on GitHub" })).toHaveAttribute("href", "https://github.com/NaskenAI/demo/pull/8");
  // The numbers for everyone are not for employees.
  expect((await page.request.get(`/projects/${projectId}/reviews`, { maxRedirects: 0 })).status()).not.toBe(200);

  await signInAs(context, await createManager());
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Reports" }).click();
  await page.getByRole("navigation", { name: "Reports" }).getByRole("link", { name: "Code reviews" }).click();
  await expect(page.getByText("In the last 30 days: 3 pull requests opened, 1 merged, a median of 1 day to first review and 2 days to merge.")).toBeVisible();
  await expect(page.getByText(/^Updated .* ago$/)).toBeVisible();
  const people = page.getByRole("table", { name: "Reviews for each person" });
  await expect(people.getByRole("row").filter({ hasText: "outside-example" })).toContainText("Not linked to anyone in the app");
  const mark = page.getByRole("button", { name: "outside-example gave Asha Example 1 review" });
  // Scrolling closes a tooltip, so that has to be over before the click.
  await mark.scrollIntoViewIfNeeded();
  await mark.click();
  await expect(page.getByRole("tooltip")).toContainText("1 review");
  await expect(page.getByRole("table", { name: "Open pull requests waiting for review" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  // Every pull request, narrowed by person and state, and who merged it.
  const pulls = page.getByRole("table", { name: "Pull requests", exact: true });
  await expect(pulls.getByRole("row")).toHaveCount(4);
  const exported = pulls.getByRole("row").filter({ hasText: "Export to CSV" });
  await expect(exported).toContainText("outside-example approved");
  await expect(exported).toContainText("Merged");
  await expect(pulls.getByRole("row").filter({ hasText: "Show totals" })).toContainText("Ben Example");
  // A short list keeps its filters behind a button; those in use show as chips that remove them.
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("combobox", { name: "State" }).click();
  await page.getByRole("option", { name: "Merged" }).click();
  await expect(page).toHaveURL(/state=merged/);
  await expect(pulls.getByRole("row")).toHaveCount(2);
  await expect(page.getByRole("list", { name: "Filters in use" }).getByRole("button")).toHaveText(["Merged"]);
  // Choosing one can leave the filters open; open them again only if they closed.
  if (!(await page.getByRole("combobox", { name: "Person" }).isVisible())) await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("combobox", { name: "Person" }).click();
  await page.getByRole("option", { name: "Ben Example" }).click();
  await expect(page.getByText("No pull requests match.")).toBeVisible();
  await page.getByRole("button", { name: "Remove filter Ben Example" }).click();
  await expect(page).not.toHaveURL(/person=/);
  await expect(pulls.getByRole("row")).toHaveCount(2);
  await page.keyboard.press("Escape");
  const merge = page.getByRole("button", { name: "outside-example merged 1 pull request by Asha Example" });
  await merge.scrollIntoViewIfNeeded();
  await merge.click();
  await expect(page.getByRole("tooltip")).toContainText("merged 1 pull request");
  await expectNoSidewaysScroll(page);

  await page.getByRole("button", { name: "Refresh from GitHub" }).click();
  await expect(page.getByText("You can refresh again in 10 minutes.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Refresh from GitHub" })).toHaveCount(0);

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

  // Someone who can only view the project sees all of it, without the buttons that start a sync.
  const viewer = await createUserWithRole("admin");
  await giveAccess(viewer, projectId, "view");
  await signInAs(context, viewer);
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Reports" }).click();
  await page.getByRole("navigation", { name: "Reports" }).getByRole("link", { name: "Code reviews" }).click();
  await expect(pulls.getByRole("row")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "Who merged whose PRs" })).toBeVisible();
  await expect(people.getByRole("row").filter({ hasText: "outside-example" })).toContainText("1 approved");
  await expect(mark).toBeVisible();
  await expect(page.getByRole("heading", { name: "Merged by" })).toBeVisible();
  const exportedPairs = await page.request.get(`/reports/export?report=review-pairs&project=${projectId}&period=30-days&format=csv`);
  expect(await exportedPairs.text()).toContain("Asha Example");
  await expect(page.getByRole("button", { name: "Refresh from GitHub" })).toHaveCount(0);
  // The same goes for a failed sync: it is shown, without Retry.
  await sql("update public.repository_syncs set status = 'failed', started_at = now() where repo = 'naskenai/demo'");
  await page.reload();
  await expect(page.getByText("Couldn't reach GitHub")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
});
