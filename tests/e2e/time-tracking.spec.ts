import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { addDays, formatWeekday, todayIn } from "@/lib/dates";
import { expectNoSidewaysScroll, openFromMenu, openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

/** A timezone where it is daytime now, so that a short shift does not run past midnight or 3 am. */
const zone = ["Asia/Kolkata", "America/New_York", "Pacific/Auckland"].find((timeZone) => {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return hour >= 8 && hour < 20;
})!;
test.use({ timezoneId: zone });

async function makeTeam() {
  const project = await addProjectRow("Clocked");
  const second = await addProjectRow("Elsewhere");
  for (const id of [project, second]) await sql("update public.projects set timezone = $2, reports_from = '2026-01-01' where id = $1", [id, zone]);
  const join = async (name: string, on = project) => {
    const email = uniqueEmail("time");
    const employee = await addEmployeeRow(on, name, { email, start: "2026-01-01" });
    return { employee, email, user: await createAuthUser(email) };
  };
  const worker = await join("Mala Example");
  const teammate = await join("Nikhil Example");
  const outsider = await join("Ojas Example", second);
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, project);
  const viewer = await createUserWithRole("admin");
  await giveAccess(viewer, project, "view");
  const [{ name }] = await sql<{ name: string }>("select name from public.projects where id = $1", [project]);
  return { project, name, worker, teammate, outsider, manager, viewer };
}

/** Pretends the running entry, and those before it, started earlier. */
const earlier = (user: string, minutes: number) =>
  sql(
    `with moved as (select id, started_at - make_interval(mins => $2) as s, ended_at - make_interval(mins => $2) as e from public.time_entries where profile_id = $1)
     update public.time_entries t set started_at = moved.s, ended_at = moved.e from moved where moved.id = t.id`,
    [user, minutes],
  );
const addEntry = (user: string, project: string | null, label: string | null, start: string, minutes: number) =>
  sql(
    `insert into public.time_entries (profile_id, shift_id, kind, project_id, label_id, started_at, ended_at)
     values ($1, gen_random_uuid(), 'work', $2, $3, $4::timestamp at time zone $6, $4::timestamp at time zone $6 + make_interval(mins => $5))`,
    [user, project, label, start, minutes, zone],
  );
/** The clock's panel, opened from its button in the top bar if it is closed. */
const clock = async (page: Page) => {
  // The button says at once whether the panel is open; the panel itself may still be fading out.
  const button = page.getByRole("button", { name: /Open the clock$/ });
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  return page.getByRole("region", { name: "Clock" });
};
const chooseWork = async (page: Page, field: string, option: string) => {
  await (await clock(page)).getByRole("combobox", { name: field }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};

test("a day on a phone: clock in, switch, break, clock out and fix the split", async ({ page, context }) => {
  const { name, worker } = await makeTeam();
  await signInAs(context, worker.user);
  await page.goto("/");
  await expect(await clock(page)).toContainText("Clocked out");
  // The only project is chosen already, so clocking in takes one tap.
  await (await clock(page)).getByRole("button", { name: "Clock in" }).click();
  // The panel closes once the clock is running.
  await expect(page.getByRole("button", { name: /^Clocked in on .*Open the clock$/ })).toBeVisible();
  await expect(await clock(page)).toContainText("Working");
  await expect((await clock(page)).getByRole("button", { name: "Clock in" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  // The clock really runs during the test, so a minute or two may be added.
  await earlier(worker.user, 120);
  await page.reload();
  await expect(await clock(page)).toContainText(/2 h( [1-3] min)? today/);

  // A new label is made and started in one go.
  await chooseWork(page, "Switch project", "New label…");
  await page.getByRole("dialog").getByLabel("Name").fill("Planning");
  await page.getByRole("dialog").getByRole("button", { name: "Add label" }).click();
  await expect((await clock(page)).getByRole("combobox", { name: "Switch project" })).toContainText("Planning");
  await expect.poll(async () => (await sql("select 1 from public.time_entries where profile_id = $1", [worker.user])).length).toBe(2);
  await (await clock(page)).getByRole("button", { name: "Add note" }).click();
  await page.getByRole("dialog").getByLabel("Note (optional)").fill("Drew up the route");
  await page.getByRole("dialog").getByRole("button", { name: "Save note" }).click();
  await expect((await clock(page)).getByRole("button", { name: "Change note" })).toBeVisible();

  await earlier(worker.user, 30);
  await page.reload();
  await (await clock(page)).getByRole("button", { name: "Start break" }).click();
  await expect(await clock(page)).toContainText("On a break");
  await earlier(worker.user, 15);
  await page.reload();
  // The break added nothing.
  await expect(await clock(page)).toContainText(/2 h 3[0-3] min today/);
  await chooseWork(page, "Next, work on", name);
  await (await clock(page)).getByRole("button", { name: "End break" }).click();
  await expect(await clock(page)).toContainText("Working");
  await earlier(worker.user, 60);
  await page.reload();

  await (await clock(page)).getByRole("button", { name: "Clock out" }).click();
  const review = page.getByRole("dialog", { name: "You're clocked out" });
  await expect(review.getByRole("listitem")).toHaveCount(4);
  await expectNoSidewaysScroll(page);
  // Half of the last hour was the label.
  await review.getByRole("button", { name: "Split in two" }).last().click();
  await expect(review.getByRole("listitem")).toHaveCount(5);
  await review.getByRole("listitem").last().getByRole("combobox").click();
  await page.getByRole("option", { name: "Planning", exact: true }).click();
  await review.getByRole("button", { name: "Save", exact: true }).click();
  await expect(review).toBeHidden();
  await expect(await clock(page)).toContainText("Clocked out");
  await expect(await clock(page)).toContainText(/3 h 3[0-4] min today/);

  await openFromMenu(page, "My time");
  await expect(page.getByRole("heading", { name: "My time" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Time by project or label" }).getByRole("row", { name: /Planning/ })).toContainText(/1 h( [1-3] min)?/);
  await expect(page.getByRole("table", { name: "Time by project or label" }).getByRole("row", { name: new RegExp(name) })).toContainText(/2 h 3[0-3] min/);
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Entries" }).first().click();
  await expect(page.getByText("Drew up the route")).toBeVisible();
  await expect(page.getByText("Edited").first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("a clock left running asks when they stopped, and counts nothing after that", async ({ page, context }) => {
  const { project, worker } = await makeTeam();
  const yesterday = addDays(todayIn(zone), -1);
  await sql(
    `insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at)
     values ($1, gen_random_uuid(), 'work', $2, $3::timestamp at time zone $4)`,
    [worker.user, project, `${yesterday} 09:00`, zone],
  );
  await signInAs(context, worker.user);
  await page.goto("/");
  const ask = page.getByRole("dialog", { name: "When did you stop working?" });
  await ask.getByLabel("I stopped at").fill(`${yesterday}T08:00`);
  // Past the browser's own check of the earliest time, which the server repeats.
  await ask.locator("form").evaluate((form: HTMLFormElement) => (form.noValidate = true));
  await ask.getByRole("button", { name: "Save" }).click();
  await expect(ask.getByText("Choose a time between when you clocked in and now")).toBeVisible();
  // It can wait, but the clock can't be used until it is answered.
  await ask.getByRole("button", { name: "Close" }).click();
  await expect((await clock(page)).getByRole("button", { name: "Clock out" })).toHaveCount(0);
  await (await clock(page)).getByRole("button", { name: "Say when you stopped" }).click();
  await ask.getByLabel("I stopped at").fill(`${yesterday}T17:30`);
  await ask.getByRole("button", { name: "Save" }).click();
  await expect(await clock(page)).toContainText("Clocked out");
  const [{ minutes }] = await sql<{ minutes: number }>(
    "select (extract(epoch from sum(ended_at - started_at)) / 60)::int as minutes from public.time_entries where profile_id = $1",
    [worker.user],
  );
  expect(minutes).toBe(510);
});

test("two tabs can't both clock in, and overlapping time is refused", async ({ page, context }) => {
  const { worker } = await makeTeam();
  // Saved already, as for anyone who signed in before, so that neither tab saves it and so reloads itself.
  await sql("insert into public.time_settings (profile_id, timezone) values ($1, $2)", [worker.user, zone]);
  await signInAs(context, worker.user);
  const other = await context.newPage();
  await Promise.all([page.goto("/"), other.goto("/")]);
  await (await clock(page)).getByRole("button", { name: "Clock in" }).click();
  // The panel closes once the clock is running.
  await expect(page.getByRole("button", { name: /^Clocked in on .*Open the clock$/ })).toBeVisible();
  await expect(await clock(page)).toContainText("Working");
  await (await clock(other)).getByRole("button", { name: "Clock in" }).click();
  await expect(other.getByText(/changed somewhere else/)).toBeVisible();
  await expect(await clock(other)).toContainText("Working");
  expect(await sql("select 1 from public.time_entries where profile_id = $1", [worker.user])).toHaveLength(1);

  await earlier(worker.user, 60);
  await page.goto("/time/entries");
  await page.getByRole("button", { name: "Add time" }).click();
  const dialog = page.getByRole("dialog", { name: "Add time" });
  await dialog.getByRole("combobox", { name: "Worked on" }).click();
  await page.getByRole("option").first().click();
  // It starts with the last hour, which the running clock covers.
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText(/overlap/)).toBeVisible();
});

test("time is private: no manager, tech lead or Owner sees it, and old Time links go to Reports", async ({ page, context }) => {
  const { project, worker, manager, viewer } = await makeTeam();
  const today = todayIn(zone);
  const old = addDays(today, -30);
  await addEntry(worker.user, project, null, `${old} 09:00`, 90);

  await signInAs(context, worker.user);
  const range = `period=custom&from=${old}&to=${today}`;
  await page.goto(`/time/entries?${range}`);
  await expect(page.getByText("Only you can see your time. Nobody else in Nasken AI can, not even your manager, unless you share it.")).toBeVisible();
  await expect(page.getByText("Private", { exact: true })).toBeVisible();
  // Nothing locks: a month-old entry can still be changed or deleted by its owner.
  await expect(page.getByText(/\blocked\b/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Unlock/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Change/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Delete/ })).toHaveCount(1);
  await expect(page.getByRole("row", { name: /Clocked/ })).toContainText("Private (only you)");
  await expect((await clock(page)).getByText("Your time is private to you.")).toBeVisible();

  for (const user of [viewer, manager, await ensureSuperAdmin()]) {
    await signInAs(context, user);
    await page.goto("/reports?view=time");
    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByRole("link", { name: "Attendance", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Time", exact: true })).toHaveCount(0);
    for (const old of ["/reports/time", `/reports/time/${worker.employee}?${range}`]) {
      await page.goto(old);
      // The period in the address comes along.
      await expect(page).toHaveURL(/\/reports(\?[^/]*)?$/);
    }
    await page.goto(`/projects/${project}/reports`);
    await expect(page.getByRole("link", { name: "Weekly reports", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Time", exact: true })).toHaveCount(0);
    expect((await context.request.get(`/reports/export?report=time&format=csv&project=${project}&${range}`)).status()).toBe(404);
  }
});

test("label time follows the sharing setting, and never shows the label's name", async ({ page, context }) => {
  const { worker, teammate, outsider, manager } = await makeTeam();
  const today = todayIn(zone);
  const day = addDays(today, -1);
  const [{ id: label }] = await sql<{ id: string }>("insert into public.time_labels (profile_id, name) values ($1, 'Private planning') returning id", [worker.user]);
  await addEntry(worker.user, null, label, `${day} 11:00`, 45);
  const range = `period=custom&from=${day}&to=${today}`;
  const sees = async (user: string) => {
    await signInAs(context, user);
    await page.goto(`/time/shared?${range}`);
    await expect(page.getByRole("heading", { name: "My time" })).toBeVisible();
    await expect(page.getByText("Private planning")).toHaveCount(0);
    return (await page.getByRole("row", { name: /Mala Example/ }).count()) > 0;
  };
  /** Chooses who can see it, checks that the form says exactly who will, and saves. */
  const share = async (option: string, person?: string, audience?: string | RegExp) => {
    await signInAs(context, worker.user);
    await page.goto("/settings#sharing");
    // Settings has one sharing form each for to-dos, events and time.
    const time = page.getByRole("group", { name: "Time", exact: true });
    await time.getByLabel("Who can see it", { exact: true }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
    if (person) {
      // The search box is there only for a long list.
      const find = time.getByPlaceholder("Find a person");
      if (await find.count()) await find.fill(person);
      await time.getByRole("checkbox", { name: new RegExp(person) }).first().click();
    }
    if (audience) await expect(time.getByText(audience)).toBeVisible();
    await time.getByRole("button", { name: "Save sharing" }).click();
    await expect(page.getByText("Sharing saved").first()).toBeVisible();
  };

  expect([await sees(teammate.user), await sees(outsider.user), await sees(manager)]).toEqual([false, false, false]);
  // The team is the people on the project, its tech lead among them: not its managers.
  await share("My project team", undefined, "Your tech lead and teammates on Clocked");
  expect([await sees(teammate.user), await sees(outsider.user), await sees(manager)]).toEqual([true, false, false]);
  // Names can repeat, so the list adds each one's email.
  await share("Chosen people", outsider.email, new RegExp(`^Ojas Example \\(${outsider.email}\\) will see your work time and notes\\.`));
  expect([await sees(teammate.user), await sees(outsider.user), await sees(manager)]).toEqual([false, true, false]);
  await share("Everyone at Nasken", undefined, "Everyone in Nasken AI will see your work time and notes.");
  expect([await sees(teammate.user), await sees(outsider.user), await sees(manager)]).toEqual([true, true, true]);
  await share("Private (only you)", undefined, "Only you can see your time.");
  expect([await sees(teammate.user), await sees(outsider.user), await sees(manager)]).toEqual([false, false, false]);
});

test("targets, the weekly report's hours and the app's manifest", async ({ page, context, request }) => {
  const { project, worker } = await makeTeam();
  const today = todayIn(zone);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) - 7);
  await addEntry(worker.user, project, null, `${monday} 09:00`, 150);
  await signInAs(context, worker.user);
  await page.goto("/time/settings");
  await expect(page).toHaveURL(/\/settings#time-tracking$/);
  await page.getByLabel("Hours per day (optional)").fill("25");
  await page.getByRole("button", { name: "Save targets" }).click();
  await expect(page.getByText("Enter hours between 0 and 24, such as 7.5")).toBeVisible();
  await page.getByLabel("Hours per day (optional)").fill("2");
  await page.getByRole("button", { name: "Save targets" }).click();
  await expect(page.getByText("Targets saved").first()).toBeVisible();

  await page.goto(`/time?period=custom&from=${monday}&to=${addDays(monday, 6)}`);
  await expect(page.getByText("30 min over")).toBeVisible();
  await expect(page.getByText(formatWeekday(monday)).first()).toBeVisible();
  const saved = page.waitForEvent("download");
  await page.getByRole("link", { name: "Summary" }).last().click();
  expect(await readFile(await (await saved).path(), "utf8")).toContain("Hours worked,2.5");

  await page.goto(`/my/project/reports/${monday}`);
  await expect(page.getByText("Time tracked on this project in the week: 2 h 30 min")).toBeVisible();

  // A new manager without projects has the clock and the page too.
  await signInAs(context, await createUserWithRole("admin"));
  await page.goto("/time");
  await expect((await openMenu(page)).getByRole("link", { name: "My time" })).toHaveAttribute("aria-current", "page");

  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  for (const { src } of (await manifest.json()).icons) expect((await request.get(src)).headers()["content-type"]).toBe("image/png");
});
