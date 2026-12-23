import { expect, it } from "vitest";
import { addressToOpen } from "@/lib/one-address";

const app = "https://attendance.example.org";
const open = (host: string | null, path = "/projects", method = "GET") => addressToOpen({ method, host, path }, app);

it("sends pages at any other address to the one where sign-in works", () => {
  expect(open("attendance-abc.vercel.app")).toBe(app);
  expect(open("attendance-abc.vercel.app", "/sign-in")).toBe(app);
  expect(open("attendance.example.org")).toBeNull();
  expect(open("Attendance.Example.org")).toBeNull();
});

it("leaves the daily job, the email service, calendars and submitted forms alone", () => {
  for (const path of ["/api/cron/emails", "/api/webhooks/resend", "/api/calendar/abc", "/api/auth/callback/google"]) {
    expect(open("attendance-abc.vercel.app", path)).toBeNull();
  }
  expect(open("attendance-abc.vercel.app", "/projects", "POST")).toBeNull();
  expect(open(null)).toBeNull();
  expect(addressToOpen({ method: "GET", host: "anything.example", path: "/" }, undefined)).toBeNull();
});
