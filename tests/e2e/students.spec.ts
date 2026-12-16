import { expect, test, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { createUserWithRole, ensureSuperAdmin, sql } from "../helpers/supabase";

// A browser in India, where Chrome still reports the old name Asia/Calcutta.
test.use({ timezoneId: "Asia/Calcutta" });

async function createClass(page: Page, name: string) {
  await page.goto("/classes/new");
  await page.getByLabel("Class name").fill(name);
  await page.getByRole("button", { name: "Create class" }).click();
  await expect(page).toHaveURL(/\/students\?class=/);
  return new URL(page.url()).searchParams.get("class")!;
}

const thirty = Array.from({ length: 30 }, (_, i) => `${i + 1}, Student ${String.fromCharCode(65 + (i % 26))}${i + 1}`);

test("create, edit, archive and restore a class", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  const name = `Networks ${Date.now()}`;

  await page.goto("/classes/new");
  await expect(page.getByLabel("Timezone")).toHaveValue("Asia/Kolkata");
  await page.getByLabel("Timezone").selectOption("Europe/London");
  await page.getByLabel("Low attendance").fill("101");
  await page.getByRole("button", { name: "Create class" }).click();
  await expect(page.getByText("Enter a class name")).toBeVisible();
  await expect(page.getByText("Enter a whole number from 0 to 100")).toBeVisible();
  // A failed save keeps what was entered, including the chosen timezone.
  await expect(page.getByLabel("Timezone")).toHaveValue("Europe/London");
  await expect(page.getByLabel("Low attendance")).toHaveValue("101");
  await expectNoSidewaysScroll(page);

  await page.getByLabel("Class name").fill(name);
  await page.getByLabel("Low attendance").fill("80");
  await page.getByLabel("Term start date").fill("2026-11-02");
  await page.getByRole("button", { name: "Create class" }).click();
  await expect(page.getByText("No students yet.")).toBeVisible();
  const [saved] = await sql(
    "select timezone, low_attendance_threshold, term_start_date::text from public.classes where name = $1",
    [name],
  );
  expect(saved).toEqual({ timezone: "Europe/London", low_attendance_threshold: 80, term_start_date: "2026-11-02" });

  await page.goto("/classes");
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: `Edit ${name}` }).click();
  await page.getByLabel("Description").fill("Evening batch");
  await page.getByRole("button", { name: "Save class" }).click();
  await expect(page.getByText("Class saved.")).toBeVisible();
  await expect(page.getByLabel("Timezone")).toHaveValue("Europe/London");

  await page.getByRole("button", { name: "Archive class" }).click();
  await expect(page.getByRole("heading", { name: "This class is archived" })).toBeVisible();
  await page.getByRole("link", { name: "Students in this class" }).click();
  await expect(page.getByText("This class is archived.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Add student" })).toHaveCount(0);

  await page.goto("/classes");
  await expect(page.getByRole("heading", { name })).toHaveCount(0);
  await page.getByRole("link", { name: "Archived" }).click();
  await page.getByRole("link", { name: `Edit ${name}` }).click();
  await page.getByRole("button", { name: "Restore class" }).click();
  await expect(page.getByRole("heading", { name: "Archive this class" })).toBeVisible();
});

test("paste 30 students, with duplicates left out", async ({ page, context }) => {
  await signInAs(context, await createUserWithRole("admin"));
  const classId = await createClass(page, `Paste ${Date.now()}`);

  await page.getByRole("link", { name: "Add many" }).click();
  await page.getByLabel("Paste students").fill([...thirty, "1, Repeated Roll", "Student A1", "99, 100"].join("\n"));
  await expect(page.getByText("30 to add, 1 possible duplicate, 2 with errors.")).toBeVisible();
  await expect(page.getByText("Error on line 31: Roll number already used by line 1 (Student A1).")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Same name as line 1" })).not.toBeChecked();
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Add 30 students" }).click();
  await expect(page.getByText("30 students added.")).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Roll numbers sort as numbers, and search covers both fields.
  await page.getByLabel("Sort by").selectOption("roll");
  const items = page.getByRole("main").getByRole("listitem");
  await expect(items.nth(1)).toContainText("Student B2");
  await expect(items.nth(9)).toContainText("Student J10");
  await page.getByLabel("Search").fill("  student c");
  await expect(page.getByText("2 of 30 shown")).toBeVisible();
  await page.getByLabel("Search").fill("30");
  await expect(items).toHaveCount(1);

  // A second import compares with students already saved. Ticking adds a duplicate.
  await page.goto(`/students/import?class=${classId}`);
  await page.getByLabel("choose a CSV file").setInputFiles({
    name: "students.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Roll number,Name,Email\r\n2,Clash,x@example.com\r\n41,José Example,\r\n,student a1,\r\n", "latin1"),
  });
  await expect(page.getByText("1 to add, 1 possible duplicate, 1 with errors.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "José Example" })).toBeVisible();
  await page.getByRole("checkbox", { name: "student a1" }).check();
  await page.getByRole("button", { name: "Add 2 students" }).click();
  await expect(page.getByText("2 students added.")).toBeVisible();
  const [{ count }] = await sql("select count(*)::int from public.students where class_id = $1", [classId]);
  expect(count).toBe(32);
});

test("add, edit, archive, restore and permanently delete a student", async ({ page, context }) => {
  const superAdminId = await ensureSuperAdmin();
  const adminId = await createUserWithRole("admin");
  await signInAs(context, adminId);
  const className = `Single ${Date.now()}`;
  const classId = await createClass(page, className);
  const studentName = `Asha Rao ${Date.now()}`;

  await page.getByRole("link", { name: "Add student", exact: true }).click();
  await page.getByLabel("Full name").fill(studentName);
  await page.getByLabel("Roll number").fill("R1");
  await page.getByLabel("Email").fill("not an email");
  await page.getByRole("button", { name: "Add student" }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByRole("button", { name: "Add student" }).click();
  await expect(page.getByText(`${studentName} added.`)).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("");

  await page.getByLabel("Full name").fill("Second Student");
  await page.getByLabel("Roll number").fill("r1");
  await page.getByRole("button", { name: "Add student" }).click();
  await expect(page.getByText("Another student in this class")).toBeVisible();

  await page.getByRole("link", { name: `Back to ${className}` }).click();
  await page.getByRole("link", { name: studentName }).click();
  await page.getByLabel("Phone").fill("(080) 5550 100");
  await page.getByRole("button", { name: "Save student" }).click();
  await expect(page.getByText("Student saved.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Delete permanently" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  const studentUrl = page.url();

  await page.getByRole("button", { name: "Archive student" }).click();
  await expect(page.getByRole("heading", { name: `${studentName} (archived)` })).toBeVisible();
  await page.goto(`/students?class=${classId}`);
  await expect(page.getByText("No active students.")).toBeVisible();
  await page.getByRole("link", { name: "Archived" }).click();
  await page.getByRole("link", { name: studentName }).click();
  await page.getByRole("button", { name: "Restore student" }).click();
  await expect(page.getByRole("button", { name: "Archive student" })).toBeVisible();

  // The super admin sees the history, filters it, then deletes the student.
  await signInAs(context, superAdminId);
  await page.goto("/admins");
  await page.getByRole("link", { name: "Audit log" }).click();
  await page.getByLabel("Who").selectOption(adminId);
  await page.getByLabel("Action").selectOption({ label: "Edited student" });
  await page.getByRole("button", { name: "Filter" }).click();
  const entries = page.getByRole("main").getByRole("listitem");
  await expect(entries).toHaveCount(1);
  await expect(entries).toContainText(`Edited student: ${studentName} (${className})`);
  await expect(entries).toContainText("Phone: empty → (080) 5550 100");
  await expectNoSidewaysScroll(page);
  await page.getByLabel("To").fill("2020-01-01");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByText("No entries match these filters.")).toBeVisible();

  await page.goto(studentUrl);
  await page.getByLabel(/to confirm/).fill("Someone Else");
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByText("This does not match the student's name")).toBeVisible();
  await page.getByLabel(/to confirm/).fill(studentName);
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByText("No students yet.")).toBeVisible();
  await page.goto(studentUrl);
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();

  await page.goto(`/admins/audit?actor=${adminId}`);
  await expect(entries).toHaveCount(4);
  await expect(page.getByText(studentName)).toHaveCount(0);
  await expect(entries.first()).toContainText("Restored student: Deleted student");
});

test("the audit log pages through older entries", async ({ page, context }) => {
  const superAdminId = await ensureSuperAdmin();
  const adminId = await createUserWithRole("admin");
  await sql(
    `insert into public.audit_log (actor_id, action, entity, entity_id)
     select $1, 'student.deleted', 'student', gen_random_uuid() from generate_series(1, 60)`,
    [adminId],
  );
  await signInAs(context, superAdminId);
  await page.goto(`/admins/audit?actor=${adminId}`);
  const entries = page.getByRole("main").getByRole("listitem");
  await expect(entries).toHaveCount(50);
  await page.getByRole("link", { name: "Older entries" }).click();
  await expect(entries).toHaveCount(10);
  await expect(page.getByLabel("Who")).toHaveValue(adminId);
});
