import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { notifyOfAccessRequest } from "@/lib/access-request-email";
import { apiClient, createUserWithRole, db, SUPER_ADMIN_EMAIL } from "../helpers/database";

const realFetch = globalThis.fetch;
let emails: { to: string; text: string }[];
let answer: number;

beforeEach(() => {
  emails = [];
  answer = 200;
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("ACCESS_REQUEST_EMAIL_FROM", "Attendance <attendance@example.com>");
  // Nothing leaves this machine: calls to the email service are caught here.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== "https://api.resend.com/emails") return realFetch(input, init);
    emails.push(JSON.parse(String(init?.body)));
    return new Response("{}", { status: answer });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => db.end());

const notify = (userId: string) => notifyOfAccessRequest(apiClient(userId), userId, "https://attendance.example.com");

it("emails the super admin once for each pending user", async () => {
  const id = await createUserWithRole("pending");
  await notify(id);
  await notify(id);
  expect(emails).toHaveLength(1);
  expect(emails[0].to).toBe(SUPER_ADMIN_EMAIL);
  expect(emails[0].text).toContain("Test Person (pending-");
  expect(emails[0].text).toContain("https://attendance.example.com/managers");
});

it("sends nothing for other roles or when it is switched off", async () => {
  for (const role of ["admin", "rejected", "revoked"] as const) await notify(await createUserWithRole(role));
  vi.stubEnv("RESEND_API_KEY", "");
  const pending = await createUserWithRole("pending");
  await notify(pending);
  expect(emails).toEqual([]);
  // Switching it on later still announces that person.
  vi.stubEnv("RESEND_API_KEY", "test-key");
  await notify(pending);
  expect(emails).toHaveLength(1);
});

it("never blocks sign-in, and logs no personal details, when sending fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  answer = 500;
  await expect(notify(await createUserWithRole("pending"))).resolves.toBeUndefined();
  expect(log.mock.calls).toEqual([["Access request email not sent:", "email service answered 500"]]);
});
