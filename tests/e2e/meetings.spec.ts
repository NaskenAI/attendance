import { expect, test, type Page } from "@playwright/test";
import { addDays, meetingName, todayIn } from "@/lib/dates";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, createManager, uniqueCode } from "../helpers/project-data";
import { sql } from "../helpers/database";

const everyDay = [1, 2, 3, 4, 5, 6, 7];
const today = () => todayIn("Asia/Kolkata");

async function addEmployees(projectId: string, count: number) {
  for (let n = 1; n <= count; n += 1) await addEmployeeRow(projectId, `Employee ${n}`, { code: uniqueCode() });
}

/** The tick box for an employee. Its name also has their employee ID. */
const box = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(`^${name}( |$)`) });
const counts = (page: Page) => page.getByRole("status").first();
const notes = (page: Page) => page.getByLabel("Discussion notes");

async function savedTicks(meetingId: string) {
  const rows = await sql<{ full_name: string }>(
    `select e.full_name from public.attendance a join public.employees e on e.id = a.employee_id
     where a.meeting_id = $1 order by e.full_name`,
    [meetingId],
  );
  return rows.map((row) => row.full_name);
}
const meetingIdOf = (page: Page) => page.url().split("/").at(-1)!;

test("start today's meeting with one tap and take attendance for 30 people", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const name = `Daily ${Date.now()}`;
  const projectId = await addProjectRow(name);
  await addScheduleRow(projectId, today(), everyDay, "09:30");
  await addEmployees(projectId, 30);

  // Home's Today lists it, at the viewer's own time, with Start.
  await page.goto("/");
  const item = page.getByRole("region", { name: "Today" }).getByRole("listitem").filter({ hasText: name });
  await expect(item).toContainText("9:30 am");
  await expect(item).toContainText("Not started");
  await expectNoSidewaysScroll(page);
  // The menu must leave most of a phone screen for the work.
  expect((await page.getByRole("banner").boundingBox())!.height).toBeLessThan(110);
  const startedAt = Date.now();
  await item.getByRole("button", { name: `Start: ${name}` }).click();
  await expect(page).toHaveURL(/\/meetings\//);
  const meetingId = meetingIdOf(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(meetingName(today(), "09:30"));
  await expect(counts(page)).toHaveText("0 attended, 30 missed, 30 expected.");

  await page.getByRole("button", { name: "Mark everyone attended" }).click();
  await expect(counts(page)).toHaveText("30 attended, 0 missed, 30 expected.");
  for (const n of [3, 7, 12]) await box(page, `Employee ${n}`).uncheck();
  await expect(counts(page)).toHaveText("27 attended, 3 missed, 30 expected.");
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(3);
  expect(Date.now() - startedAt).toBeLessThan(60_000);
  expect(await savedTicks(meetingId)).toHaveLength(27);
  await expectNoSidewaysScroll(page);
  const row = page.locator("label", { has: box(page, "Employee 1") });
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // With only the keyboard.
  await box(page, "Employee 3").focus();
  await page.keyboard.press("Space");
  await expect(counts(page)).toHaveText("28 attended, 2 missed, 30 expected.");
  await expect(page.getByText("Saving…")).toHaveCount(0);
  await page.reload();
  await expect(box(page, "Employee 3")).toBeChecked();
  await expect(box(page, "Employee 7")).not.toBeChecked();

  // The home page shows progress, and opens the same meeting again.
  await page.goto("/");
  await expect(item).toContainText("In progress, 28 of 30 attended");
  await item.getByRole("link", { name: `Open today's meeting for ${name}` }).click();
  await expect(page).toHaveURL(`/meetings/${meetingId}`);
  await page.getByRole("button", { name: "Mark meeting as done" }).click();
  await expect(page.getByText("Done. You can still change anything.")).toBeVisible();
  await page.goto("/");
  await expect(item).toContainText("Done, 28 of 30 attended");
});

test("notes save themselves, keep line breaks and never run as HTML", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const projectId = await addProjectRow("Notes");
  await addEmployees(projectId, 1);
  const meetingId = await addMeetingRow(projectId, "2026-12-01", { name: "Planning" });
  const text = "Budget agreed\n<img src=x onerror=\"document.title='hacked'\">\nNext: Friday";

  await page.goto(`/meetings/${meetingId}`);
  await notes(page).fill(text);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(notes(page)).toHaveValue(text);
  await expect(page.getByText("characters used")).toHaveCount(0);
  // Typing while the page is still starting can land beside the old text, so this tries again.
  await expect(async () => {
    await notes(page).fill("x".repeat(9_500));
    await expect(page.getByText("9,500 of 10,000 characters used")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await notes(page).fill(text);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // The list shows one line of it, as text.
  await page.goto(`/projects/${projectId}/meetings`);
  await expect(page.getByText("Budget agreed <img src=x")).toBeVisible();
  await page.goto(`/reports?project=${projectId}&period=all&view=meetings`);
  await expect(page.getByRole("link", { name: "Planning" })).toBeVisible();
  expect(await page.title()).not.toContain("hacked");

  // Leaving straight after typing still saves.
  await page.goto(`/meetings/${meetingId}`);
  await notes(page).fill("Typed last");
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Meetings" }).click();
  await expect(page.getByText("Typed last")).toBeVisible();
});

test("notes show a failed save, and two managers never overwrite each other", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const projectId = await addProjectRow("Shared notes");
  await addEmployees(projectId, 1);
  const meetingId = await addMeetingRow(projectId, "2026-12-01");
  const saved = async () => (await sql("select notes from public.meetings where id = $1", [meetingId]))[0].notes;
  await page.goto(`/meetings/${meetingId}`);

  await page.route("**/notes", (route) => route.abort());
  await notes(page).fill("First");
  await expect(page.getByText("Not saved", { exact: true })).toBeVisible();
  await page.unroute("**/notes");
  await page.getByRole("button", { name: "Retry saving notes" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(await saved()).toBe("First");

  await sql("update public.meetings set notes = 'From someone else' where id = $1", [meetingId]);
  await notes(page).fill("Mine");
  await expect(page.getByText("Someone else changed these notes")).toBeVisible();
  await expect(page.getByText("From someone else")).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(await saved()).toBe("From someone else");
  await page.getByRole("button", { name: "Replace with mine" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(await saved()).toBe("Mine");
});

test("record a past date late, and cancel another with a reason", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const projectId = await addProjectRow(`Gaps ${Date.now()}`);
  const [first, second] = [addDays(today(), -2), addDays(today(), -1)];
  await addScheduleRow(projectId, first, everyDay, "16:00");
  await addEmployees(projectId, 2);

  await page.goto(`/projects/${projectId}/meetings`);
  const list = page.getByRole("table", { name: /Meetings for/ });
  await expect(list.getByText("Not recorded")).toHaveCount(2);
  await expectNoSidewaysScroll(page);
  const gap = (date: string) => list.getByRole("row").filter({ hasText: meetingName(date, "16:00") });
  await gap(second).getByText("Mark as cancelled").click();
  await page.getByRole("button", { name: "Cancel this meeting" }).click();
  await expect(page.getByText("Enter a short reason")).toBeVisible();
  await page.getByLabel("Reason").fill("Holiday");
  await page.getByRole("button", { name: "Cancel this meeting" }).click();
  await expect(gap(second)).toContainText("Cancelled: Holiday");
  await expect(list.getByText("Not recorded")).toHaveCount(1);

  await gap(first).getByRole("button", { name: /^Record/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(meetingName(first, "16:00"));
  await box(page, "Employee 1").check();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.goto(`/reports?project=${projectId}&period=all`);
  await expect(page.getByText(/1 was cancelled and 0 were not recorded/)).toBeVisible();
  await expect(page.getByText("0 attended, 1 missed")).toBeVisible();

  // The cancelled one turns out to have been held.
  await page.goto(`/projects/${projectId}/meetings`);
  await gap(second).getByRole("link").click();
  await page.getByRole("button", { name: /It was held/ }).click();
  await expect(counts(page)).toHaveText("0 attended, 2 missed, 2 expected.");
});

test("start an unscheduled meeting, rename it, and delete it", async ({ page, context }) => {
  const adminId = await createManager();
  await signInAs(context, adminId);
  const projectId = await addProjectRow("Unscheduled");
  await addEmployees(projectId, 2);
  await addEmployeeRow(projectId, "Late Joiner", { added: "2026-12-10T00:00:00Z" });
  await addEmployeeRow(projectId, "Long Gone", { archived: "2026-11-01T00:00:00Z" });

  await page.goto(`/projects/${projectId}/meetings`);
  await expect(page.getByText("No regular meetings")).toBeVisible();
  const form = page.getByRole("dialog");
  await page.getByRole("link", { name: "Start meeting" }).first().click();
  await expect(page.getByLabel("Date")).toHaveValue(today());
  await page.getByLabel("Date").fill("2026-12-01");
  await page.getByLabel("Start time").fill("17:09");
  await expect(page.getByLabel("Meeting name")).toHaveValue("1 Dec 2026, 5:09 pm");
  await form.getByRole("button", { name: "Start meeting" }).click();
  await expect(page).toHaveURL(/\/meetings\//);
  const meetingId = meetingIdOf(page);
  await expect(page.getByRole("checkbox")).toHaveCount(2);

  // The same date and time opens the same meeting.
  await page.goto(`/projects/${projectId}/meetings?start=meeting`);
  await page.getByLabel("Date").fill("2026-12-01");
  await page.getByLabel("Start time").fill("17:09");
  await page.getByLabel("Meeting name").fill("Something else");
  await form.getByRole("button", { name: "Start meeting" }).click();
  await expect(page).toHaveURL(`/meetings/${meetingId}`);

  // Moving it to a later day adds the person who had joined by then.
  await box(page, "Employee 1").check();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit meeting" }).click();
  await page.getByLabel("Meeting name").fill("Kick-off");
  await page.getByLabel("Date").fill("2026-12-11");
  await page.getByRole("button", { name: "Save meeting" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kick-off");
  await expect(counts(page)).toHaveText("1 attended, 2 missed, 3 expected.");
  await expectNoSidewaysScroll(page);

  const confirm = page.getByRole("alertdialog");
  await page.getByRole("button", { name: "Delete meeting" }).click();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(await savedTicks(meetingId)).toEqual(["Employee 1"]);
  await page.getByRole("button", { name: "Delete meeting" }).click();
  await confirm.getByRole("button", { name: "Delete meeting" }).click();
  await expect(page).toHaveURL(`/projects/${projectId}/meetings`);
  await expect(page.getByRole("link", { name: "Kick-off" })).toHaveCount(0);
  const log = await sql("select action, actor_id, before from public.audit_log where entity_id = $1 order by id", [meetingId]);
  expect(log.map((entry) => entry.action)).toEqual(["meeting.edited", "meeting.deleted"]);
  expect(log[1]).toMatchObject({ actor_id: adminId, before: { attended: 1, name: "Kick-off" } });
});

test("a failed save is shown and can be retried", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const projectId = await addProjectRow("Failing");
  await addEmployees(projectId, 3);
  const meetingId = await addMeetingRow(projectId, "2026-12-01");
  await page.goto(`/meetings/${meetingId}`);

  const isSave = "**/attendance";
  await page.route(isSave, (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await box(page, "Employee 1").check();
  await box(page, "Employee 2").check();
  await expect(page.getByText("2 not saved. Check your connection.")).toBeVisible();
  await page.getByRole("button", { name: "Mark everyone attended" }).click();
  await expect(page.getByText("Not everyone was marked.")).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(await savedTicks(meetingId)).toEqual([]);

  await page.unroute(isSave);
  await page.getByRole("button", { name: "Retry saving Employee 1" }).click();
  await expect(page.getByText("1 not saved.")).toBeVisible();
  await page.getByRole("button", { name: "Retry all" }).click();
  await expect(page.getByText(/\d not saved/)).toHaveCount(0);
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(2);
  expect(await savedTicks(meetingId)).toEqual(["Employee 1", "Employee 2"]);
});

test("quick taps on one employee end on the last choice", async ({ page, context }) => {
  await signInAs(context, await createManager());
  const projectId = await addProjectRow("Quick taps");
  await addEmployees(projectId, 1);
  const meetingId = await addMeetingRow(projectId, "2026-12-01");
  await page.goto(`/meetings/${meetingId}`);
  // The first save is the slowest, so without ordering it would land last.
  let delay = 600;
  await page.route("**/attendance", async (route) => {
    const wait = route.request().method() === "POST" ? delay : 0;
    if (wait) delay = 0;
    await new Promise((resolve) => setTimeout(resolve, wait));
    await route.fallback();
  });
  for (let tap = 0; tap < 4; tap += 1) await box(page, "Employee 1").click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(box(page, "Employee 1")).not.toBeChecked();
  expect(await savedTicks(meetingId)).toEqual([]);
});

test("two managers tick the same meeting, and a revoked one is stopped", async ({ browser }) => {
  const projectId = await addProjectRow("Shared");
  await addEmployees(projectId, 4);
  const meetingId = await addMeetingRow(projectId, "2026-12-01");
  const ids = [await createManager(), await createManager()];
  const pages: Page[] = [];
  for (const id of ids) {
    const context = await browser.newContext();
    await signInAs(context, id);
    const page = await context.newPage();
    await page.goto(`/meetings/${meetingId}`);
    pages.push(page);
  }
  const [first, second] = pages;

  await Promise.all([box(first, "Employee 1").check(), box(second, "Employee 2").check()]);
  await expect(first.getByText("Saved", { exact: true })).toHaveCount(1);
  await expect(second.getByText("Saved", { exact: true })).toHaveCount(1);
  expect(await savedTicks(meetingId)).toEqual(["Employee 1", "Employee 2"]);
  // Each screen catches up by itself.
  for (const page of pages) {
    await expect(counts(page)).toHaveText("2 attended, 2 missed, 4 expected.", { timeout: 20_000 });
  }

  await sql("update public.profiles set role = 'revoked' where id = $1", [ids[1]]);
  await box(second, "Employee 1").uncheck();
  await expect(second.getByText("1 not saved.")).toBeVisible();
  await notes(second).fill("Should not save");
  await expect(second.getByText("Not saved", { exact: true }).last()).toBeVisible();
  expect(await savedTicks(meetingId)).toEqual(["Employee 1", "Employee 2"]);
  expect(await sql("select notes from public.meetings where id = $1", [meetingId])).toEqual([{ notes: null }]);
  await Promise.all(pages.map((page) => page.context().close()));
});
