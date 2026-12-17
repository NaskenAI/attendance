import { expect, test, type Page } from "@playwright/test";
import { choose, expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { uniqueCode } from "../helpers/project-data";
import { createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

// A browser in India, where Chrome still reports the old name Asia/Calcutta.
test.use({ timezoneId: "Asia/Calcutta" });

async function createProject(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/people$/);
  return page.url().split("/").at(-2)!;
}

// Employee IDs are unique across all projects, so each run needs its own.
const code = uniqueCode();
const thirty = Array.from({ length: 30 }, (_, i) => `${code}-${i + 1}, Employee ${String.fromCharCode(65 + (i % 26))}${i + 1} ${code}`);

test("create, edit, archive and restore a project", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  const name = `Networks ${Date.now()}`;

  await page.goto("/projects/new");
  await expect(page.getByLabel("Timezone")).toHaveText("Asia/Kolkata");
  await choose(page, "Timezone", "Europe/London");
  await page.getByLabel("Low attendance").fill("101");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByText("Enter a project name")).toBeVisible();
  await expect(page.getByText("Enter a whole number from 0 to 100")).toBeVisible();
  // A failed save keeps what was entered, including the chosen timezone.
  await expect(page.getByLabel("Timezone")).toHaveText("Europe/London");
  await expect(page.getByLabel("Low attendance")).toHaveValue("101");
  await expectNoSidewaysScroll(page);

  await page.getByLabel("Project name").fill(name);
  await page.getByLabel("Low attendance").fill("80");
  await page.getByLabel("Start date").fill("2026-11-02");
  // Monday to Friday is the default. Make it Mon/Wed/Fri at 4 pm.
  await page.getByLabel("Tue").uncheck();
  await page.getByLabel("Thu").uncheck();
  await page.getByLabel("Usual start time").fill("");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByText("Enter the usual start time")).toBeVisible();
  await expect(page.getByLabel("Tue")).not.toBeChecked();
  await page.getByLabel("Usual start time").fill("16:00");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByText("No employees yet")).toBeVisible();
  const [saved] = await sql(
    "select timezone, low_attendance_threshold, start_date::text from public.projects where name = $1",
    [name],
  );
  expect(saved).toEqual({ timezone: "Europe/London", low_attendance_threshold: 80, start_date: "2026-11-02" });

  await page.goto("/projects");
  await expect(page).toHaveURL("/");
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Description").fill("Evening batch");
  await page.getByRole("button", { name: "Save project" }).click();
  await expect(page.getByText("Project saved")).toBeVisible();
  await expect(page.getByLabel("Timezone")).toHaveText("Europe/London");

  await expect(page.getByLabel("Wed")).toBeChecked();
  await expect(page.getByLabel("Thu")).not.toBeChecked();
  await expect(page.getByLabel("Usual start time")).toHaveValue("16:00");
  const schedules = await sql(
    `select s.weekdays, s.start_time from public.project_schedules s
     join public.projects p on p.id = s.project_id where p.name = $1`,
    [name],
  );
  expect(schedules).toEqual([{ weekdays: [1, 3, 5], start_time: "16:00:00" }]);

  await page.getByRole("button", { name: "Archive project" }).click();
  await expect(page.getByRole("heading", { name: "This project is archived" })).toBeVisible();
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "People" }).click();
  await expect(page.getByText("This project is archived.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Add employee" })).toHaveCount(0);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
  await page.getByRole("link", { name: "Archived projects" }).click();
  await page.getByRole("link", { name }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Restore project" }).click();
  await expect(page.getByRole("heading", { name: "Archive this project" })).toBeVisible();
});

test("paste 30 employees, with duplicates left out", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  const projectId = await createProject(page, `Paste ${Date.now()}`);

  await page.getByRole("link", { name: "Add many" }).click();
  await page.getByLabel("Paste employees").fill([...thirty, `${code}-1, Repeated ID`, `Employee A1 ${code}`, "99, 100"].join("\n"));
  await expect(page.getByText("30 to add, 1 possible duplicate, 2 with errors.")).toBeVisible();
  await expect(page.getByText(`Error on line 31: Employee ID already used by line 1 (Employee A1 ${code}).`)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Same name as line 1" })).not.toBeChecked();
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Add 30 employees" }).click();
  await expect(page.getByText("30 people added")).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Employee IDs sort as numbers, and search covers both fields.
  await choose(page, "Sort by", "Employee ID");
  // The first row has the headings.
  const items = page.getByRole("table").getByRole("row");
  await expect(items.nth(2)).toContainText("Employee B2");
  await expect(items.nth(10)).toContainText("Employee J10");
  await page.getByLabel("Search").fill("  employee c");
  await expect(page.getByText("2 of 30 shown")).toBeVisible();
  await page.getByLabel("Search").fill(`${code}-30`);
  await expect(items).toHaveCount(2);

  // A second import compares with employees already saved. Ticking adds a duplicate.
  await page.goto(`/employees/import?project=${projectId}`);
  await page.getByLabel("choose a CSV file").setInputFiles({
    name: "employees.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Employee ID,Name,Email\r\n${code}-2,Clash,x@example.com\r\n${code}-41,José ${code},\r\n,employee a1 ${code},\r\n`,
      "latin1",
    ),
  });
  await expect(page.getByText("1 to add, 1 possible duplicate, 1 with errors.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: `José ${code}` })).toBeVisible();
  await page.getByRole("checkbox", { name: "employee a1" }).check();
  await page.getByRole("button", { name: "Add 2 employees" }).click();
  await expect(page.getByText("2 people added")).toBeVisible();
  const [{ count }] = await sql("select count(*)::int from public.employees where project_id = $1", [projectId]);
  expect(count).toBe(32);
});

test("add, edit, archive, restore and permanently delete an employee", async ({ page, context }) => {
  const superAdminId = await ensureSuperAdmin();
  const adminId = await createUserWithRole("admin");
  await signInAs(context, adminId);
  const projectName = `Single ${Date.now()}`;
  const projectId = await createProject(page, projectName);
  const employeeName = `Asha Rao ${Date.now()}`;

  await page.getByRole("link", { name: "Add employee", exact: true }).click();
  await page.getByLabel("Full name").fill(employeeName);
  await page.getByLabel("Employee ID").fill(`${code}-R1`);
  await page.getByLabel("Email").fill("not an email");
  await page.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await page.getByLabel("Email").fill(uniqueEmail("asha"));
  await page.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByText(`${employeeName} added`)).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("");

  await page.getByLabel("Full name").fill("Second Employee");
  await page.getByLabel("Employee ID").fill(`${code}-r1`.toLowerCase());
  await page.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByText("Another employee, in any project")).toBeVisible();

  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "People" }).click();
  await page.getByRole("link", { name: employeeName }).click();
  await page.getByLabel("Phone").fill("(080) 5550 100");
  await page.getByRole("button", { name: "Save employee" }).click();
  await expect(page.getByText("Employee saved")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Delete permanently" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  const employeeUrl = page.url();

  await page.getByRole("button", { name: "Archive employee" }).click();
  await expect(page.getByRole("heading", { name: `${employeeName} (archived)` })).toBeVisible();
  await page.goto(`/employees?project=${projectId}`);
  await expect(page.getByText("No active employees")).toBeVisible();
  await page.getByRole("link", { name: "Archived" }).click();
  await page.getByRole("link", { name: employeeName }).click();
  await page.getByRole("button", { name: "Restore employee" }).click();
  await expect(page.getByRole("button", { name: "Archive employee" })).toBeVisible();

  // The super admin sees the history, filters it, then deletes the employee.
  await signInAs(context, superAdminId);
  await page.goto("/admins");
  await page.getByRole("link", { name: "Audit log" }).click();
  const [{ email: adminEmail }] = await sql("select email from public.profiles where id = $1", [adminId]);
  await choose(page, "Who", adminEmail);
  await choose(page, "Action", "Edited employee");
  await page.getByRole("button", { name: "Filter" }).click();
  const entries = page.getByRole("table", { name: "Audit log" }).getByRole("rowheader");
  await expect(entries).toHaveCount(1);
  await expect(entries).toContainText(`Edited employee: ${employeeName} (${projectName})`);
  await expect(entries).toContainText("Phone: empty changed to (080) 5550 100");
  await expectNoSidewaysScroll(page);
  await page.getByLabel("To").fill("2020-01-01");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByText("No entries match these filters")).toBeVisible();

  await page.goto(employeeUrl);
  await page.getByLabel(/to confirm/).fill("Someone Else");
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByText("This does not match the employee's name")).toBeVisible();
  await page.getByLabel(/to confirm/).fill(employeeName);
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByText("No employees yet")).toBeVisible();
  await page.goto(employeeUrl);
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();

  await page.goto(`/admins/audit?actor=${adminId}`);
  await expect(entries).toHaveCount(4);
  await expect(page.getByText(employeeName)).toHaveCount(0);
  await expect(entries.first()).toContainText("Restored employee: Deleted employee");
});

test("the audit log pages through older entries", async ({ page, context }) => {
  const superAdminId = await ensureSuperAdmin();
  const adminId = await createUserWithRole("admin");
  await sql(
    `insert into public.audit_log (actor_id, action, entity, entity_id)
     select $1, 'employee.deleted', 'employee', gen_random_uuid() from generate_series(1, 60)`,
    [adminId],
  );
  await signInAs(context, superAdminId);
  await page.goto(`/admins/audit?actor=${adminId}`);
  const entries = page.getByRole("table", { name: "Audit log" }).getByRole("rowheader");
  await expect(entries).toHaveCount(50);
  await page.getByRole("link", { name: "Older entries" }).click();
  await expect(entries).toHaveCount(10);
  const [{ email }] = await sql("select email from public.profiles where id = $1", [adminId]);
  await expect(page.getByLabel("Who")).toHaveText(email);
});
