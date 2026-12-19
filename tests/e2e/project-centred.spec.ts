import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, createManager, giveAccess, tick } from "../helpers/project-data";
import { createAuthUser, sql, uniqueEmail } from "../helpers/supabase";

/** An employee on a project with one meeting attended and one missed, and a colleague on another project. */
async function setUp() {
  const stamp = Date.now();
  const name = `thoughtlog ${stamp}`;
  const project = await addProjectRow(name);
  const email = uniqueEmail("centred");
  const employee = await addEmployeeRow(project, "Cora Example", { email });
  const user = await createAuthUser(email);
  await tick(await addMeetingRow(project, "2026-12-01"), employee);
  await addMeetingRow(project, "2026-12-08");

  const other = await addProjectRow(`Elsewhere ${stamp}`);
  const otherEmail = uniqueEmail("elsewhere");
  await addEmployeeRow(other, "Odo Example", { email: otherEmail });
  const otherUser = await createAuthUser(otherEmail);
  return { stamp, name, project, employee, user, other, otherUser };
}

test("an employee's left panel has exactly five items, the second named after their project", async ({ page, context }) => {
  const { name, user } = await setUp();
  await signInAs(context, user);
  await page.goto("/");
  const menu = await openMenu(page);
  await expect(menu.getByRole("link")).toHaveText(["Home", name, "My to-dos", "My time", "Knowledge"]);
  await menu.getByRole("link", { name }).click();
  await expect(page).toHaveURL("/my/project");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByRole("navigation", { name: "Project pages" }).getByRole("link")).toHaveText(["Overview", "Work", "Reviews", "Weekly reports", "Files", "Calendar"]);
  await expectNoSidewaysScroll(page);
});

test("old addresses open the right tab of the employee's project", async ({ page, context }) => {
  const { user } = await setUp();
  await signInAs(context, user);
  const moves: [string, RegExp][] = [
    ["/calendar", /\/my\/project\/calendar$/],
    ["/calendar?view=week&date=2026-12-07", /\/my\/project\/calendar\?view=week&date=2026-12-07$/],
    ["/calendar?view=team", /\/my\/project\/calendar\?view=team$/],
    ["/my/reviews", /\/my\/project\/reviews$/],
    ["/my/reviews/request", /\/my\/project\/reviews\/request$/],
    ["/my/reports", /\/my\/project\/reports$/],
    ["/my/reports/team", /\/my\/project\/reports\/team$/],
    ["/my/attendance#github", /\/my\/project\/reviews#github$/],
  ];
  for (const [old, now] of moves) {
    await page.goto(old);
    await expect(page, old).toHaveURL(now);
    await expect(page.getByRole("navigation", { name: "Project pages" }).or(page.getByRole("navigation", { name: "Breadcrumb" })), old).toBeVisible();
  }
  await page.goto("/my/project/calendar?view=week&date=2026-12-07");
  await expect(page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 2, name: "Calendar" })).toBeVisible();
  // The calendar's own links stay in the tab.
  await page.getByRole("link", { name: "The week after" }).click();
  await expect(page).toHaveURL(/\/my\/project\/calendar\?view=week&date=2026-12-14$/);

  // A manager's calendar stays where it was.
  await signInAs(context, await createManager());
  await page.goto("/calendar");
  await expect(page).toHaveURL("/calendar");
  await expect(page.getByRole("heading", { level: 1, name: "Calendar" })).toBeVisible();
});

test("an employee never sees another project through their project's tabs", async ({ page, context }) => {
  const { stamp, user, other, otherUser } = await setUp();
  const secret = `Secret item ${stamp}`;
  await sql("insert into public.work_items (project_id, title, created_by, assignee_id, due_on) values ($1, $2, $3, $3, '2027-01-08')", [other, secret, otherUser]);
  await sql("insert into public.project_files (project_id, title, purpose, kind, url, added_by) values ($1, $2, 'Reading', 'other', 'https://example.com/secret', $3)", [other, `Secret file ${stamp}`, otherUser]);
  await signInAs(context, user);
  for (const tab of ["", "/work", "/reviews", "/reports", "/files", "/calendar"]) {
    for (const query of ["", `?project=${other}`, `?project_id=${other}`, `?view=team&project=${other}`]) {
      const path = `/my/project${tab}${query}`;
      await page.goto(path);
      await expect(page.getByRole("navigation", { name: "Project pages" }), path).toBeVisible();
      const html = await page.content();
      expect(html, path).not.toContain(`Secret item ${stamp}`);
      expect(html, path).not.toContain(`Secret file ${stamp}`);
      // Other tests make people and projects with similar words, so only this test's own names count.
      expect(html, path).not.toContain(`Elsewhere ${stamp}`);
      // The calendar's Sharing picker offers everyone in the organisation, as it always has; nowhere else names them.
      if (tab !== "/calendar") expect(html, path).not.toContain("Odo Example");
    }
  }
});

test("Home and Overview give attendance one quiet line, while managers keep the register and rates", async ({ page, context }) => {
  const { name, project, employee, user } = await setUp();
  await signInAs(context, user);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Today" })).not.toContainText("Attendance");
  const line = page.getByText(/^Attendance: 1 of 2 meetings this month · History$/);
  // Months differ in the test's clock, so allow for no meetings yet this month.
  const quiet = line.or(page.getByText(/^Attendance: no meetings yet this month · History$/));
  await expect(quiet).toBeVisible();
  // No colour: the line and its link are plain muted text.
  await expect(quiet).toHaveClass(/text-muted-foreground/);
  await expect(page.getByRole("table", { name: "My register" })).toHaveCount(0);

  await page.goto("/my/project");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(quiet).toBeVisible();
  await expect(page.getByRole("table", { name: "My register" })).toHaveCount(0);
  await expect(page.getByText(/% attendance|below threshold/i)).toHaveCount(0);

  // My attendance, reached from the line: missed meetings are grey, with no warning.
  await quiet.getByRole("link", { name: "History" }).click();
  await expect(page).toHaveURL("/my/attendance");
  await expect(page.getByText("Teal is attended, grey is missed.")).toBeVisible();
  await expect(page.getByText(/threshold/i)).toHaveCount(0);

  // A manager's view is unchanged: the register on People, red for missed and the rate.
  const manager = await createManager();
  await giveAccess(manager, project);
  await signInAs(context, manager);
  await page.goto(`/projects/${project}/people`);
  await expect(page.getByRole("row").filter({ hasText: "Cora Example" }).getByRole("listitem")).toHaveCount(2);
  await page.goto(`/reports/employees/${employee}?period=all`);
  await expect(page.getByText("Teal is attended, red is missed.")).toBeVisible();
  await expect(page.getByText("50%").first()).toBeVisible();
});
