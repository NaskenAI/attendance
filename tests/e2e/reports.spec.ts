import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { periods } from "@/lib/periods";
import { choose, expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, tick, uniqueCode } from "../helpers/project-data";
import { createUserWithRole } from "../helpers/supabase";

test("reports agree with each other and can be downloaded", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  const projectName = `Reports ${Date.now()}`;
  const projectId = await addProjectRow(projectName);
  const code = uniqueCode();
  const asha = await addEmployeeRow(projectId, "=Asha", { code });
  const ben = await addEmployeeRow(projectId, "Ben");
  const plan = [["2026-06-29", asha], ["2026-07-01", asha], ["2026-07-08", ben]];
  for (const [date, employee] of plan) {
    await tick(await addMeetingRow(projectId, date, { notes: "=1+1\nSecond line" }), employee);
  }

  const views = page.getByRole("navigation", { name: "Report views" });
  await page.goto("/reports");
  await expect(page.getByLabel("Project")).toHaveText("All projects");
  await choose(page, "Project", projectName);
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/reports`));
  await choose(page, "Period", periods.all);
  await expect(page.getByRole("heading", { name: "All meetings" })).toBeVisible();
  const bars = page.getByRole("figure").filter({ hasText: "Meetings attended and missed" });
  await expect(bars.getByRole("listitem").first()).toContainText("Ben1 attended, 2 missed");
  await expect(bars.getByRole("listitem").last()).toContainText("=Asha2 attended, 1 missed");
  await expect(page.getByRole("figure").filter({ hasText: "Weekly attendance" })).toBeVisible();
  await expectNoSidewaysScroll(page);

  const row = (name: string) => page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
  await views.getByRole("link", { name: "Employees" }).click();
  await expect(row("Ben")).toContainText("33.3Below thresholdLowExpected3Attended1Missed2");
  await page.getByRole("link", { name: "Weekly", exact: true }).click();
  await expect(row("29 Jun – 5 Jul 2026")).toContainText("Held2Cancelled0Not recorded0Total attendances2Average per meeting1Attendance %50");
  await page.getByRole("link", { name: "Monthly" }).click();
  await expect(page.getByRole("columnheader", { name: "Month" })).toBeVisible();
  await expect(row("Jul 2026")).toContainText("Held2Cancelled0Not recorded0Total attendances2Average per meeting1Attendance %50");
  await page.getByRole("link", { name: "Register" }).click();
  await expect(page.locator("tfoot")).toHaveText("Attended111");
  await expectNoSidewaysScroll(page);
  // Keyboard users can reach the scrolling table.
  await page.getByRole("region", { name: /Register/ }).focus();
  await expect(page.getByRole("region", { name: /Register/ })).toBeFocused();

  const download = async (name: string) => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name }).click()]);
    return { name: file.suggestedFilename(), content: await readFile(await file.path()) };
  };
  const csv = await download("Download register report as CSV");
  expect(csv.name).toBe(`${projectName.replace(" ", "-")}-register-All-meetings.csv`);
  expect(csv.content.toString("utf8")).toContain(`'=Asha,${code},Attended,Attended,Missed\r\n`);
  const xlsx = await download("Download register report as Excel");
  expect(xlsx.content.subarray(0, 2).toString()).toBe("PK");

  await views.getByRole("link", { name: "Meetings" }).click();
  const meetings = await download("Download meetings report as CSV");
  expect(meetings.content.toString("utf8")).toContain(`Held,1,2,50,"'=1+1\nSecond line"\r\n`);

  await views.getByRole("link", { name: "Employees" }).click();
  await page.getByRole("link", { name: "Ben" }).click();
  await expect(page.getByText("33.3% attendance, below the project's 75%")).toBeVisible();
  await expect(page.getByText("1 attended, 2 missed")).toBeVisible();
  await expect(page.getByRole("link", { name: "8 Jul 2026, 9:00 am" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  const history = await download("Download meeting history as CSV");
  expect(history.content.toString("utf8")).toContain("8 Jul 2026,9:00 am,Attended\r\n");

  // Custom dates, and a period with nothing in it.
  await page.goto(`/reports?project=${projectId}&view=employees`);
  await choose(page, "Period", periods.custom);
  await page.getByLabel("From").fill("2026-07-01");
  await page.getByLabel("To").fill("2026-07-07");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("heading", { name: "1 Jul 2026 to 7 Jul 2026" })).toBeVisible();
  await expect(row("Ben")).toContainText("0Below thresholdLowExpected1Attended0Missed1");
  await choose(page, "Period", periods["project-start"]);
  await expect(page.getByText("This project has no start date")).toBeVisible();
  await choose(page, "Period", periods["last-week"]);
  await expect(page.getByText("No meetings in this period")).toBeVisible();
});

test("a report on all projects names each one", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  const name = `Across ${Date.now()}`;
  const projectId = await addProjectRow(name);
  await tick(await addMeetingRow(projectId, "2026-07-01"), await addEmployeeRow(projectId, "Solo"));
  await page.goto("/reports?project=all&period=custom&from=2026-07-01&to=2026-07-01&view=projects");
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Scheduled0Held1Cancelled0Not recorded0");
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Register" }).click();
  await expect(page.getByRole("columnheader", { name: `1 Jul 2026, 9:00 am Kolkata time, ${name}` })).toBeVisible();
});
