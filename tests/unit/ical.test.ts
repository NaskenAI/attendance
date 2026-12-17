import { describe, expect, it } from "vitest";
import { toICalendar, type FeedItem } from "@/lib/ical";

const now = new Date("2026-12-17T10:00:00.123Z");
const item = (more: Partial<FeedItem>): FeedItem => ({
  kind: "event", id: "1", title: "Visit", project: null, start: null, end: null, day: null, last_day: null, note: null, location: null, ...more,
});
const lines = (...items: FeedItem[]) => toICalendar(items, now).split("\r\n");

describe("the calendar file", () => {
  it("has a calendar around its events, with every line ended as the format asks", () => {
    const text = toICalendar([item({ start: "2026-12-18T04:30:00Z", end: "2026-12-18T05:30:00Z" })], now);
    expect(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    expect(text).toContain("UID:event-1@attendance\r\nDTSTAMP:20261217T100000Z\r\nDTSTART:20261218T043000Z\r\nDTEND:20261218T053000Z\r\nSUMMARY:Visit\r\n");
  });
  it("ends whole days on the day after", () => {
    expect(lines(item({ day: "2026-12-30", last_day: "2026-12-31" }))).toEqual(
      expect.arrayContaining(["DTSTART;VALUE=DATE:20261230", "DTEND;VALUE=DATE:20270101"]),
    );
  });
  it("names meetings and to-dos, and only to-dos leave the time free", () => {
    const meeting = lines(item({ kind: "meeting", id: "a 2026-12-18", title: null, project: "Maps", start: "2026-12-18T04:30:00Z" }));
    expect(meeting).toEqual(expect.arrayContaining(["SUMMARY:Maps meeting", "DURATION:PT30M", "TRANSP:OPAQUE", "UID:meeting-a-2026-12-18@attendance"]));
    expect(lines(item({ kind: "to_do", day: "2026-12-18", last_day: "2026-12-18" }))).toEqual(expect.arrayContaining(["SUMMARY:To do: Visit", "TRANSP:TRANSPARENT"]));
  });
  it("cannot be broken out of by what people write", () => {
    const text = lines(item({ title: "A, b; c\\d", note: "One\r\nEND:VEVENT\nBEGIN:VEVENT", location: "Hall\rX:1", day: "2026-12-18", last_day: "2026-12-18" }));
    expect(text).toEqual(expect.arrayContaining(["SUMMARY:A\\, b\\; c\\\\d", "DESCRIPTION:One\\nEND:VEVENT\\nBEGIN:VEVENT", "LOCATION:Hall\\nX:1"]));
    expect(text.filter((line) => line === "END:VEVENT")).toHaveLength(1);
  });
  it("folds long lines by bytes, without splitting a character", () => {
    const title = "नमस्ते ".repeat(20).trim();
    const text = toICalendar([item({ title, day: "2026-12-18", last_day: "2026-12-18" })], now);
    for (const line of text.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(text.replaceAll("\r\n ", "")).toContain(`SUMMARY:${title}`);
  });
});
