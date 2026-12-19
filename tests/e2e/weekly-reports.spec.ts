import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { addDays, formatWeek } from "@/lib/dates";
import { periods } from "@/lib/periods";
import { choose, expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, createManager } from "../helpers/project-data";
import { createAuthUser, sql, uniqueEmail } from "../helpers/supabase";

test("write, submit, reopen and submit a weekly report again", async ({ page, context }) => {
  const [{ monday }] = await sql<{ monday: string }>(
    "select date_trunc('week', now() at time zone 'Asia/Kolkata')::date::text as monday",
  );
  const lastWeek = addDays(monday, -7);
  const name = `Weekly ${Date.now()}`;
  const projectId = await addProjectRow(name);
  // Due on Sunday, so last week's report is on time whatever day the test runs.
  await sql("update public.projects set reports_from = '2020-01-01', report_due_weekday = 7 where id = $1", [projectId]);
  const email = uniqueEmail("weekly");
  const employee = `=Writer ${Date.now()}`;
  await addEmployeeRow(projectId, employee, { email, start: addDays(monday, -14) });
  const userId = await createAuthUser(email);
  const adminId = await createManager();

  await signInAs(context, userId);
  await page.goto("/my/project/reports");
  await expect(page.getByRole("link", { name: "Write this week's report" })).toBeVisible();
  const weeks = page.getByRole("table", { name: "Weekly reports" }).getByRole("row").filter({ has: page.getByRole("rowheader") });
  await expect(weeks).toHaveCount(3);
  await expect(weeks.nth(2)).toContainText("Missing");
  await expectNoSidewaysScroll(page);

  // A draft saves by itself and survives a reload.
  await page.getByRole("link", { name: `Write the report for ${formatWeek(lastWeek)}` }).click();
  await page.getByRole("button", { name: "Submit report" }).click();
  await expect(page.getByText("Write what you did before submitting")).toBeVisible();
  // Typing goes on while the first draft is being saved, and none of it is lost.
  let typed = "";
  await page.route("**/my/project/reports/**", async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 600));
    await route.continue();
  });
  for (const part of ["Line", " one", "\n<b>Line", " two</b>"]) {
    typed += part;
    await page.getByLabel("What I did").pressSequentially(part, { delay: 30 });
    await page.waitForTimeout(1100);
  }
  await expect(page.getByLabel("What I did")).toHaveValue(typed);
  await expect(page.getByText("Draft saved")).toBeVisible();
  await page.unroute("**/my/project/reports/**");
  await page.reload();
  await expect(page.getByLabel("What I did")).toHaveValue("Line one\n<b>Line two</b>");
  // Going away and back with the browser brings up the latest draft, not an older one.
  // Saving is slow here, so they are back before it has finished.
  await page.route("**/my/project/reports**", async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.getByLabel("Blockers").fill("Waiting for access");
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Weekly reports" }).click();
  await expect(weeks.nth(1)).toContainText("Draft");
  await page.goBack();
  await expect(page.getByLabel("Blockers")).toHaveValue("Waiting for access");
  await expect(page.getByText("Draft saved")).toBeVisible({ timeout: 10_000 });
  await page.unroute("**/my/project/reports**");
  await page.reload();
  await expect(page.getByLabel("Blockers")).toHaveValue("Waiting for access");

  // The admin sees that there is a draft, but cannot open it.
  await signInAs(context, adminId);
  const gridUrl = `/projects/${projectId}/weekly-reports?period=all`;
  await page.goto(gridUrl);
  const row = page.getByRole("row", { name: new RegExp(employee) });
  await expect(row.getByText("Draft")).toBeVisible();
  await expect(row.getByRole("link")).toHaveCount(0);

  await signInAs(context, userId);
  await page.goto(`/my/project/reports/${lastWeek}`);
  // Submitting asks first, and says what it means. Cancelling changes nothing.
  const confirm = page.getByRole("alertdialog", { name: "Submit report?" });
  await page.getByRole("button", { name: "Submit report" }).click();
  await expect(confirm).toContainText("You can't change it unless a manager reopens it.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("What I did")).toBeEnabled();
  await page.getByRole("button", { name: "Submit report" }).click();
  await confirm.getByRole("button", { name: "Submit report" }).click();
  await expect(page.getByText("Report submitted")).toBeVisible();
  await expect(page.getByText("It is locked.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByText(/Submitted .* Kolkata time\./)).toBeVisible();
  await sql("update public.projects set timezone = 'Asia/Tokyo' where id = $1", [projectId]);
  await page.reload();
  await expect(page.getByText(/Submitted .* Tokyo time\./)).toBeVisible();
  await sql("update public.projects set timezone = 'Asia/Kolkata' where id = $1", [projectId]);
  await expect(page.getByText("<b>Line two</b>")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await signInAs(context, adminId);
  await page.goto("/reports");
  await choose(page, "Project", name);
  await choose(page, "Period", periods.all);
  await expect(page.getByRole("heading", { name: "All meetings" })).toBeVisible();
  await page.getByRole("navigation", { name: "Reports" }).getByRole("link", { name: "Weekly reports" }).click();
  await expect(page).toHaveURL(/\/reports\?.*view=weekly-reports/);
  await choose(page, "Period", periods.all);
  await expect(page.getByRole("heading", { name: "All weeks" })).toBeVisible();
  await expect(row.getByText("Missing")).toBeVisible();
  await expectNoSidewaysScroll(page);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download weekly reports as CSV" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe(`${name.replace(" ", "-")}-weekly-reports-All-weeks.csv`);
  expect(await readFile(await file.path(), "utf8")).toContain(`'${employee},,Missing,Submitted,Not written yet\r\n`);
  const excel = await page.request.get(`/reports/export?report=weekly-reports&project=all&period=all&format=xlsx`);
  expect((await excel.body()).subarray(0, 2).toString()).toBe("PK");

  await row.getByRole("link", { name: formatWeek(lastWeek) }).click();
  await expect(page.getByText("Waiting for access")).toBeVisible();
  const reportUrl = page.url();
  await page.getByRole("button", { name: "Reopen report" }).click();
  await expect(page.getByText("The employee is changing this report.")).toBeVisible();

  await signInAs(context, userId);
  await page.goto(reportUrl);
  await expect(page).toHaveURL("/");
  await page.goto("/my/project/reports");
  await expect(weeks.nth(1)).toContainText("Reopened");
  await page.goto(`/my/project/reports/${lastWeek}`);
  await page.getByLabel("What I did").fill("Corrected");
  await page.getByRole("button", { name: "Submit again" }).click();
  await confirm.getByRole("button", { name: "Submit report" }).click();
  await expect(page.getByText("It is locked.")).toBeVisible();
  await expect(page.getByText("Corrected")).toBeVisible();
});

test("weekly reports can be set up for a project and turned off", async ({ page, context }) => {
  const projectId = await addProjectRow(`Report settings ${Date.now()}`);
  const email = uniqueEmail("off");
  await addEmployeeRow(projectId, "No Reports", { email });
  await signInAs(context, await createManager());
  await page.goto(`/projects/${projectId}/settings`);
  await expect(page.getByLabel("Ask employees for a report")).toBeChecked();
  await expect(page.getByLabel("Due by the end of")).toHaveText("Monday");
  await page.getByLabel("Ask employees for a report").uncheck();
  await choose(page, "Due by the end of", "Wednesday");
  await page.getByRole("button", { name: "Save project" }).click();
  await expect(page.getByText("Project saved")).toBeVisible();
  await expect(page.getByLabel("Ask employees for a report")).not.toBeChecked();
  await expect(page.getByLabel("Due by the end of")).toHaveText("Wednesday");

  await signInAs(context, await createAuthUser(email));
  await page.goto("/my/project/reports");
  await expect(page.getByText("Your project does not use weekly reports")).toBeVisible();
});
