import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createUserWithRole, createAuthUser, ensureSuperAdmin, uniqueEmail } from "../helpers/supabase";

// Other runs share the database, so each name is new.
const named = (first: string) => `${first} ${Math.random().toString(36).slice(2, 7)}`;
const teamLine = (project: string) => `Your team's blockers and history are in ${project} → Work`;
const note = "Work items you asked for or were asked to do. Blockers are the whole team's.";

async function makeTeam() {
  const name = named("Board");
  const project = await addProjectRow(name);
  const join = async (person: string) => {
    const email = uniqueEmail("split");
    await addEmployeeRow(project, person, { email, start: "2026-01-01" });
    return createAuthUser(email);
  };
  const asker = await join(named("Asha Example"));
  const doer = await join(named("Dev Example"));
  const lead = await join(named("Lena Example"));
  await giveAccess(lead, project, "view");
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, project);
  return { name, project, asker, doer, lead, manager };
}

const tabsOf = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "My work" }).getByRole("link");

test("an employee's My work is what involves them, and points to the team's board", async ({ page, context }) => {
  const { name, asker } = await makeTeam();
  await signInAs(context, asker);
  await page.goto("/work");
  await expect(tabsOf(page)).toHaveText([/^Asked of me/, /^I asked/, "My to-dos"]);
  await expect(page.getByText(teamLine(name))).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: `${name} → Work` }).click();
  await expect(page).toHaveURL("/my/project/work");
  await expect(page.getByRole("heading", { name: /^Blockers/ })).toBeVisible();

  // The old Blockers tab opens the team's blockers.
  await page.goto("/work?tab=blockers");
  await expect(page).toHaveURL("/my/project/work#blockers");
  await expect(page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Work" })).toHaveAttribute("aria-current", "page");
});

test("managers and the Owner keep Blockers on My work", async ({ page, context }) => {
  const { manager } = await makeTeam();
  for (const who of [manager, await ensureSuperAdmin()]) {
    await signInAs(context, who);
    await page.goto("/work");
    await expect(tabsOf(page)).toHaveText([/^Asked of me/, /^I asked/, /^Blockers/, "My to-dos"]);
    await expect(page.getByText(/^Your team's blockers and history are in/)).toHaveCount(0);
    await page.goto("/work?tab=blockers");
    await expect(page).toHaveURL("/work?tab=blockers");
    await expect(page.getByRole("heading", { name: "Open blockers in my projects" })).toBeVisible();
  }
});

test("the project's Work tab explains itself to an employee, not to a tech lead", async ({ page, context }) => {
  const { asker, lead } = await makeTeam();
  await signInAs(context, asker);
  await page.goto("/my/project/work");
  await expect(page.getByText(note)).toBeVisible();
  await expect(page.getByRole("link", { name: "My work", exact: true }).last()).toHaveAttribute("href", "/work");

  await signInAs(context, lead);
  await page.goto("/my/project/work");
  await expect(page.getByRole("heading", { name: /^Overdue/ })).toBeVisible();
  await expect(page.getByText(note)).toHaveCount(0);
});

test("links to a blocker from the bell and Catch-up open the project's Work tab at Blockers", async ({ page, context }) => {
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
  // The blocker's own page leads back to the team's board.
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Work" })).toHaveAttribute("href", "/my/project/work#blockers");
  const address = page.url();

  // Someone else takes it and finishes, which resolves it.
  await signInAs(context, doer);
  await page.goto(address);
  await page.getByRole("button", { name: "I'm on it" }).click();
  await page.getByRole("button", { name: "Mark done" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByText("Marked done")).toBeVisible();

  await signInAs(context, asker, crypto.randomUUID());
  await page.goto("/time");
  const panel = page.getByRole("dialog", { name: "Needs your attention" });
  if (!(await panel.isVisible())) await page.getByRole("button", { name: /^Needs your attention/ }).click();
  const news = panel.getByRole("region", { name: "New for you" }).getByRole("link", { name: new RegExp(what) });
  await expect(news).toHaveAttribute("href", "/my/project/work#blockers");
  await news.click();
  await expect(page).toHaveURL("/my/project/work#blockers");
  await expect(page.getByRole("table", { name: "Resolved blockers" })).toContainText(what);

  await page.goto("/catch-up");
  const since = page.getByRole("region", { name: "Since you last looked" }).getByRole("link", { name: new RegExp(what) }).first();
  await expect(since).toHaveAttribute("href", "/my/project/work#blockers");
  await since.click();
  await expect(page).toHaveURL("/my/project/work#blockers");
});
