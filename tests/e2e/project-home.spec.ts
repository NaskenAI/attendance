import { expect, test } from "@playwright/test";
import { addDays, todayIn } from "@/lib/dates";
import { expectNoSidewaysScroll, openFromMenu, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, createManager, tick } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/database";

const everyDay = [1, 2, 3, 4, 5, 6, 7];
const today = () => todayIn("Asia/Kolkata");

async function addFile(projectId: string, title: string) {
  await sql(
    "insert into public.project_files (project_id, title, purpose, kind, url) values ($1, $2, 'Read this', 'spec', 'https://docs.example.com/1')",
    [projectId, title],
  );
}

test("the projects table leads into every part of a project", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const name = `Hub ${Date.now()}`;
  const projectId = await addProjectRow(name);
  const asha = await addEmployeeRow(projectId, "Asha Example");
  await addEmployeeRow(projectId, "Ben Example");
  await addEmployeeRow(projectId, "New Example", { start: today() });
  await addScheduleRow(projectId, addDays(today(), -1), everyDay, "09:30");
  await tick(await addMeetingRow(projectId, addDays(today(), -1), { time: "09:30", name: "Kick-off" }), asha);
  for (const n of [1, 2, 3, 4, 5, 6]) await addFile(projectId, `File ${n}`);
  await apiClient(await createUserWithRole("pending")).rpc("submit_employee_request", { p_full_name: "Joiner", p_project_id: projectId });

  await page.goto("/");
  await expect((await openMenu(page)).getByRole("link")).toHaveText(["Home", "My work", "Calendar", "My time", "Projects", /^People\d+ waiting for approval$/, "Reports", "Knowledge"]);
  await page.getByRole("button", { name: "Close" }).click();
  // Home lists the request under Needs you; the projects table is on Projects.
  await expect(page.getByRole("region", { name: "Needs you" }).getByText("Joiner").first()).toBeVisible();
  await openFromMenu(page, "Projects");
  await expect(page).toHaveURL("/projects");
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("Not started");
  await expect(row).toContainText("50%");
  await expectNoSidewaysScroll(page);
  // The row opens the project. On a phone it shows only its first two columns.
  await row.getByRole("link", { name }).click();
  await expect(page).toHaveURL(`/projects/${projectId}`);
  await expect(page.getByText("Today's 9:30 am meeting has not started. 3 people are expected.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Start meeting/ })).toBeVisible();
  const attention = page.getByRole("listitem").filter({ hasText: "Ben Example" });
  await expect(attention).toContainText("0% attendance: 0 of the last 1 meeting");
  await expect(page.getByRole("table", { name: "Newest files" }).getByRole("rowheader")).toHaveCount(5);
  // The register is on People: each row says what each mark means, and whose it is.
  await expect(page.getByRole("table", { name: /^Register for/ })).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  const tabs = page.getByRole("navigation", { name: "Project pages" });
  await expect(tabs.getByRole("link")).toHaveText(["Overview", "Meetings", "People", "Work", "Reports", "Files", "Email", "Settings"]);
  await tabs.getByRole("link", { name: "People", exact: true }).click();
  const mark = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(mark("Asha Example").locator("[data-mark]")).toHaveAttribute("data-mark", "attended");
  await expect(mark("Asha Example")).toContainText(/: attended.*100%/);
  await expect(mark("Ben Example").locator("[data-mark]")).toHaveAttribute("data-mark", "missed");
  await expect(mark("Ben Example")).toContainText(/: missed.*0%/);
  await expect(mark("New Example").locator("[data-mark]")).toHaveAttribute("data-mark", "not_expected");
  for (const [tab, path] of [["Meetings", "meetings"], ["People", "people"], ["Work", "work"], ["Reports", "reports"], ["Files", "files"], ["Settings", "settings"]]) {
    await tabs.getByRole("link", { name: tab, exact: true }).click();
    await expect(page).toHaveURL(`/projects/${projectId}/${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(tabs.getByRole("link", { name: tab, exact: true })).toHaveAttribute("aria-current", "page");
    await expectNoSidewaysScroll(page);
  }

  await page.goto("/");
  await openFromMenu(page, "People");
  await page.getByLabel("Search").fill("Asha Example");
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(1);
  await expectNoSidewaysScroll(page);
});

test("old addresses lead to the new pages", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const id = await addProjectRow(`Moved ${Date.now()}`);
  const moves = [
    [`/?project=${id}`, `/projects/${id}/meetings`],
    [`/?project=${id}&meetings=all`, `/projects/${id}/meetings?meetings=all`],
    [`/employees?project=${id}`, `/projects/${id}/people`],
    [`/employees?project=${id}&show=archived`, `/projects/${id}/people?show=archived`],
    [`/reports?project=${id}&period=all&view=employees`, `/projects/${id}/reports?period=all&view=employees`],
    [`/reports?project=${id}&view=weekly-reports&period=all`, `/projects/${id}/reports?view=weekly-reports&period=all`],
    // Project tabs that moved into Reports.
    [`/projects/${id}/weekly-reports?period=all`, `/projects/${id}/reports?view=weekly-reports&period=all`],
    [`/projects/${id}/reviews?period=7`, `/projects/${id}/reports?view=reviews&period=7`],
    // Pages that moved in the redesign. A signed-in member is never sent to /privacy's public page.
    ["/catch-up?from=2026-12-01", "/?from=2026-12-01#since"],
    ["/to-dos", "/work?tab=to-dos"],
    ["/to-dos/shared", "/work?tab=to-dos&view=shared"],
    ["/timeline?date=2026-12-01&view=week", "/calendar?view=team&date=2026-12-01"],
    ["/email-settings", "/settings#notifications"],
    ["/time/settings", "/settings#time-tracking"],
    ["/privacy", "/settings#privacy"],
  ];
  for (const [from, to] of moves) {
    await page.goto(from);
    await expect(page, from).toHaveURL(to);
  }
  // An address with something else in it stays on this site, and finds nothing.
  for (const bad of ["//example.com", "../managers", "nothing"]) {
    await page.goto(`/?project=${encodeURIComponent(bad)}`);
    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
    expect(new URL(page.url()).hostname).toBe("localhost");
  }
});

test("an employee starts from their project", async ({ page, context }) => {
  const name = `Mine ${Date.now()}`;
  const projectId = await addProjectRow(name);
  await sql("update public.projects set description = 'Evening batch', share_reports = true, reports_from = '2020-01-01' where id = $1", [projectId]);
  await addScheduleRow(projectId, today(), everyDay, "18:00");
  const email = uniqueEmail("mine");
  const employeeId = await addEmployeeRow(projectId, "Mine Example", { email });
  const meeting = await addMeetingRow(projectId, today(), { time: "08:00" });
  await tick(meeting, employeeId);
  await tick(await addMeetingRow(projectId, addDays(today(), -1)), employeeId);
  for (const n of [1, 2, 3, 4, 5, 6]) await addFile(projectId, `File ${n}`);

  await signInAs(context, await createAuthUser(email));
  await page.goto("/");
  // Home shows the meeting, the month and the report, and opens the project's own page.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home");
  await expect(page.getByRole("region", { name: "Today" })).toContainText("You attended");
  await page.getByRole("link", { name: `Open ${name}` }).click();
  await expect(page).toHaveURL("/my/project");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByText("Evening batch")).toBeVisible();
  await expect(page.getByText("6:00 pm Kolkata time").first()).toBeVisible();
  await expect(page.getByText("You attended")).toBeVisible();
  // Attendance is one quiet line at the bottom: no register, no rate.
  await expect(page.getByText(/^Attendance: [12] of [12] meetings? this month · History$/)).toBeVisible();
  await expect(page.getByRole("table", { name: "My register" })).toHaveCount(0);
  // Nobody else has submitted a report, so that part is left out.
  await expect(page.getByText("No one else has submitted a report yet")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Newest files" }).getByRole("rowheader")).toHaveCount(5);
  await expectNoSidewaysScroll(page);

  await page.getByRole("link", { name: "Add a link" }).click();
  await expect(page.getByLabel("Title")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Overview" }).click();
  await page.getByRole("link", { name: /^Write/ }).click();
  await page.getByLabel("What I did").fill("Started");
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await page.goto("/my/project");
  await expect(page.getByRole("link", { name: /^Continue/ })).toBeVisible();
});

test("a full register fits a phone, and an employee's own project shows none", async ({ page, context }) => {
  const projectId = await addProjectRow(`Full ${Date.now()}`);
  const email = uniqueEmail("full");
  const employeeId = await addEmployeeRow(projectId, "Full Example", { email });
  await addEmployeeRow(projectId, "Another Example");
  for (let back = 1; back <= 12; back += 1) await tick(await addMeetingRow(projectId, addDays(today(), -back)), employeeId);

  await signInAs(context, await createManager());
  await page.goto(`/projects/${projectId}/people`);
  await expect(page.getByRole("row").filter({ hasText: "Full Example" }).getByRole("listitem")).toHaveCount(12);
  await expectNoSidewaysScroll(page);

  await signInAs(context, await createAuthUser(email));
  await page.goto("/my/project");
  await expect(page.getByText(/^Attendance: \d+ of \d+ meetings? this month · History$/)).toBeVisible();
  await expect(page.getByRole("table", { name: "My register" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
});
