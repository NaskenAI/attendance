import { expect, test, type Page } from "@playwright/test";
import { addDays, todayIn } from "@/lib/dates";
import { expectNoSidewaysScroll, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createUserWithRole, createAuthUser, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

// Other runs share the database, so each name is new.
const named = (first: string) => `${first} ${Math.random().toString(36).slice(2, 7)}`;
// Projects keep India time unless set otherwise, and overdue is worked out in it.
const today = todayIn("Asia/Kolkata");

async function makeTeam() {
  const name = named("Board");
  const project = await addProjectRow(name);
  const join = async (person: string) => {
    const email = uniqueEmail("work");
    await addEmployeeRow(project, person, { email, start: "2026-01-01" });
    return createAuthUser(email);
  };
  const asker = await join(named("Asha Example"));
  const doer = await join(named("Dev Example"));
  const other = await join(named("Ojas Example"));
  const lead = await join(named("Lena Example"));
  // A tech lead with Edit sees everyone's items; with View, only their own.
  await giveAccess(lead, project, "manage");
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, project);
  return { name, project, asker, doer, other, lead, manager };
}

/** An open item, asked by one person of another, due some days from today (negative: overdue). */
const ask = async (project: string, by: string, of: string, title: string, due: number) =>
  (await sql<{ id: string }>(
    "insert into public.work_items (project_id, title, created_by, assignee_id, due_on) values ($1, $2, $3, $4, $5) returning id",
    [project, title, by, of, addDays(today, due)],
  ))[0].id;

const sections = /^(Waiting on me|I asked|Team's open items|Blockers|Resolved|History) \(\d+\)$/;
const sectionsOf = (page: Page) => page.getByRole("heading", { level: 2, name: sections });
const myWorkTabs = (page: Page) => page.getByRole("navigation", { name: "My work" }).getByRole("link");

test("an employee's left panel has exactly five items, with My to-dos instead of My work", async ({ page, context }) => {
  const { name, asker } = await makeTeam();
  await signInAs(context, asker);
  await page.goto("/");
  const menu = await openMenu(page);
  await expect(menu.getByRole("link")).toHaveText(["Home", name, "My to-dos", "My time", "Knowledge"]);
  await menu.getByRole("link", { name: "My to-dos" }).click();
  await expect(page).toHaveURL("/to-dos");
  await expect(page.getByRole("heading", { name: "My to-dos", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Sharing/ })).toBeVisible();
  await page.getByRole("link", { name: "Shared with me" }).click();
  await expect(page).toHaveURL("/to-dos/shared");
});

test("each old My work address opens the right part of the Work tab, or My to-dos", async ({ page, context }) => {
  const { asker } = await makeTeam();
  await signInAs(context, asker);
  for (const [old, now] of [
    ["/work", "/my/project/work#waiting-on-me"],
    ["/work?tab=asked-of-me", "/my/project/work#waiting-on-me"],
    ["/work?tab=i-asked", "/my/project/work#i-asked"],
    ["/work?tab=blockers", "/my/project/work#blockers"],
    ["/work?tab=to-dos", "/to-dos"],
    ["/work?tab=to-dos&view=shared", "/to-dos/shared"],
  ]) {
    await page.goto(old);
    await expect(page, old).toHaveURL(now);
  }
  await page.goto("/work");
  await expect(page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Work" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#waiting-on-me")).toBeVisible();
});

test("the Work tab has the five sections in order, overdue first and marked, and a tech lead also the team's", async ({ page, context }) => {
  const { project, asker, doer, other, lead } = await makeTeam();
  const late = named("Late slides");
  const soon = named("Soon notes");
  const mine = named("My question");
  const theirs = named("Their task");
  await ask(project, doer, asker, soon, 3);
  await ask(project, doer, asker, late, -3);
  await ask(project, asker, doer, mine, 2);
  await ask(project, doer, other, theirs, -1);

  await signInAs(context, asker);
  await page.goto("/my/project/work");
  await expect(sectionsOf(page)).toHaveText(["Waiting on me (2)", "I asked (1)", "Blockers (0)", "Resolved (0)", "History (3)"]);
  const waiting = page.getByRole("table", { name: "Waiting on me" }).getByRole("row");
  await expect(waiting.nth(1)).toContainText(late);
  await expect(waiting.nth(1)).toContainText("Overdue");
  await expect(waiting.nth(2)).toContainText(soon);
  await expect(waiting.nth(2)).not.toContainText("Overdue");
  await expect(page.getByRole("table", { name: "I asked" })).toContainText(mine);
  // Still at the top: the two buttons, and no link to My work or note about it.
  await expect(page.getByRole("button", { name: "New work item" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Raise a blocker" })).toBeVisible();
  await expect(page.getByRole("link", { name: "My work", exact: true })).toHaveCount(0);
  await expect(page.getByText(/Work items you asked for/)).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  // Someone with nothing open sees the empty states.
  await signInAs(context, (await makeTeam()).asker);
  await page.goto("/my/project/work");
  await expect(page.getByText("Nobody is waiting on you.")).toBeVisible();
  await expect(page.getByText("You haven't asked anyone for anything.")).toBeVisible();

  await signInAs(context, lead);
  await page.goto("/my/project/work");
  await expect(sectionsOf(page)).toHaveText(["Waiting on me (0)", "I asked (0)", "Team's open items (4)", "Blockers (0)", "Resolved (0)", "History (4)"]);
  const team = page.getByRole("table", { name: "Team's open items" }).getByRole("row");
  await expect(team.nth(1)).toContainText(late);
  await expect(team.nth(2)).toContainText(theirs);
  await expect(team.nth(2)).toContainText("Overdue");
});

test("managers and the Owner keep My work and their Work tab as they were", async ({ page, context }) => {
  const { project, manager } = await makeTeam();
  for (const who of [manager, await ensureSuperAdmin()]) {
    await signInAs(context, who);
    await page.goto("/");
    await expect((await openMenu(page)).getByRole("link", { name: "My work" })).toHaveAttribute("href", "/work");
    await page.goto("/work");
    await expect(page.getByRole("heading", { name: "My work", level: 1 })).toBeVisible();
    await expect(myWorkTabs(page)).toHaveText([/^Asked of me/, /^I asked/, /^Blockers/, "My to-dos"]);
    await page.goto("/work?tab=blockers");
    await expect(page).toHaveURL("/work?tab=blockers");
    await expect(page.getByRole("heading", { name: "Open blockers in my projects" })).toBeVisible();
    await page.goto("/work?tab=to-dos");
    await expect(page).toHaveURL("/work?tab=to-dos");
    await page.goto("/to-dos");
    await expect(page).toHaveURL("/work?tab=to-dos");
    await page.goto(`/projects/${project}/work`);
    await expect(page.getByRole("heading", { name: /^Overdue/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Waiting on me/ })).toHaveCount(0);
  }
});

test("links from Home, the bell, an item's page and Catch-up land on the right section", async ({ page, context }) => {
  const { name, project, asker, doer } = await makeTeam();
  const late = named("Late slides");
  const item = await ask(project, doer, asker, late, -2);

  await signInAs(context, asker, crypto.randomUUID());
  await page.goto("/");
  const box = page.getByRole("link", { name: `${name} → Work` });
  await expect(box).toHaveAttribute("href", "/my/project/work#waiting-on-me");
  await box.click();
  await expect(page).toHaveURL("/my/project/work#waiting-on-me");

  // The bell opens the item itself, and its page leads back to the section it is in.
  const panel = page.getByRole("dialog", { name: "Needs your attention" });
  if (!(await panel.isVisible())) await page.getByRole("button", { name: /^Needs your attention/ }).click();
  const link = panel.getByRole("link", { name: new RegExp(late) }).first();
  await expect(link).toHaveAttribute("href", `/work/${item}`);
  await link.click();
  const back = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Work" });
  await expect(back).toHaveAttribute("href", "/my/project/work#waiting-on-me");
  await signInAs(context, doer);
  await page.goto(`/work/${item}`);
  await expect(back).toHaveAttribute("href", "/my/project/work#i-asked");

  // A blocker, from the bell and Catch-up, opens Blockers.
  const what = named("Projector");
  await page.goto("/my/project/work");
  await page.getByRole("button", { name: "Raise a blocker" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What is blocked?").fill(what);
  await dialog.getByLabel("Why?").fill("The bulb is out");
  await dialog.getByRole("button", { name: "Raise blocker" }).click();
  await expect(page.getByRole("heading", { name: what })).toBeVisible();
  await expect(back).toHaveAttribute("href", "/my/project/work#blockers");
  const address = page.url();

  await signInAs(context, asker);
  await page.goto(address);
  await page.getByRole("button", { name: "I'm on it" }).click();
  await page.getByRole("button", { name: "Mark done" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByText("Marked done")).toBeVisible();

  await signInAs(context, doer, crypto.randomUUID());
  await page.goto("/time");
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
