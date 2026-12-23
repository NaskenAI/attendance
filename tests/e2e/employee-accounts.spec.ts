import { expect, test } from "@playwright/test";
import { choose, expectNoSidewaysScroll, openFromMenu, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, createManager, tick, uniqueCode } from "../helpers/project-data";
import { createAuthUser, ensureSuperAdmin, roleOf, sql, uniqueEmail } from "../helpers/database";

const adminPaths = [
  "/projects", "/projects?show=archived", "/projects/new", "/employees", "/employees/new", "/employees/import", "/reports",
  "/reports/export?report=employees&format=csv", "/managers", "/managers/audit", "/managers/requests", "/pending", "/not-approved",
];

const hubTabs = ["", "/meetings", "/people", "/reports", "/weekly-reports", "/files", "/settings"];

test("an employee sees their own attendance and no manager page", async ({ page, context }) => {
  const projectName = `Employee view ${Date.now()}`;
  const projectId = await addProjectRow(projectName);
  const email = uniqueEmail("viewer");
  const employeeId = await addEmployeeRow(projectId, "Viewer Example", { email });
  const colleague = await addEmployeeRow(projectId, "Hidden Colleague");
  const attended = await addMeetingRow(projectId, "2026-11-02", { name: "Kickoff", notes: "Hidden notes" });
  await addMeetingRow(projectId, "2026-11-09", { name: "Second" });
  await tick(attended, employeeId);

  await signInAs(context, await createAuthUser(email));
  await page.goto("/my/attendance");
  await expect(page.getByText("50% attendance")).toBeVisible();
  await expect(page.getByText("1 attended, 1 missed")).toBeVisible();
  await expect(page.getByText("Weekly attendance")).toBeVisible();
  await expect(page.getByRole("row", { name: /Kickoff/ })).toContainText("Attended");
  await expect(page.getByRole("row", { name: /Second/ })).toContainText("Missed");
  await expectNoSidewaysScroll(page);

  await page.getByLabel("Your name").fill("Viewer Renamed");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Name saved")).toBeVisible();
  expect(await sql("select full_name from public.employees where id = $1", [employeeId])).toEqual([{ full_name: "Viewer Renamed" }]);

  const menu = await openMenu(page);
  await expect(menu.getByRole("link")).toHaveText(["Home", projectName, "My to-dos", "My time", "Knowledge"]);
  await menu.getByRole("link", { name: projectName }).click();
  await expect(page.getByRole("heading", { level: 1, name: projectName })).toBeVisible();
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Weekly reports" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Weekly reports" })).toBeVisible();

  const direct = [`/employees/${employeeId}`, `/employees/${colleague}`, `/reports/employees/${employeeId}`, `/meetings/${attended}`];
  const other = await addProjectRow("Hidden project");
  const hubs = [projectId, other].flatMap((id) => [...hubTabs.map((tab) => `/projects/${id}${tab}`), `/?project=${id}`, `/employees?project=${id}`, `/reports?project=${id}`]);
  for (const path of [...adminPaths, ...direct, ...hubs]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(path.startsWith("/?") ? path : "/");
    await expect(page.getByRole("heading", { level: 1, name: "Home" }), path).toBeVisible();
    const text = await page.content();
    expect(text).not.toContain("Hidden");
  }
  for (const part of ["attendance", "notes"]) {
    expect((await page.request.post(`/meetings/${attended}/${part}`, { data: {} })).status()).toBe(403);
  }

  // Archiving ends access at the next request.
  await sql("update public.employees set status = 'archived' where id = $1", [employeeId]);
  await page.goto("/my/attendance");
  await expect(page).toHaveURL("/pending");
});

test("ask to join, get rejected, ask again and be approved", async ({ page, context }) => {
  const project = `Joining ${Date.now()}`;
  const right = await addProjectRow(project);
  await addProjectRow(`Wrong ${project}`);
  const listed = `Asha ${uniqueCode()}`;
  await addEmployeeRow(right, listed);
  const email = uniqueEmail("joiner");
  const userId = await createAuthUser(email);
  const adminId = await createManager();

  await signInAs(context, userId);
  await page.goto("/");
  await page.getByRole("link", { name: "I'm an employee" }).click();
  await expect(page.getByLabel("Full name")).toHaveValue("Test Person");
  await page.getByLabel("Full name").fill(listed);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Choose a project", { exact: true }).last()).toBeVisible();
  await expectNoSidewaysScroll(page);
  await choose(page, "Project", `Wrong ${project}`);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("heading", { name: "Request sent, waiting for approval" })).toBeVisible();
  await expect(page.getByText(`Wrong ${project}`)).toBeVisible();

  await signInAs(context, adminId);
  await page.goto("/");
  // Requests are a tab of People, shown while someone waits.
  await openFromMenu(page, "People");
  await page.getByRole("link", { name: /^Requests \(\d+\)$/ }).click();
  const card = page.getByRole("row").filter({ hasText: email });
  await expect(card).toContainText(`Possible duplicate: ${listed} is already in ${project}`);
  await expectNoSidewaysScroll(page);
  await card.getByRole("button", { name: "Reject" }).click();
  await page.getByLabel("Reason").fill("Please choose the other project");
  await page.getByRole("button", { name: "Reject request" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card).toHaveCount(0);

  await signInAs(context, userId);
  await page.goto("/pending");
  await expect(page.getByText("Reason: Please choose the other project")).toBeVisible();
  await page.getByRole("link", { name: "I'm an employee" }).click();
  await choose(page, "Project", project);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("heading", { name: "Request sent, waiting for approval" })).toBeVisible();

  // The super admin finds it under employee requests, not under admin requests.
  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/managers?tab=pending");
  await expect(card).toHaveCount(0);
  await page.getByRole("link", { name: /^Employees \(/ }).click();
  await card.getByRole("button", { name: "Approve" }).click();
  await page.getByLabel("Full name").fill("Asha Corrected");
  await page.getByRole("button", { name: "Approve employee" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card).toHaveCount(0);
  expect(await roleOf(userId)).toBe("employee");

  await page.goto("/settings/audit?action=employee_request.approved");
  await expect(page.getByRole("table", { name: "Audit log" }).getByRole("rowheader").first()).toContainText(`Approved employee request: Asha Corrected (${project})`);

  await signInAs(context, userId);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByText("No meetings count for you in this period.")).toBeVisible();
});

test("the employee page explains sign-in and refuses a used email", async ({ page, context }) => {
  const projectId = await addProjectRow(`Sign-in notes ${Date.now()}`);
  const adminId = await createManager();
  const [{ email: adminEmail }] = await sql("select email from public.profiles where id = $1", [adminId]);
  const email = uniqueEmail("noted");
  const employeeId = await addEmployeeRow(projectId, "Noted Example", { email });
  const other = await addEmployeeRow(projectId, "Other Example");
  await signInAs(context, adminId);

  await page.goto(`/employees/${employeeId}`);
  await expect(page.getByText("Has not signed in yet.")).toBeVisible();
  await createAuthUser(email);
  await page.reload();
  await expect(page.getByText("The account is linked to this employee.")).toBeVisible();
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByRole("button", { name: "Save employee" }).click();
  await expect(page.getByText("This email belongs to a manager.")).toBeVisible();

  await page.goto(`/employees/${other}`);
  await page.getByLabel("Email").fill(adminEmail.toUpperCase());
  await page.getByRole("button", { name: "Save employee" }).click();
  await expect(page.getByText("Another active employee has this email")).toBeVisible();

  // Restoring someone whose email is now in use explains itself.
  await sql("update public.employees set status = 'archived' where id = $1", [employeeId]);
  await sql("update public.employees set email = $2 where id = $1", [other, adminEmail]);
  await page.goto(`/employees/${employeeId}`);
  await page.getByRole("button", { name: "Restore employee" }).click();
  await expect(page.getByText("Another active employee has this email. Change one of them first.")).toBeVisible();
});
