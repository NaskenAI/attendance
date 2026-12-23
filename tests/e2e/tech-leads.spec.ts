import { expect, test } from "@playwright/test";
import { choose, expectNoSidewaysScroll, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess, tick, uniqueCode } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, ensureSuperAdmin, roleOf, sql, uniqueEmail } from "../helpers/database";

const levelOf = async (id: string) =>
  (await sql("select level::text from public.project_access where profile_id = $1", [id])).map(({ level }) => level);

async function addPerson(projectId: string, name: string) {
  const email = uniqueEmail("person");
  const employeeId = await addEmployeeRow(projectId, name, { email });
  return { email, employeeId, id: await createAuthUser(email) };
}

async function addReport(employeeId: string) {
  const [{ id }] = await sql<{ id: string }>(
    `insert into public.weekly_reports (employee_id, week_start, done, status, submitted_at, due_on, late)
     values ($1, '2026-11-30', 'Fixed the gate', 'submitted', now(), '2026-12-07', false) returning id`,
    [employeeId],
  );
  return id;
}

test("the owner turns a manager into an employee and back", async ({ page, context }) => {
  await sql("update public.projects set archived = true where not archived");
  const name = `Survey ${Date.now()}`;
  const projectId = await addProjectRow(name);
  const admin = await createUserWithRole("admin");
  await giveAccess(admin, projectId);
  await sql("update public.profiles set full_name = 'Kiran Example' where id = $1", [admin]);
  const [{ email }] = await sql<{ email: string }>("select email from public.profiles where id = $1", [admin]);

  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/managers?tab=current");
  const row = page.getByRole("row").filter({ hasText: email });
  await row.getByRole("button", { name: "Make employee" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`${email} stops being a manager straight away. They lose Edit on ${name}.`);
  await dialog.getByRole("button", { name: "Make employee" }).click();
  await expect(dialog.getByText("Choose a project", { exact: true }).last()).toBeVisible();
  expect(await roleOf(admin)).toBe("admin");
  await choose(page, "Project", name);
  await dialog.getByLabel("Employee ID (optional)").fill(uniqueCode());
  await choose(page, "Tech lead", "View");
  await dialog.getByRole("button", { name: "Make employee" }).click();
  await expect(page.getByText("Kiran Example is now an employee")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(await roleOf(admin)).toBe("employee");
  expect(await levelOf(admin)).toEqual(["view"]);
  await expectNoSidewaysScroll(page);

  await page.goto(`/projects/${projectId}/people`);
  await page.getByRole("link", { name: "Kiran Example" }).click();
  await page.getByRole("button", { name: "Make manager" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Their employee record is archived, so their attendance and reports are kept.");
  await confirm.getByRole("button", { name: "Make manager" }).click();
  await expect(page.getByRole("heading", { name: "Kiran Example (archived)" })).toBeVisible();
  expect(await roleOf(admin)).toBe("admin");
  expect(await levelOf(admin)).toEqual([]);

  await signInAs(context, admin);
  await page.goto("/");
  await expect(page.getByText("You don't have access to any projects yet.")).toBeVisible();
});

test("the owner sets a tech lead on the People tab", async ({ page, context }) => {
  await sql("update public.projects set archived = true where not archived");
  const name = `Led ${Date.now()}`;
  const projectId = await addProjectRow(name);
  const elsewhere = `Elsewhere ${Date.now()}`;
  await addProjectRow(elsewhere);
  const lead = await addPerson(projectId, "Lee Example");
  await addEmployeeRow(projectId, "Never Signed-In");

  await signInAs(context, await ensureSuperAdmin());
  await page.goto(`/projects/${projectId}/people`);
  await expect(page.getByRole("row").filter({ hasText: "Never Signed-In" })).toContainText("Not signed in yet");
  await page.getByLabel("Tech lead: Lee Example").click();
  await page.getByRole("option", { name: "Edit" }).click();
  await expect(page.getByText("Access saved")).toBeVisible();
  expect(await levelOf(lead.id)).toEqual(["manage"]);
  await expectNoSidewaysScroll(page);

  // With the admins: their own project at its level, and the others at None or View only.
  await page.goto("/managers/access");
  const row = page.getByRole("row").filter({ hasText: lead.email });
  await expect(row).toContainText("Tech lead");
  await expect(row.getByRole("combobox")).toHaveCount(2);
  await expect(row.getByLabel(`Lee Example, ${name}`)).toHaveText("Edit");
  await expect(row.getByLabel(`Lee Example, ${elsewhere}`)).toHaveText("None");
  await expect(row.getByRole("button", { name: /Edit all/ })).toHaveCount(0);

  const manager = await createUserWithRole("admin");
  await giveAccess(manager, projectId);
  await signInAs(context, manager);
  await page.goto(`/projects/${projectId}/people`);
  await expect(page.getByText("Lee Example")).toBeVisible();
  await expect(page.getByLabel("Tech lead: Lee Example")).toHaveCount(0);
});

test("a tech lead keeps their own pages, manages their project, and never acts on themselves", async ({ page, context }) => {
  const ledName = `Led ${Date.now()}`;
  const projectId = await addProjectRow(ledName);
  const theirs = await addProjectRow(`Theirs ${Date.now()}`);
  const lead = await addPerson(projectId, "Lee Example");
  const mate = await addPerson(projectId, "Mia Example");
  await giveAccess(lead.id, projectId);
  const meetingId = await addMeetingRow(projectId, "2026-12-01");
  const [ownReport, otherReport] = [await addReport(lead.employeeId), await addReport(mate.employeeId)];
  await signInAs(context, lead.id);

  await page.goto("/");
  const menu = await openMenu(page);
  // No separate item to run the project: their project's item holds the extra tabs.
  await expect(menu.getByRole("link")).toHaveText(["Home", ledName, "My to-dos", "My time", "Knowledge"]);
  await expect(menu.getByRole("link", { name: ledName })).toHaveAttribute("href", "/my/project");
  await menu.getByRole("link", { name: ledName }).click();
  const tabs = page.getByRole("navigation", { name: "Project pages" }).getByRole("link");
  await expect(tabs).toContainText(["Overview", "Work", "Reviews", "Weekly reports", "Files", "Calendar", "Meetings", "People", "Project reports", "Settings"]);
  await tabs.getByText("People", { exact: true }).click();
  await expect(page).toHaveURL(`/projects/${projectId}/people`);
  // The same tabs on their project's own pages, so they can go back.
  await expect(tabs.first()).toHaveText("Overview");
  await expect(tabs.first()).toHaveAttribute("href", "/my/project");
  await page.goto("/");
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My attendance" })).toBeVisible();

  await page.goto(`/meetings/${meetingId}`);
  await expect(page.getByRole("checkbox", { name: /Lee/ })).toBeDisabled();
  await expect(page.getByText("This is you. Only a manager can mark you.")).toBeVisible();
  await page.getByRole("button", { name: "Mark everyone attended" }).click();
  await expect(page.getByRole("button", { name: "Everyone else attended" })).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: /Mia/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /Lee/ })).not.toBeChecked();
  await expect(page.getByText("Only a manager can delete a meeting you were expected at.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete meeting" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  const own = await page.request.post(`/meetings/${meetingId}/attendance`, { data: { employee_id: lead.employeeId, attended: true } });
  expect(own.ok()).toBe(false);
  expect(await sql("select employee_id from public.attendance where meeting_id = $1", [meetingId])).toEqual([{ employee_id: mate.employeeId }]);

  await page.goto(`/reports/weekly/${ownReport}`);
  await expect(page.getByText("This is your own report. Only a manager can reopen it.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Reopen/ })).toHaveCount(0);
  await page.goto(`/reports/weekly/${otherReport}`);
  await expect(page.getByRole("button", { name: /Reopen/ })).toBeVisible();

  await page.goto(`/employees/${lead.employeeId}`);
  await expect(page.getByText("This is your own record. Only a manager can change it.")).toBeVisible();
  // Nothing that acts on the record: the bell and the ⓘ hints are on every page.
  const actions = page.getByRole("main").getByRole("button").filter({ hasNotText: /^Help for / }).and(page.locator(':not([aria-label^="Needs your attention"])'));
  await expect(actions).toHaveCount(0);

  await page.goto(`/employees/${mate.employeeId}`);
  await expect(page.getByLabel("Email (optional)")).not.toBeEditable();
  for (const name of ["Archive employee", "Delete permanently", "Make manager"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await page.getByLabel("Phone (optional)").fill("12345");
  await page.getByRole("button", { name: "Save employee" }).click();
  await expect(page.getByText("Employee saved")).toBeVisible();
  expect(await roleOf(mate.id)).toBe("employee");

  for (const path of [`/projects/${theirs}`, `/projects/${theirs}/people`, `/projects/${theirs}/settings`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Not found" }), path).toBeVisible();
  }
  for (const path of ["/managers", "/managers/access", "/managers/requests", "/projects/new"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL("/");
  }
});

test("a tech lead with View changes nothing", async ({ page, context }) => {
  const projectId = await addProjectRow(`Seen ${Date.now()}`);
  const lead = await addPerson(projectId, "Lee Example");
  const mate = await addEmployeeRow(projectId, "Mia Example");
  await giveAccess(lead.id, projectId, "view");
  const meetingId = await addMeetingRow(projectId, "2026-12-01");
  await tick(meetingId, mate);
  await signInAs(context, lead.id);
  await page.goto(`/meetings/${meetingId}`);
  for (const box of await page.getByRole("checkbox").all()) await expect(box).toBeDisabled();
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await page.goto(`/projects/${projectId}/settings`);
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
});
