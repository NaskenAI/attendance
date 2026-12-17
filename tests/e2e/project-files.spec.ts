import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, uniqueEmail } from "../helpers/supabase";

test("add, find, change and delete project file links", async ({ page, context }) => {
  const projectId = await addProjectRow(`Files ${Date.now()}`, { timezone: "America/New_York" });
  const email = uniqueEmail("filer");
  await addEmployeeRow(projectId, "Filer Example", { email });
  const userId = await createAuthUser(email);
  const files = page.getByRole("list", { name: "Files" }).getByRole("listitem");
  const addLink = async (title: string, kind: string, url: string) => {
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("What it's for").fill("Read this first");
    await page.getByLabel("Type", { exact: true }).selectOption(kind);
    await page.getByLabel("Link", { exact: true }).fill(url);
    await page.getByRole("button", { name: "Add link" }).click();
  };

  await signInAs(context, await createUserWithRole("admin"));
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByText("Links don't give access.")).toBeVisible();
  await page.getByText("Add a link").click();
  await addLink("Contract", "Contract", "http://drive.example.com/1");
  await expect(page.getByText("Enter a full link that starts with https://")).toBeVisible();
  await expect(page.getByLabel("Type", { exact: true })).toHaveValue("contract");
  await page.getByLabel("Link", { exact: true }).fill("https://drive.example.com/1");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(files).toHaveCount(1);
  await expect(page.getByText("Link added.")).toBeVisible();
  await expect(files.first()).toContainText("New York time");
  await page.getByRole("button", { name: "Edit Contract" }).click();
  await page.getByRole("button", { name: "Save link" }).click();
  await expect(files.first()).toContainText("Link saved.");
  await expect(page.getByText("Link added.")).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  await signInAs(context, userId);
  await page.goto("/my/attendance");
  await page.getByRole("link", { name: "Files" }).click();
  await expect(files.first()).toContainText("(drive.example.com)");
  await expect(page.getByRole("button", { name: "Edit Contract" })).toHaveCount(0);
  await page.getByText("Add a link").click();
  await addLink("<b>Design</b>", "Design", `https://docs.example.com/${"long".repeat(100)}`);
  await expect(files).toHaveCount(2);
  await expect(files.first()).toContainText("<b>Design</b>");
  await expect(files.first()).toContainText(/Added by Filer Example, \d+ \w+ \d{4}, \d\d:\d\d New York time/);
  await expect(page.getByText("Link added.")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.getByLabel("Show").selectOption("Contract");
  await expect(files).toHaveCount(1);
  await page.getByLabel("Search files").fill("nothing like this");
  await expect(page.getByText("No files match.")).toBeVisible();
  await page.getByLabel("Show").selectOption("");
  await page.getByLabel("Search files").fill("design");

  await page.getByRole("button", { name: "Edit <b>Design</b>" }).click();
  await files.getByLabel("Title").fill("Design v2");
  await page.getByRole("button", { name: "Save link" }).click();
  await expect(files.first()).toContainText("Design v2");
  await expect(files.first()).toContainText("Link saved.");
  await expect(page.getByText("Link added.")).toHaveCount(0);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete Design v2" }).click();
  await expect(page.getByText("No files match.")).toBeVisible();
});
