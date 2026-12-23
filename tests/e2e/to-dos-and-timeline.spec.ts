import { expect, test, type Page } from "@playwright/test";
import { addDays, todayIn } from "@/lib/dates";
import { choose, expectNoSidewaysScroll, openFromMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, addScheduleRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

const zone = "Asia/Kolkata";
const today = todayIn(zone);

async function makeTeam() {
  const project = await addProjectRow("Planned");
  const other = await addProjectRow("Elsewhere");
  const [{ name }] = await sql<{ name: string }>("select name from public.projects where id = $1", [project]);
  const join = async (person: string, on = project) => {
    const email = uniqueEmail("plan");
    await addEmployeeRow(on, person, { email, start: "2026-01-01" });
    return createAuthUser(email);
  };
  const people = {
    self: await join("Mala Example"),
    teammate: await join("Nikhil Example"),
    outsider: await join("Ojas Example", other),
    lead: await join("Lina Example"),
    viewer: await createUserWithRole("admin"),
    editor: await createUserWithRole("admin"),
    owner: await ensureSuperAdmin(),
  };
  await giveAccess(people.lead, project, "view");
  await giveAccess(people.viewer, project, "view");
  await giveAccess(people.editor, project);
  return { project, name, people };
}
const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test("adds, edits, finishes and deletes to-dos on a phone", async ({ page, context }) => {
  const { name, people } = await makeTeam();
  await signInAs(context, people.self);
  await page.goto("/");
  await openFromMenu(page, "My to-dos");
  await expect(page).toHaveURL("/to-dos");
  await expect(page.getByText("Nothing to do yet.")).toBeVisible();
  const add = async (title: string, due?: string) => {
    await page.getByLabel("New to-do").fill(title);
    if (due) await page.getByLabel("Due (optional)").fill(due);
    await page.getByRole("button", { name: "Add to-do" }).click();
    await expect(page.getByRole("checkbox", { name: new RegExp(title) })).toBeVisible();
    // Ready for the next one.
    await expect(page.getByLabel("New to-do")).toHaveValue("");
  };
  await add("Return the keys", addDays(today, -1));
  await add("Print the maps", today);
  await add("Order new signs", addDays(today, 5));
  await add("Tidy the shed");
  for (const [heading, title] of [["Overdue", "Return the keys"], ["Today", "Print the maps"], ["Upcoming", "Order new signs"], ["No date", "Tidy the shed"]]) {
    await expect(group(page, heading)).toContainText(title);
  }
  await expectNoSidewaysScroll(page);

  await page.getByRole("button", { name: "Edit Tidy the shed" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit to-do" });
  await dialog.getByLabel("Notes (optional)").fill("Start with the shelves");
  await choose(page, "Project (optional)", name);
  await dialog.getByRole("button", { name: "Save to-do" }).click();
  await expect(dialog).toBeHidden();
  await expect(group(page, "No date")).toContainText("Start with the shelves");
  await expect(group(page, "No date")).toContainText(name);

  await page.getByRole("checkbox", { name: /Print the maps/ }).click();
  await expect(group(page, "Done")).toContainText("Print the maps");
  await page.getByRole("button", { name: "Delete Return the keys" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete to-do" }).click();
  await expect(page.getByText("Return the keys")).toHaveCount(0);
});

test("each sharing choice shows a to-do to the right people, on their pages too", async ({ page, context }) => {
  test.setTimeout(120_000);
  const { people } = await makeTeam();
  const title = `Check the gate ${Date.now()}`;
  await sql("insert into public.to_dos (profile_id, title, due_on) values ($1, $2, $3)", [people.self, title, today]);
  const others = ["teammate", "outsider", "lead", "viewer", "editor", "owner"] as const;
  const seenBy = async () => {
    const seen: string[] = [];
    for (const who of others) {
      await signInAs(context, people[who]);
      // Employees have My to-dos on its own; managers and the Owner have it in My work. The old timeline opens Team day.
      await page.goto("/to-dos/shared");
      const employee = ["teammate", "outsider", "lead"].includes(who);
      await expect(page).toHaveURL(employee ? /\/to-dos\/shared$/ : /\/work\?tab=to-dos&view=shared$/);
      await expect(page.getByRole("heading", { name: employee ? "My to-dos" : "My work", level: 1 })).toBeVisible();
      const listed = (await page.getByRole("row", { name: title }).count()) > 0;
      await page.goto(`/timeline?date=${today}`);
      await expect(page).toHaveURL(new RegExp(`/calendar\\?view=team&date=${today}$`));
      await expect(page.getByRole("heading", { name: "Calendar" })).toBeVisible();
      expect((await page.getByRole("button", { name: title }).count()) > 0).toBe(listed);
      if (listed) seen.push(who);
    }
    return seen;
  };
  const share = async (option: string, person?: string) => {
    await signInAs(context, people.self);
    await page.goto("/to-dos");
    await page.getByRole("button", { name: "Sharing", exact: true }).click();
    await choose(page, "Who can see it", option);
    const dialog = page.getByRole("dialog");
    if (person) await dialog.getByRole("checkbox", { name: person }).first().click();
    await dialog.getByRole("button", { name: "Save sharing" }).click();
    await expect(dialog).toBeHidden();
  };
  expect(await seenBy()).toEqual([]);
  await share("My project team");
  expect(await seenBy()).toEqual(["teammate", "lead", "viewer", "editor", "owner"]);
  await share("Everyone at Nasken");
  expect(await seenBy()).toEqual([...others]);
  // One item's own setting wins over the usual one.
  await signInAs(context, people.self);
  await page.goto("/to-dos");
  await page.getByRole("button", { name: `Edit ${title}` }).click();
  await choose(page, "Who can see it", "Only me");
  await page.getByRole("button", { name: "Save to-do" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await seenBy()).toEqual([]);

  await context.clearCookies();
  await page.goto("/timeline");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("the timeline shows lanes, opens items and filters them", async ({ page, context }) => {
  const { project, name, people } = await makeTeam();
  await addScheduleRow(project, "2026-01-01", [1, 2, 3, 4, 5, 6, 7], "10:00");
  const day = addDays(today, -1);
  const [{ id: label }] = await sql<{ id: string }>("insert into public.time_labels (profile_id, name) values ($1, 'Secret label') returning id", [people.teammate]);
  await sql(
    `insert into public.time_entries (profile_id, shift_id, kind, label_id, started_at, ended_at, sharing, note)
     values ($1, gen_random_uuid(), 'work', $2, $3::timestamp at time zone $4, $3::timestamp at time zone $4 + interval '2 hours', 'team', 'Called the council')`,
    [people.teammate, label, `${day} 11:00`, zone],
  );
  await sql("insert into public.to_dos (profile_id, title, due_on) values ($1, 'Print the maps', $2)", [people.self, day]);
  await signInAs(context, people.self);
  await page.goto("/");
  // An employee's calendar is a tab of their project.
  await page.goto("/my/project");
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Calendar" }).click();
  await page.getByRole("link", { name: "Team day" }).click();
  await expect(page.getByText(/Times are in Kolkata time/)).toBeVisible();
  await page.getByRole("link", { name: "The day before" }).click();
  const lanes = page.getByRole("region", { name: "Day" });
  // Other tests share this database, and some of their people share time with everyone, so only these two lanes are certain.
  await expect(lanes.getByRole("heading").first()).toHaveText("Me");
  await expect(lanes.getByRole("heading").filter({ hasText: "Nikhil Example" })).toHaveCount(1);
  await expect(lanes.getByRole("region", { name: "Me" }).getByRole("button", { name: `${name} meeting` })).toBeVisible();
  await expectNoSidewaysScroll(page);

  await lanes.getByRole("button", { name: /^Working/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Nikhil Example");
  await expect(dialog).toContainText("Called the council");
  await expect(dialog).toContainText("11:00 am – 1:00 pm");
  await expect(page.getByText("Secret label")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();

  await choose(page, "Kind", "To-dos");
  await expect(lanes.getByRole("button", { name: /Print the maps/ })).toBeVisible();
  await expect(lanes.getByRole("button", { name: /meeting/ })).toHaveCount(0);
  await choose(page, "Kind", "Everything");
  await expect(lanes.getByRole("button", { name: `${name} meeting` })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await choose(page, "Person", "Nikhil Example");
  await expect(lanes.getByRole("heading")).toHaveText([/Nikhil Example/]);
});
