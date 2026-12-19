import { expect, it } from "vitest";
import { addDays, formatDate, formatDateTime, formatMonth, formatWeek, meetingName, nowIn, shortZone, timeForViewer, todayIn, zonedInstant, zoneName } from "@/lib/dates";
import { describeSchedule, scheduleSentence } from "@/lib/schedule";

it("formats dates the Indian way in the given timezone", () => {
  expect(formatDate("2026-12-16T10:00:00Z", "Asia/Kolkata")).toBe("16 Dec 2026");
  expect(formatDate("2026-09-05T10:00:00Z", "Asia/Kolkata")).toBe("5 Sep 2026");
  // 19:00 UTC is already the next day in India.
  expect(formatDate("2026-12-31T19:00:00Z", "Asia/Kolkata")).toBe("1 Jan 2027");
  expect(formatDate("2026-12-31T19:00:00Z", "UTC")).toBe("31 Dec 2026");
});

it("names the timezone with every time", () => {
  expect(formatDateTime("2026-12-31T19:00:00Z", "Asia/Kolkata")).toBe("1 Jan 2027, 12:30 am Kolkata time");
  expect(formatDateTime("2026-12-31T19:00:00Z", "America/New_York")).toBe("31 Dec 2026, 2:00 pm New York time");
  expect(zoneName("America/Argentina/Buenos_Aires")).toBe("Buenos Aires time");
  expect(zoneName("UTC")).toBe("UTC");
});

it("finds today's date in the project timezone", () => {
  const now = new Date("2026-12-31T19:00:00Z");
  expect(todayIn("Asia/Kolkata", now)).toBe("2027-01-01");
  expect(todayIn("America/New_York", now)).toBe("2026-12-31");
});

it("moves dates across month, year and leap-day boundaries", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
});

it("names weeks, months and meetings", () => {
  expect(formatWeek("2026-12-14")).toBe("14–20 Dec 2026");
  expect(formatWeek("2026-11-30")).toBe("30 Nov – 6 Dec 2026");
  expect(formatWeek("2026-12-28")).toBe("28 Dec 2026 – 3 Jan 2027");
  expect(formatMonth("2026-12-01")).toBe("Dec 2026");
  expect(meetingName("2026-12-16", "17:09")).toBe("16 Dec 2026, 5:09 pm");
  expect(meetingName("2026-09-05", "00:05:00")).toBe("5 Sep 2026, 12:05 am");
  expect(meetingName("2026-12-16", "12:00")).toBe("16 Dec 2026, 12:00 pm");
});

it("finds the current date and time in the project timezone", () => {
  const now = new Date("2026-12-31T19:05:00Z");
  expect(nowIn("Asia/Kolkata", now)).toEqual({ date: "2027-01-01", time: "00:35" });
  expect(nowIn("UTC", now)).toEqual({ date: "2026-12-31", time: "19:05" });
});

it("describes schedules", () => {
  expect(describeSchedule([1, 2, 3, 4, 5], "09:30:00", "Asia/Kolkata")).toBe("Monday to Friday at 9:30 am Kolkata time");
  expect(describeSchedule([5, 1, 3], "16:00", "Europe/London")).toBe("Monday, Wednesday and Friday at 4:00 pm London time");
  expect(describeSchedule([6, 7], "16:00", "UTC")).toBe("Saturday and Sunday at 4:00 pm UTC");
  expect(describeSchedule([2], "16:00", "UTC")).toBe("Tuesday at 4:00 pm UTC");
  expect(scheduleSentence([1, 2, 3, 4, 5, 6, 7], "16:00", "UTC")).toBe("Meets every day at 4:00 pm UTC.");
  expect(scheduleSentence([], null, "UTC")).toBe("No regular meetings.");
  expect(describeSchedule([], "16:00", "UTC")).toBe("No regular meetings");
});

it("finds the instant of a wall-clock time in a zone, also on the day the clocks change", () => {
  expect(zonedInstant("2026-12-18", "18:00", "Asia/Kolkata").toISOString()).toBe("2026-12-18T12:30:00.000Z");
  expect(zonedInstant("2026-07-01", "09:00", "Europe/London").toISOString()).toBe("2026-07-01T08:00:00.000Z");
  expect(zonedInstant("2026-03-08", "12:00", "America/New_York").toISOString()).toBe("2026-03-08T16:00:00.000Z");
});

it("names zones briefly", () => {
  expect(shortZone("Asia/Kolkata", new Date("2026-12-18T00:00:00Z"))).toBe("IST");
  expect(shortZone("Europe/London", new Date("2026-07-01T00:00:00Z"))).toBe("BST");
  expect(shortZone("America/New_York", new Date("2026-12-18T00:00:00Z"))).toBe("EST");
});

it("shows a meeting time in the viewer's zone, with the project's in brackets only when it differs", () => {
  expect(timeForViewer("2026-12-18", "18:00:00", "Asia/Kolkata", "Asia/Kolkata")).toBe("6:00 pm");
  expect(timeForViewer("2026-12-18", "18:00", "Asia/Kolkata", "Europe/London")).toBe("12:30 pm (6:00 pm IST)");
  expect(timeForViewer("2026-12-18", "06:00", "Asia/Kolkata", "America/New_York")).toBe("Thu 17 Dec 7:30 pm (6:00 am IST)");
  // Different names, the same clock.
  expect(timeForViewer("2026-12-18", "10:00", "Europe/London", "UTC")).toBe("10:00 am");
});
