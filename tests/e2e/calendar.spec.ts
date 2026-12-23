import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { addDays, formatWeekday, todayIn } from "@/lib/dates";
import { choose, expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/database";

const zone = "Asia/Kolkata";
const today = todayIn(zone);
const day = addDays(today, 1);

async function makeTeam() {
  const project = await addProjectRow("Charted");
  const other = await addProjectRow("Faraway");
  const join = async (person: string, on = project) => {
    const email = uniqueEmail("cal");
    await addEmployeeRow(on, person, { email, start: "2026-01-01" });
    return createAuthUser(email);
  };
  const people = {
    self: await join("Rhea Example"),
    teammate: await join("Sami Example"),
    outsider: await join("Tomas Example", other),
    viewer: await createUserWithRole("admin"),
  };
  await giveAccess(people.viewer, project, "view");
  return people;
}

async function addEvent(page: Page, title: string, more: (dialog: ReturnType<Page["getByRole"]>) => Promise<void> = async () => {}) {
  await page.getByRole("button", { name: "New event" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(title);
  await more(dialog);
  await dialog.getByRole("button", { name: "Add event" }).click();
  await expect(page.getByText("Event added")).toBeVisible();
  await expect(dialog).toBeHidden();
}

const dayView = (page: Page, date = day) => page.goto(`/calendar?view=day&date=${date}`);

test("add, see in every view, change and delete an event on a phone", async ({ page, context }) => {
  const { self } = await makeTeam();
  await signInAs(context, self);
  await page.goto("/");
  // An employee's calendar is a tab of their project.
  await page.goto("/my/project");
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Calendar" }).click();
  await expect(page.getByText(/Times are in Kolkata time/)).toBeVisible();
  await expectNoSidewaysScroll(page);

  await dayView(page);
  await addEvent(page, "Survey the canal", async (dialog) => {
    // A new event starts on the day being looked at.
    await expect(dialog.getByLabel("Starts")).toHaveValue(day);
    await dialog.getByLabel("Start time").fill("14:00");
    await dialog.getByLabel("End time").fill("15:30");
    await dialog.getByLabel("Location or link (optional)").fill("https://example.com/room");
  });
  const board = page.getByRole("region", { name: "Day" });
  await board.getByRole("button", { name: /Survey the canal/ }).click();
  const details = page.getByRole("dialog");
  await expect(details).toContainText("2:00 pm – 3:30 pm");
  await expect(details.getByRole("link", { name: "https://example.com/room" })).toHaveAttribute("rel", /noopener/);
  await details.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Title").fill("Survey the river");
  await page.getByRole("button", { name: "Save event" }).click();
  await expect(page.getByText("Event saved")).toBeVisible();
  await expect(board.getByRole("button", { name: /Survey the river/ })).toBeVisible();
  await expectNoSidewaysScroll(page);

  // A phone's month has no room for names: the day says how many, and opens.
  await page.goto(`/calendar?view=month&date=${day}`);
  // Other tests share this database, and some share events with everyone, so only this day is certain.
  const ofDay = page.getByRole("region", { name: "Month" }).getByRole("link", { name: new RegExp(`^${formatWeekday(day)}, [1-9]\\d* items?$`) });
  await expect(ofDay).toHaveCount(1);
  await expectNoSidewaysScroll(page);
  await ofDay.click();
  await expect(page).toHaveURL(new RegExp(`view=day&date=${day}`));
  await expect(page.getByRole("region", { name: "Day" }).getByRole("button", { name: /Survey the river/ })).toBeVisible();
  await page.goto(`/calendar?view=week&date=${day}`);
  await expect(page.getByRole("region", { name: "Week" }).getByRole("button", { name: /Survey the river/ })).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Whole days, on each of them.
  await dayView(page);
  await addEvent(page, "Field trip", async (dialog) => {
    await dialog.getByRole("checkbox", { name: "All day" }).click();
    await expect(dialog.getByLabel("Start time")).toHaveCount(0);
    await dialog.getByLabel("Ends").fill(addDays(day, 1));
  });
  for (const date of [day, addDays(day, 1)]) {
    await dayView(page, date);
    await expect(page.getByRole("region", { name: "Day" }).getByRole("button", { name: /Field trip/ })).toHaveCount(1);
  }
  await expect(page.getByRole("region", { name: "Day" }).getByRole("button", { name: /Survey the river/ })).toHaveCount(0);

  // An end before the start is refused in the form.
  await dayView(page);
  await page.getByRole("button", { name: "New event" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Title").fill("Backwards");
  await form.getByLabel("Start time").fill("10:00");
  await form.getByLabel("End time").fill("09:00");
  await form.getByRole("button", { name: "Add event" }).click();
  await expect(form.getByText("The end must be after the start")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("region", { name: "Day" }).getByRole("button", { name: /Survey the river/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete event" }).click();
  await expect(page.getByText("Event deleted")).toBeVisible();
  await expect(page.getByRole("region", { name: "Day" }).getByRole("button", { name: /Survey the river/ })).toHaveCount(0);
});

test("an event shared as busy shows others only a busy block", async ({ page, context }) => {
  const people = await makeTeam();
  const title = `Dentist ${Date.now()}`;
  await signInAs(context, people.self);
  await dayView(page);
  await addEvent(page, title, async (dialog) => {
    await dialog.getByLabel("Location or link (optional)").fill("Clinic on 5th Road");
    await choose(page, "Who can see it", "My project team");
    await dialog.getByRole("checkbox", { name: "Only show that I'm busy" }).click();
  });

  const look = async (context: BrowserContext, who: string) => {
    await signInAs(context, who);
    await dayView(page);
    await expect(page.getByRole("heading", { name: "Calendar" })).toBeVisible();
    // Only Rhea's lane: other tests share busy events with everyone too.
    const board = page.getByRole("region", { name: "Day" }).getByRole("region", { name: /Rhea Example/ });
    return { busy: await board.getByRole("button", { name: /^Busy/ }).count(), titled: await board.getByRole("button", { name: new RegExp(title) }).count() };
  };
  expect(await look(context, people.teammate)).toEqual({ busy: 1, titled: 0 });
  await expect(page.getByText("Clinic on 5th Road")).toHaveCount(0);
  await page.getByRole("region", { name: "Day" }).getByRole("region", { name: /Rhea Example/ }).getByRole("button", { name: /^Busy/ }).click();
  await expect(page.getByRole("dialog")).toContainText("They share only that they are busy.");
  await expect(page.getByRole("dialog")).not.toContainText(title);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Edit" })).toHaveCount(0);
  expect(await look(context, people.viewer)).toEqual({ busy: 1, titled: 0 });
  expect(await look(context, people.outsider)).toEqual({ busy: 0, titled: 0 });

  // Changing it counts at once.
  await signInAs(context, people.self);
  await dayView(page);
  await page.getByRole("region", { name: "Day" }).getByRole("button", { name: new RegExp(title) }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Only show that I'm busy" }).click();
  await page.getByRole("button", { name: "Save event" }).click();
  await expect(page.getByText("Event saved")).toBeVisible();
  expect(await look(context, people.teammate)).toEqual({ busy: 0, titled: 1 });
  expect(await look(context, people.outsider)).toEqual({ busy: 0, titled: 0 });

  await context.clearCookies();
  await page.goto("/calendar");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("the subscribe link works until it is replaced or turned off", async ({ page, context, request }) => {
  const { self } = await makeTeam();
  await sql(
    "insert into public.events (profile_id, title, start_at, end_at) values ($1, 'Feed check', $2::timestamp at time zone $3, $2::timestamp at time zone $3 + interval '1 hour')",
    [self, `${day} 11:00`, zone],
  );
  await signInAs(context, self);
  await page.goto("/calendar");
  const getLink = async (button: string) => {
    await page.getByRole("button", { name: "Subscribe" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Anyone with the link can read all of that without signing in.");
    await dialog.getByRole("button", { name: button }).click();
    const field = dialog.getByLabel("Your link");
    await expect(field).toHaveValue(/\/api\/calendar\/[0-9a-f]{64}\.ics$/);
    const link = await field.inputValue();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    return link;
  };
  const first = await getLink("Get a link");
  const response = await request.get(first);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/calendar");
  expect(await response.text()).toContain("SUMMARY:Feed check");

  // The link can't be shown again, only replaced.
  await page.getByRole("button", { name: "Subscribe" }).click();
  await expect(page.getByRole("dialog").getByLabel("Your link")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText("You have a link");
  await page.keyboard.press("Escape");
  const second = await getLink("Get a new link");
  expect((await request.get(first)).status()).toBe(404);
  expect((await request.get(second)).status()).toBe(200);

  await page.getByRole("button", { name: "Subscribe" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn off link" }).click();
  await expect(page.getByText("Link turned off")).toBeVisible();
  expect((await request.get(second)).status()).toBe(404);
  expect((await request.get(`${new URL(second).origin}/api/calendar/not-a-link.ics`)).status()).toBe(404);
});
