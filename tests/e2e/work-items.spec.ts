import { expect, test } from "@playwright/test";
import { addDays, todayIn } from "@/lib/dates";
import { choose, expectNoSidewaysScroll, openFromMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/supabase";

// Other runs share the database, so each name is new.
const named = (first: string) => `${first} Example ${Math.random().toString(36).slice(2, 7)}`;

async function makeTeam() {
  const projectName = named("Work");
  const project = await addProjectRow(projectName);
  const join = async (name: string) => {
    const email = uniqueEmail("work");
    await addEmployeeRow(project, name, { email, start: "2026-01-01" });
    return createAuthUser(email);
  };
  const names = { asker: named("Priya"), doer: named("Omar"), project: projectName };
  const asker = await join(names.asker);
  const doer = await join(names.doer);
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, project);
  return { project, asker, doer, manager, names };
}

test("ask, finish, and see it on Home and the project's Work tab", async ({ page, context }) => {
  const { project, asker, doer, manager, names } = await makeTeam();
  const title = named("Send the venue list");

  await signInAs(context, asker);
  await page.goto("/");
  await openFromMenu(page, names.project);
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Work" }).click();
  await page.getByRole("button", { name: "New work item" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What are you asking for?").fill(title);
  await choose(page, "Assigned to", names.doer);
  // Two working days from today, Monday to Friday.
  await expect(dialog.getByLabel("Due date")).not.toHaveValue("");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("Work item sent")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await signInAs(context, doer);
  // Catch-up's old address opens Home: the item is under Needs you, and its news under Since you last looked.
  await page.goto("/catch-up");
  await expect(page).toHaveURL("/#since");
  await expect(page.getByRole("region", { name: "Needs you" })).toContainText(title);
  await expect(page.getByRole("region", { name: "Since you last looked" }).getByRole("link", { name: `${names.asker} asked ${names.doer}: ${title}` })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("region", { name: "Since you last looked" }).getByRole("link", { name: `${names.asker} asked ${names.doer}: ${title}` }).click();
  await page.getByRole("button", { name: "Mark done" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByText("Marked done")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "changed it to done" })).toBeVisible();

  // Overdue is worked out when the page is read.
  const late = named("Late report");
  await sql(
    "insert into public.work_items (project_id, title, created_by, assignee_id, due_on) values ($1, $2, $3, $4, $5)",
    [project, late, asker, doer, addDays(todayIn("Asia/Kolkata"), -3)],
  );
  await signInAs(context, manager);
  await page.goto(`/projects/${project}/work`);
  await expect(page.getByRole("table", { name: "Overdue work items" })).toContainText("Overdue by 3 days");
  await expect(page.getByRole("table", { name: "Work item history" })).toContainText(title);
  await page.goto("/work");
  await expect(page.getByRole("table", { name: "Escalated to me" })).toContainText(late);
  await expectNoSidewaysScroll(page);
});

test("a blocker resolves when the person on it finishes", async ({ page, context }) => {
  const { asker, doer } = await makeTeam();
  const what = named("Projector");

  await signInAs(context, asker);
  await page.goto("/my/project/work");
  await page.getByRole("button", { name: "Raise a blocker" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What is blocked?").fill(what);
  await dialog.getByLabel("Why?").fill("The bulb is out");
  await dialog.getByRole("button", { name: "Raise blocker" }).click();
  await expect(page.getByRole("heading", { name: what })).toBeVisible();
  const address = page.url();

  await signInAs(context, doer);
  await page.goto(address);
  await page.getByRole("button", { name: "I'm on it" }).click();
  await expect(page.getByRole("heading", { name: `Unblock: ${what}` })).toBeVisible();
  await page.getByRole("button", { name: "Mark done" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByText("Marked done")).toBeVisible();
  await page.goto(address);
  await expect(page.getByText(/^Resolved by (?!finishing)/)).toBeVisible();
  await expect(page.getByText("Resolved by finishing the linked work item")).toBeVisible();
});
