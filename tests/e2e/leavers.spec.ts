import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { addDays, formatDay, todayIn } from "@/lib/dates";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess, tick } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

const yesterday = addDays(todayIn("Asia/Kolkata"), -1);
// Other runs leave people in the same database, so each name is new.
const named = (first: string) => `${first} Example ${Math.random().toString(36).slice(2, 7)}`;

/** Someone with a little history: one meeting they attended. */
async function makePerson(name: string) {
  const project = await addProjectRow("Leaving");
  const email = uniqueEmail("leaver");
  const id = await addEmployeeRow(project, name, { email, start: "2026-01-05" });
  await tick(await addMeetingRow(project, "2026-02-02"), id);
  return { project, id, account: await createAuthUser(email) };
}

async function markAsLeft(page: Page, name: string, lastDay: string, note = "") {
  await page.getByRole("button", { name: `Mark ${name} as left` }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Last working day").fill(lastDay);
  if (note) await dialog.getByLabel("Private note (optional)").fill(note);
  await dialog.getByRole("button", { name: "Mark as left" }).click();
  await expect(page.getByText("Marked as left")).toBeVisible();
  await expect(dialog).toBeHidden();
}

async function expectAccessEnded(context: BrowserContext, page: Page, account: string, lastDay: string) {
  await signInAs(context, account);
  await page.goto("/");
  await expect(page).toHaveURL(/\/access-ended$/);
  await expect(page.getByText(`Your access ended on ${formatDay(lastDay)}.`)).toBeVisible();
  // Every other page sends them back.
  await page.goto("/my/attendance");
  await expect(page).toHaveURL(/\/access-ended$/);
}

test("a manager marks someone as left, still sees their history, and restores them", async ({ page, context }) => {
  const ines = named("Ines");
  const person = await makePerson(ines);
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, person.project, "manage");

  await signInAs(context, manager);
  await page.goto(`/employees/${person.id}`);
  await markAsLeft(page, ines, yesterday, "Moving to another city");
  await expect(page.getByRole("heading", { name: "Left" })).toBeVisible();
  await expect(page.getByText("Private note: Moving to another city")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await expectAccessEnded(context, page, person.account, yesterday);

  // History stays for managers: the summary and the Archived list.
  await signInAs(context, manager);
  await page.goto(`/employees/${person.id}`);
  await page.getByRole("link", { name: "Leaver summary" }).click();
  await expect(page.getByRole("heading", { name: `Leaver summary: ${ines}` })).toBeVisible();
  const projects = page.getByRole("table", { name: "Projects and attendance" });
  await expect(projects.getByRole("row", { name: /Leaving/ })).toContainText("100");
  await expectNoSidewaysScroll(page);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV files (zip)" }).click();
  expect((await download).suggestedFilename()).toBe(`leaver-summary-${ines.replaceAll(" ", "-")}.zip`);

  await page.goto("/employees?show=archived");
  await page.getByLabel("Search").fill(ines);
  await expect(page.getByRole("row", { name: new RegExp(ines) })).toContainText(formatDay(yesterday));

  await page.goto(`/employees/${person.id}`);
  await page.getByRole("button", { name: `Restore ${ines}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText(`${ines} restored`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Left" })).toHaveCount(0);

  await signInAs(context, person.account);
  await page.goto("/");
  await expect(page).not.toHaveURL(/\/access-ended$/);
});

test("the owner can't delete someone with history, and erases a former employee's details", async ({ page, context }) => {
  const joel = named("Joel");
  const person = await makePerson(joel);
  const owner = await ensureSuperAdmin();
  await signInAs(context, owner);

  await page.goto(`/employees/${person.id}`);
  const deleting = page.getByRole("region", { name: "Delete permanently" });
  await expect(deleting).toContainText("Delete is only for records added by mistake");
  await expect(deleting.getByRole("button", { name: "Delete permanently" })).toHaveCount(0);
  await markAsLeft(page, joel, yesterday);

  // What the daily job does after the last day.
  await sql("select public.finish_leavers()");
  await page.goto(`/employees/${person.id}/summary`);
  const erasing = page.getByRole("region", { name: "Erase personal details now" });
  await erasing.getByLabel(`Type “${joel}” to confirm`).fill(joel);
  await erasing.getByRole("button", { name: "Erase personal details" }).click();
  await expect(page.getByRole("heading", { name: /^Leaver summary: Former employee #\d+$/ })).toBeVisible();
  await expect(page.getByText(joel)).toHaveCount(0);
  // The counts stay.
  await expect(page.getByRole("table", { name: "Projects and attendance" })).toContainText("100");

  // A record added by mistake can still be deleted.
  const mistake = await addEmployeeRow(person.project, named("Kian"), { start: "2026-12-01" });
  await page.goto(`/employees/${mistake}`);
  await expect(page.getByRole("region", { name: "Delete permanently" }).getByRole("button", { name: "Delete permanently" })).toBeVisible();
});

test("the owner marks a manager as left and restores them", async ({ page, context }) => {
  const lena = named("Lena");
  const manager = await createUserWithRole("admin");
  await sql("update public.profiles set full_name = $2, created_at = '2026-01-01' where id = $1", [manager, lena]);
  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/managers?tab=current");
  await markAsLeft(page, lena, yesterday);

  await expectAccessEnded(context, page, manager, yesterday);

  await signInAs(context, await ensureSuperAdmin());
  await page.goto("/managers?tab=left");
  await expect(page.getByRole("row", { name: new RegExp(lena) })).toContainText(`Left on ${formatDay(yesterday)}`);
  await page.getByRole("button", { name: `Restore ${lena}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText(`${lena} restored`)).toBeVisible();
  await page.goto("/managers?tab=current");
  await expect(page.getByRole("row", { name: new RegExp(lena) })).toBeVisible();
});
