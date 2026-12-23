import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess, tick } from "../helpers/project-data";
import { createAuthUser, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

test("the owner lets a tech lead view another project, where they see names only and change nothing", async ({ page, context, browser }) => {
  // The access table has a column for every open project.
  await sql("update public.projects set archived = true where not archived");
  const stamp = Date.now();
  const ownName = `Own ${stamp}`;
  const otherName = `Viewed ${stamp}`;
  const own = await addProjectRow(ownName);
  const other = await addProjectRow(otherName);
  const leadEmail = uniqueEmail("viewing-lead");
  await addEmployeeRow(own, "Lee Example", { email: leadEmail });
  const lead = await createAuthUser(leadEmail);
  await giveAccess(lead, own, "view");
  const personEmail = uniqueEmail("private-person");
  const person = await addEmployeeRow(other, "Pia Example", { email: personEmail, code: `PX-${stamp}` });
  await tick(await addMeetingRow(other, "2026-12-01"), person);
  const [{ id: report }] = await sql<{ id: string }>(
    `insert into public.weekly_reports (employee_id, week_start, done, status, submitted_at, due_on, late)
     values ($1, '2026-11-30', 'Fixed the gate', 'submitted', now(), '2026-12-07', false) returning id`,
    [person],
  );

  // The Owner gives View; Edit isn't offered.
  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/managers/access");
  const cell = page.getByLabel(new RegExp(`^(Lee Example|${leadEmail}), ${otherName}$`));
  await cell.click();
  await expect(page.getByRole("option")).toHaveText(["None", "View"]);
  await page.getByRole("option", { name: "View", exact: true }).click();
  await expect(page.getByText("Access saved").first()).toBeVisible();
  expect(await sql("select level::text from public.project_access where profile_id = $1 and project_id = $2", [lead, other])).toEqual([{ level: "view" }]);

  // The tech lead, in a new session.
  const leadContext = await browser.newContext();
  const leadPage = await leadContext.newPage();
  await signInAs(leadContext, lead);
  await leadPage.goto("/");
  const menu = await openMenu(leadPage);
  await expect(menu.getByRole("link", { name: "Manage project" })).toHaveCount(0);
  // The projects they may view hang under their own project's item, marked View only.
  const viewed = menu.getByRole("list", { name: "Other projects you can view" }).getByRole("link");
  await expect(viewed).toHaveText([`${otherName}View only`]);
  await expect(viewed).toHaveAttribute("href", `/projects/${other}`);
  await leadPage.keyboard.press("Escape");
  await leadPage.goto("/projects");
  const rows = leadPage.getByRole("table", { name: "Projects" }).getByRole("row");
  await expect(rows.nth(1)).toContainText(ownName);
  await expect(rows.nth(1)).toContainText("Tech lead");
  await expect(rows.nth(2)).toContainText(otherName);
  await expect(rows.nth(2)).toContainText("View only");

  await leadPage.goto(`/projects/${other}`);
  await expect(leadPage.getByRole("heading", { level: 1, name: otherName })).toBeVisible();
  await expect(leadPage.locator("#content").getByText("View only", { exact: true })).toBeVisible();
  const tabs = leadPage.getByRole("navigation", { name: "Project pages" }).getByRole("link");
  await expect(tabs).toHaveText(["Overview", "Meetings", "People", "Reports", "Files"]);
  await expect(leadPage.getByRole("button", { name: /Start/ })).toHaveCount(0);
  await expectNoSidewaysScroll(leadPage);

  await leadPage.goto(`/projects/${other}/people`);
  await expect(leadPage.getByText("Pia Example").first()).toBeVisible();
  await expect(leadPage.getByRole("link", { name: "Pia Example" })).toHaveCount(0);
  await expect(leadPage.getByText(personEmail)).toHaveCount(0);
  await expect(leadPage.getByText(`PX-${stamp}`)).toHaveCount(0);
  await expect(leadPage.getByRole("link", { name: /Add employee|Add many/ })).toHaveCount(0);

  await leadPage.goto(`/reports/weekly/${report}`);
  await expect(leadPage.getByRole("heading", { level: 1, name: "Pia Example" })).toBeVisible();
  await expect(leadPage.getByText("Fixed the gate")).toBeVisible();
  await expect(leadPage.getByRole("button", { name: /Reopen/ })).toHaveCount(0);

  await leadPage.goto(`/projects/${other}/work`);
  await expect(leadPage.getByRole("heading", { level: 1, name: "Not found" })).toBeVisible();
  await leadPage.goto(`/projects/${other}/settings`);
  await expect(leadPage.getByRole("button", { name: /Save|Archive project/ })).toHaveCount(0);
  await leadContext.close();
});
