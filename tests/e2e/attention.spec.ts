import { expect, test } from "@playwright/test";
import { openMenu, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow } from "../helpers/project-data";
import { apiClient, createAuthUser, uniqueEmail } from "../helpers/supabase";

test("what needs someone: the panel once per sign-in, bold until opened, and the count in the title", async ({ page, context }) => {
  const run = Math.random().toString(36).slice(2, 7);
  const project = await addProjectRow(`Attention ${run}`);
  const people: Record<string, string> = {};
  for (const name of ["Priya", "Ravi"]) {
    const email = uniqueEmail("attention");
    await addEmployeeRow(project, `${name} Example ${run}`, { email, start: "2026-01-01" });
    people[name] = await createAuthUser(email);
    // The clean slate starts when each person first loads the counts.
    await apiClient(people[name]).rpc("my_attention", { p_github: false });
  }
  const title = `Check the invoice ${run}`;
  const { error } = await apiClient(people.Priya).rpc("create_work_item", { p_project_id: project, p_title: title, p_details: "", p_assignee_id: people.Ravi });
  expect(error).toBeNull();

  // First sign-in: the panel opens by itself.
  await signInAs(context, people.Ravi, crypto.randomUUID());
  await page.goto("/time");
  const panel = page.getByRole("dialog", { name: "Needs your attention" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("region", { name: "To do" }).getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await expect(panel.getByRole("region", { name: "New for you" })).toContainText(`Priya Example ${run} asked you for something`);
  await expect(page).toHaveTitle(/^\(\d+\) /);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  // Later pages in the same sign-in: only from the bell.
  await page.goto("/my/project/work");
  await expect(page.getByRole("heading", { name: /^Waiting on me/ })).toBeVisible();
  await expect(panel).toBeHidden();
  const row = page.getByRole("table", { name: "Waiting on me" }).getByRole("link", { name: new RegExp(title) });
  await expect(row).toContainText("Unread:");
  await row.click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.goto("/my/project/work");
  await expect(page.getByRole("table", { name: "Waiting on me" }).getByRole("link", { name: new RegExp(title) })).not.toContainText("Unread:");
  // Still in To do: reading it doesn't do it.
  await page.getByRole("button", { name: /^Needs your attention/ }).click();
  await expect(panel.getByRole("region", { name: "To do" }).getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await page.keyboard.press("Escape");

  // A new sign-in opens it again.
  await signInAs(context, people.Ravi, crypto.randomUUID());
  await page.goto("/time");
  await expect(panel).toBeVisible();
});

test("every field's ⓘ opens on a tap, closes with Escape, and is read with the field", async ({ page, context }) => {
  const project = await addProjectRow(`Hints ${Math.random().toString(36).slice(2, 7)}`);
  const email = uniqueEmail("hints");
  await addEmployeeRow(project, "Priya Example", { email, start: "2026-01-01" });
  await signInAs(context, await createAuthUser(email));
  await page.goto("/to-dos");
  const field = page.getByLabel("New to-do", { exact: true });
  await expect(field).toHaveAccessibleDescription(/What you need to do, in a few words\./);
  const help = page.getByRole("button", { name: "Help for New to-do" });
  await help.tap();
  await expect(page.getByRole("tooltip").filter({ hasText: "What you need to do" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip").filter({ hasText: "What you need to do" })).toBeHidden();
  await expect(field).toHaveAttribute("placeholder", "Send the weekly update");
  // Every visible field on the page has a label and a hint.
  for (const control of await page.locator("input:not([type=hidden]):visible, textarea:visible, [role=combobox]:visible").all()) {
    await expect(control).toHaveAccessibleName(/.+/);
    await expect(control).toHaveAccessibleDescription(/.+/);
  }
  await openMenu(page);
});
