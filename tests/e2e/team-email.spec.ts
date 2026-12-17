import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, signInAs } from "../helpers/browser-session";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { createAuthUser, createUserWithRole, sql, uniqueEmail } from "../helpers/supabase";
import { gmailAnswer, receivedEvent } from "../fixtures/resend";
import { signed } from "../helpers/webhooks";

test("email the team, get a reply, and see who it reached", async ({ page, context }) => {
  // The daily limit is shared, so earlier tests must not use it up.
  await sql("delete from public.email_conversations");
  await sql("delete from public.review_requests");
  await sql("delete from public.email_log");
  await sql("update public.profiles set request_notified_at = null where request_notified_at is not null");
  const projectId = await addProjectRow(`Email ${Date.now()}`);
  const [asha, ben] = [uniqueEmail("asha"), uniqueEmail("ben")];
  const ashaId = await addEmployeeRow(projectId, "Asha Example", { email: asha });
  await addEmployeeRow(projectId, "Ben Example", { email: ben });
  await addEmployeeRow(projectId, "Chetan Example");
  const manager = await createUserWithRole("admin");
  await giveAccess(manager, projectId);
  await signInAs(context, manager);

  await page.goto(`/projects/${projectId}`);
  await page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Email" }).click();
  await expect(page.getByText("No emails yet")).toBeVisible();
  await page.getByRole("link", { name: "Email team" }).click();
  await expect(page.getByText("2 of 2 chosen. 90 emails left today.")).toBeVisible();
  await expect(page.getByText("no email address: Chetan Example")).toBeVisible();
  await page.getByRole("button", { name: "Choose nobody" }).click();
  await expect(page.getByRole("button", { name: "Send to 0 people" })).toBeDisabled();
  await page.getByRole("checkbox", { name: /Asha/ }).check();
  await page.getByRole("checkbox", { name: /Ben/ }).check();
  await page.getByLabel("Subject").fill("Plan for Friday");
  await page.getByLabel("Message").fill("We meet at the library.");
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Send to 2 people" }).click();

  await expect(page.getByText("Email sent")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plan for Friday" })).toBeVisible();
  const table = page.getByRole("table", { name: "Emails in this conversation" });
  await expect(table).toContainText("Sent to 2");
  await expect(table).not.toContainText("library");
  await expect(page.getByRole("link", { name: "Find in Gmail" })).toHaveAttribute("href", /mail\.google\.com.*Plan%20for%20Friday/);

  const people = await sql<{ id: string; token: string; address: string }>("select r.id, token, address from public.email_recipients r join public.emails e on e.id = email_id join public.email_conversations c on c.id = conversation_id where project_id = $1", [projectId]);
  const hook = async (event: object, headers?: Record<string, string>) => {
    const body = JSON.stringify(event);
    return (await page.request.post("/api/webhooks/resend", { data: Buffer.from(body), headers: { "Content-Type": "application/json", ...(headers ?? signed(body)) } })).status();
  };
  const reply = {
    type: "email.received",
    data: { email_id: "received-1", from: asha, to: [`reply+${people.find(({ address }) => address === asha)!.token}@team.nasken.ai`], subject: "Re: Plan for Friday", attachments: [{ filename: "map.pdf" }] },
  };
  expect(await hook(reply, signed("another body"))).toBe(401);
  expect(await hook({ ...reply, data: { ...reply.data, attachments: [] } })).toBe(200);
  expect(await hook({ type: "email.bounced", data: { email_id: "x", tags: { recipient: people.find(({ address }) => address === ben)!.id } } })).toBe(200);

  await page.reload();
  await expect(table).toContainText("Bounced: Ben Example");
  await expect(table.getByRole("rowheader").nth(1)).toContainText("Asha Example");
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "All emails" }).click();
  const row = page.getByRole("table", { name: "Email conversations" }).getByRole("row").filter({ hasText: "Plan for Friday" });
  await expect(row).toContainText("Asha Example, Ben Example");
  await expect(page.getByText("86 left to send today.")).toBeVisible();
  await expectNoSidewaysScroll(page);

  // The admin answers from Gmail, then someone pretends to be them, then the daily limit is reached.
  const [{ token }] = await sql<{ token: string }>("select token from public.email_reply_addresses a join public.email_conversations c on c.id = conversation_id where project_id = $1", [projectId]);
  const [{ email: from }] = await sql<{ email: string }>("select email from public.profiles where id = $1", [manager]);
  const to = `reply+${token}@team.nasken.ai`;
  const answer = async (messageId: string, more: object = {}) => {
    const event = receivedEvent({ from, to, messageId });
    await page.request.post(`http://localhost:3199/store-email/${event.data.email_id}`, { data: { ...gmailAnswer({ from, to, messageId, text: "See you there." }), ...more } });
    expect(await hook(event)).toBe(200);
  };
  await answer("<answer-1@example.com>");
  await answer("<answer-2@example.com>", { authentication: { spf: "pass", dkim: "gray", dmarc: "fail" } });
  await sql(
    `insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, status, started_at, sent_at)
     select 'limit ' || n || $1, 'digest', $1::uuid, '2026-11-30', 'boss@example.com', $2, 'sent', now(), now() from generate_series(1, 100) n`,
    [projectId, manager],
  );
  await answer("<answer-3@example.com>");
  await page.reload();
  await expect(row).toContainText("1 held: daily limit");
  await row.getByRole("link").click();
  await expect(table.getByRole("row")).toHaveCount(6);
  await expect(table).toContainText("Not delivered: the sender couldn't be verified");
  await expect(table).toContainText("Held: daily limit");
  await expect(table).not.toContainText("See you there");
  await expectNoSidewaysScroll(page);

  await page.getByRole("link", { name: "All emails" }).click();
  await page.getByRole("link", { name: "Sent by the app" }).click();
  const byApp = page.getByRole("table", { name: "Emails sent by the app" });
  await expect(byApp.getByRole("row").nth(1)).toContainText("Weekly digest");
  await expect(byApp).toContainText("boss@example.com");
  await expectNoSidewaysScroll(page);

  await page.goto(`/employees/${ashaId}`);
  await expect(page.getByRole("table", { name: "Emails with Asha Example" }).getByRole("row")).toHaveCount(6);
  await expect(page.getByText("Ben Example")).toHaveCount(0);

  // Someone who can only view the project, and the team itself, see none of this.
  const viewer = await createUserWithRole("admin");
  await giveAccess(viewer, projectId, "view");
  await signInAs(context, viewer);
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole("navigation", { name: "Project pages" }).getByRole("link", { name: "Email" })).toHaveCount(0);
  for (const path of ["email", "email/new"]) {
    await page.goto(`/projects/${projectId}/${path}`);
    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  }
  await signInAs(context, await createAuthUser(asha));
  await page.goto(`/projects/${projectId}/email`);
  await expect(page.getByText("Plan for Friday")).toHaveCount(0);
});
