import { expect, test } from "@playwright/test";
import { addDays, formatDay, todayIn } from "@/lib/dates";
import { choose, expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess, tick } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/supabase";

const today = todayIn("Asia/Kolkata");

async function setUp() {
  await sql("update public.projects set archived = true where not archived");
  const stamp = Date.now();
  const [from, to] = [`Bridge ${stamp}`, `Canal ${stamp}`];
  const [fromId, toId] = [await addProjectRow(from), await addProjectRow(to)];
  const email = uniqueEmail("mover");
  const employeeId = await addEmployeeRow(fromId, "Mo Example", { email, start: addDays(today, -30) });
  const person = await createAuthUser(email);
  return { from, to, fromId, toId, employeeId, person };
}

test("a manager with both projects moves someone, who carries on signed in", async ({ page, context, browser }) => {
  const { from, to, fromId, toId, employeeId, person } = await setUp();
  await tick(await addMeetingRow(fromId, addDays(today, -3)), employeeId);
  await addMeetingRow(toId, addDays(today, -3));
  await addMeetingRow(toId, addDays(today, -1));

  // Their session starts before the move and is never renewed.
  const own = await browser.newContext();
  await signInAs(own, person);
  const mine = await own.newPage();
  await mine.goto("/my/attendance");
  await expect(mine.getByText(`The meetings in ${from} that you attended and missed.`)).toBeVisible();

  const manager = await createUserWithRole("admin");
  await giveAccess(manager, fromId);
  await giveAccess(manager, toId);
  await signInAs(context, manager);
  await page.goto(`/employees/${employeeId}`);
  await page.getByRole("button", { name: "Move to another project" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`Attendance and reports before the move date stay with ${from}`);
  await expect(dialog.getByLabel("Move date")).toHaveValue(today);
  await dialog.getByRole("button", { name: "Move employee" }).click();
  await expect(dialog.locator("#move-project-error")).toBeVisible();
  await choose(page, "Project", to);
  await dialog.getByLabel("Move date").fill(addDays(today, 2));
  await dialog.getByRole("button", { name: "Move employee" }).click();
  await expect(dialog.getByText("Choose a date from their start date up to today")).toBeVisible();
  await dialog.getByLabel("Move date").fill(addDays(today, -2));
  await expectNoSidewaysScroll(page);
  await dialog.getByRole("button", { name: "Move employee" }).click();

  await expect(page.getByText(`Mo Example moved to ${to}`)).toBeVisible();
  await expect(page.getByText(`Moved here from ${from} on ${formatDay(addDays(today, -2))}.`)).toBeVisible();
  await page.getByRole("link", { name: from }).click();
  await expect(page.getByRole("heading", { name: "Mo Example (moved)" })).toBeVisible();
  await expect(page.getByText(`Moved to ${to} on`)).toBeVisible();
  await expect(page.getByRole("button")).not.toContainText(["Restore employee"]);
  await expect(page.getByRole("button", { name: "Save employee" })).toHaveCount(0);
  await page.goto(`/projects/${fromId}/people?show=archived`);
  await expect(page.getByRole("link", { name: "Mo Example (moved)" })).toBeVisible();
  await page.goto(`/reports/employees/${employeeId}`);
  await expect(page.getByText("100% attendance")).toBeVisible();

  await mine.goto("/my/project");
  await expect(mine.getByRole("heading", { name: to, level: 1 })).toBeVisible();
  await mine.goto("/my/attendance");
  await expect(mine.getByText("50% attendance")).toBeVisible();
  const history = mine.getByRole("table", { name: "Your meeting history" });
  await expect(history.getByRole("row").filter({ hasText: from })).toContainText("Attended");
  await expect(history.getByRole("row").filter({ hasText: to })).toContainText("Missed");
  await expectNoSidewaysScroll(mine);
  await own.close();
});

test("the button is not there for someone with one project, a tech lead, or yourself", async ({ page, context }) => {
  const { fromId, toId, employeeId, person } = await setUp();
  const admin = await createUserWithRole("admin");
  await giveAccess(admin, fromId);
  await giveAccess(admin, toId, "view");
  await signInAs(context, admin);
  await page.goto(`/employees/${employeeId}`);
  await expect(page.getByRole("button", { name: "Archive employee" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Move to another project" })).toHaveCount(0);

  await giveAccess(person, fromId);
  const mate = await addEmployeeRow(fromId, "Tess Example");
  await signInAs(context, person);
  for (const id of [mate, employeeId]) {
    await page.goto(`/employees/${id}`);
    await expect(page.getByRole("link", { name: "Attendance history" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Move to another project" })).toHaveCount(0);
  }
});
