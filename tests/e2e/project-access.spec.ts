import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, openFromMenu, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess, tick } from "../helpers/project-data";
import { apiClient, createUserWithRole, ensureSuperAdmin, roleOf, sql, uniqueEmail, createAuthUser } from "../helpers/database";

test("a manager of one project finds nothing at another's addresses", async ({ page, context }) => {
  const mine = await addProjectRow(`Mine ${Date.now()}`);
  const theirs = await addProjectRow(`Theirs ${Date.now()}`);
  const employeeId = await addEmployeeRow(theirs, "Hidden Person");
  const meetingId = await addMeetingRow(theirs, "2026-12-01", { name: "Hidden meeting" });
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, mine);
  await signInAs(context, manager);

  for (const path of [
    ...["", "/meetings", "/people", "/reports", "/weekly-reports", "/files", "/settings"].map((tab) => `/projects/${theirs}${tab}`),
    `/employees/${employeeId}`, `/employees/new?project=${theirs}`, `/employees/import?project=${theirs}`,
    `/reports/employees/${employeeId}`, `/meetings/${meetingId}`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Not found" }), path).toBeVisible();
    await expect(page.getByText(/Theirs|Hidden/), path).toHaveCount(0);
  }
  for (const path of ["/", "/employees", "/reports"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/Theirs|Hidden/), path).toHaveCount(0);
  }
  const file = await page.request.get(`/reports/export?project=${theirs}&report=employees&format=csv`);
  expect(await file.text()).not.toContain("Hidden");
  const ticked = await page.request.post(`/meetings/${meetingId}/attendance`, { data: { employeeId, attended: true } });
  expect(ticked.ok()).toBe(false);
  expect(await sql("select 1 from public.attendance where meeting_id = $1", [meetingId])).toEqual([]);
});

test("a viewer reads everything in their project and can change nothing", async ({ page, context }) => {
  const projectId = await addProjectRow(`Viewed ${Date.now()}`);
  const employeeId = await addEmployeeRow(projectId, "Asha Example");
  await addEmployeeRow(projectId, "Ben Example");
  const meetingId = await addMeetingRow(projectId, "2026-12-01", { name: "Weekly meeting" });
  await tick(meetingId, employeeId);
  await sql("update public.meetings set notes = 'What we agreed' where id = $1", [meetingId]);
  const viewer = await createUserWithRole("admin");
  await giveAccess(viewer, projectId, "view");
  await signInAs(context, viewer);

  await page.goto(`/meetings/${meetingId}`);
  await expect(page.getByText("What we agreed")).toBeVisible();
  const ticks = page.getByRole("checkbox");
  await expect(ticks).toHaveCount(2);
  for (const box of await ticks.all()) await expect(box).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: /Asha/ })).toBeChecked();
  await expect(page.getByRole("textbox", { name: /notes/i })).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  const changes = /^(add|edit|delete|archive|restore|start|record|cancel|mark|save|new|reopen|done|import|approve)\b/i;
  const main = page.getByRole("main");
  for (const path of [
    `/meetings/${meetingId}`, ...["", "/meetings", "/people", "/reports", "/weekly-reports", "/files"].map((tab) => `/projects/${projectId}${tab}`),
    `/employees/${employeeId}`, `/reports/employees/${employeeId}`, "/", "/employees", "/reports",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }), path).not.toHaveText("Not found");
    await expect(main.getByRole("button", { name: changes }), path).toHaveCount(0);
    await expect(main.getByRole("link", { name: changes }), path).toHaveCount(0);
  }
  for (const path of [`/projects/${projectId}/settings`, `/employees/new?project=${projectId}`, `/employees/import?project=${projectId}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Not found" }), path).toBeVisible();
  }
  const ticked = await page.request.post(`/meetings/${meetingId}/attendance`, { data: { employeeId, attended: false } });
  expect(ticked.ok()).toBe(false);
  expect(await sql("select 1 from public.attendance where meeting_id = $1", [meetingId])).toHaveLength(1);
  const file = await page.request.get(`/reports/export?project=${projectId}&report=employees&format=csv`);
  expect(await file.text()).toContain("Asha Example");
});

test("a manager approves people into their own project only", async ({ page, context }) => {
  const mine = await addProjectRow(`Mine ${Date.now()}`);
  const theirs = await addProjectRow(`Theirs ${Date.now()}`);
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, mine);
  const ask = async (projectId: string) => {
    const email = uniqueEmail("joiner");
    const id = await createAuthUser(email);
    const { error } = await apiClient(id).rpc("submit_employee_request", { p_full_name: "Joiner", p_project_id: projectId });
    expect(error).toBeNull();
    return { id, email };
  };
  const [forMe, forThem] = [await ask(mine), await ask(theirs)];

  await signInAs(context, manager);
  await page.goto("/");
  // Requests are a tab of People while someone waits.
  await openFromMenu(page, "People");
  await page.getByRole("link", { name: /^Requests \(\d+\)$/ }).click();
  const row = page.getByRole("row").filter({ hasText: forMe.email });
  await expect(row).toBeVisible();
  await expect(page.getByText(forThem.email)).toHaveCount(0);
  await row.getByRole("button", { name: "Approve" }).click();
  await page.getByLabel("Project", { exact: true }).click();
  await expect(page.getByRole("option", { name: /^Mine/ })).toHaveCount(1);
  await expect(page.getByRole("option", { name: /^Theirs/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Approve employee" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toHaveCount(0);
  expect(await roleOf(forMe.id)).toBe("employee");
  expect(await roleOf(forThem.id)).toBe("pending");
});

test("the owner gives access, and it counts at once", async ({ page, context }) => {
  // Earlier tests leave hundreds of projects, and the table has a column for each active one.
  await sql("update public.projects set archived = true where not archived");
  const name = `Given ${Date.now()}`;
  const projectId = await addProjectRow(name);
  const admin = await createUserWithRole("admin");
  const [{ email, full_name }] = await sql("select email, full_name from public.profiles where id = $1", [admin]);
  const label = `${full_name ?? email}, ${name}`;
  // More rows than one answer from the database holds. Checking 1,100 timezone names takes 20 seconds, so that is skipped.
  await sql(`
    alter table public.projects disable trigger check_project_timezone;
    insert into public.projects (name, timezone, start_date, archived)
      select 'Old ' || n, 'Asia/Kolkata', '2026-01-01', true from generate_series(1, 1100) n;
    alter table public.projects enable trigger check_project_timezone`);
  await sql("insert into public.project_access (profile_id, project_id, level) select $1, id, 'view' from public.projects where name like 'Old %' limit 1100", [admin]);
  const levels = async () => (await sql("select level::text from public.project_access where profile_id = $1 and project_id = $2", [admin, projectId])).map(({ level }) => level);

  await signInAs(context, admin);
  await page.goto("/managers/access");
  await expect(page).toHaveURL("/");
  await expect(page.getByText("You don't have access to any projects yet. Ask the owner.")).toBeVisible();

  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/managers?tab=current");
  await page.getByRole("link", { name: "Project access" }).click();
  // Other admins from these tests can have the same name, so the row comes from its email.
  const row = page.getByRole("row").filter({ hasText: email });
  await row.getByLabel(label).click();
  await page.getByRole("option", { name: "View" }).click();
  await expect(page.getByText("Access saved")).toBeVisible();
  expect(await levels()).toEqual(["view"]);
  await expectNoSidewaysScroll(page);

  // The same setting, on the project's People tab.
  await page.goto(`/projects/${projectId}/people`);
  const here = page.getByRole("table", { name: "Access to this project" }).getByRole("row").filter({ hasText: email });
  await expect(here.getByLabel(label)).toHaveText("View");
  await here.getByLabel(label).click();
  await page.getByRole("option", { name: "Edit" }).click();
  await expect(page.getByText("Access saved")).toBeVisible();
  expect(await levels()).toEqual(["manage"]);
  await expectNoSidewaysScroll(page);

  await signInAs(context, admin);
  await page.goto(`/projects/${projectId}/settings`);
  await expect(page.getByRole("button", { name: "Save project" })).toBeVisible();
  for (const heading of ["Access", "Archive this project"]) {
    await expect(page.getByRole("heading", { name: heading, exact: true })).toHaveCount(0);
  }
  await expect((await openMenu(page)).getByRole("link", { name: "Managers" })).toHaveCount(0);

  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/managers/access");
  await row.getByLabel(label).click();
  await page.getByRole("option", { name: "None" }).click();
  await expect(page.getByText("Access saved")).toBeVisible();
  expect(await levels()).toEqual([]);
  await row.getByRole("button", { name: /Edit all current projects/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Give access" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(await levels()).toEqual(["manage"]);
  await page.goto("/managers/audit?action=access.changed");
  await expect(page.getByRole("table", { name: "Audit log" }).getByRole("rowheader").first()).toContainText("View changed to Edit");
  await sql("delete from public.projects where name like 'Old %'");
});
