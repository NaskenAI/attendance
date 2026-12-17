import { describe, expect, it } from "vitest";
import {
  breakdown, describeRange, formatClock, formatDifference, formatMinutes, formatSpan, mySlices, parseRange, parseTarget, previousRange,
  summarise, targetKey, teamGrid, teamRanges, myRanges, toSeries, wholeMonths, wholeWeeks, type MyEntry, type MyTime,
} from "@/lib/time";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const entry = (kind: MyEntry["kind"], target: string, days: [string, number][]): MyEntry => ({
  id: "x", kind, project_id: target === A ? A : null, label_id: target === B ? B : null, start: "", end: "", note: null,
  manual: false, edited: false, locked: false, sharing: null, shared_with: [], days: days.map(([day, minutes]) => ({ day, minutes })),
});

/*
 * Two weeks, worked out by hand. 2026-12-07 and 2026-12-14 are Mondays.
 *   Mon 7   9:00–17:00 on A, with an hour's break            420 min
 *   Wed 9   10:00–16:00 on B                                 360 min
 *   Mon 14  9:30–17:30 on A, with half an hour's break       450 min
 *   Tue 15  22:00–02:00 on A: 120 min here, 120 min on Wed 16
 *   Thu 3   9:00–10:00 on A, in the week before               60 min
 */
const time: MyTime = {
  timezone: "Asia/Kolkata",
  entries: [
    entry("work", A, [["2026-12-03", 60]]),
    entry("work", A, [["2026-12-07", 180]]),
    entry("break", "", [["2026-12-07", 60]]),
    entry("work", A, [["2026-12-07", 240]]),
    entry("work", B, [["2026-12-09", 360]]),
    entry("work", A, [["2026-12-14", 450]]),
    entry("break", "", [["2026-12-14", 30]]),
    entry("work", A, [["2026-12-15", 120], ["2026-12-16", 120]]),
  ],
  shifts: [
    { start: "2026-12-03T09:00", end: "2026-12-03T10:00" },
    { start: "2026-12-07T09:00", end: "2026-12-07T17:00" },
    { start: "2026-12-09T10:00", end: "2026-12-09T16:00" },
    { start: "2026-12-14T09:30", end: "2026-12-14T17:30" },
    { start: "2026-12-15T22:00", end: "2026-12-16T02:00" },
  ],
  things: [{ project_id: A, label_id: null, name: "Alpha" }, { project_id: null, label_id: B, name: "Planning" }],
};
const twoWeeks = { from: "2026-12-07", to: "2026-12-20" };

describe("the summary", () => {
  it("matches the figures worked out by hand", () => {
    const summary = summarise(time, twoWeeks, "2026-12-21", { daily: 300, weekly: 900 });
    expect(summary).toMatchObject({
      worked: 1470, // 420 + 360 + 450 + 120 + 120
      breaks: 90,
      daysWorked: 5,
      perDay: 294, // 1470 / 5
      weeks: 2,
      perWeek: 735, // (780 + 690) / 2
      longest: { day: "2026-12-14", minutes: 450 },
      shortest: { day: "2026-12-15", minutes: 120 },
      before: { from: "2026-11-23", to: "2026-12-06", worked: 60, change: 1410 },
      overDaily: -30, // 1470 - 5 × 300
      overWeekly: -330, // 1470 - 2 × 900
    });
    // Starts: 9:00, 10:00, 9:30 and 22:00. Ends: 17:00, 16:00, 17:30 and 2:00 am the next day, which is 26:00.
    expect(summary.start).toBe((540 + 600 + 570 + 1320) / 4);
    expect(summary.finish).toBe((1020 + 960 + 1050 + 1560) / 4);
  });

  it("compares a range that is still running with as many days before it", () => {
    // Tuesday of the second week: Monday and Tuesday, against the Monday and Tuesday a week earlier.
    expect(summarise(time, { from: "2026-12-14", to: "2026-12-20" }, "2026-12-15")).toMatchObject({
      before: { from: "2026-12-07", to: "2026-12-08", worked: 420, change: 570 - 420 },
      weeks: 0,
      perWeek: null,
      overDaily: null,
    });
  });

  it("does not call today a short day while the clock is running", () => {
    const running = { ...time, entries: time.entries.map((item, index, all) => (index === all.length - 1 ? { ...item, end: null } : item)) };
    const until = (today: string) => summarise(running, { from: "2026-12-14", to: "2026-12-20" }, today).shortest;
    expect(until("2026-12-16")).toEqual({ day: "2026-12-15", minutes: 120 });
    expect(until("2026-12-15")).toEqual({ day: "2026-12-16", minutes: 120 });
  });

  it("has no averages for a range without work, and no finish for a shift still running", () => {
    expect(summarise(time, { from: "2026-12-01", to: "2026-12-02" }, "2026-12-21")).toMatchObject({
      worked: 0, daysWorked: 0, perDay: null, perWeek: null, start: null, finish: null, longest: null, shortest: null,
    });
    const running = { ...time, shifts: [{ start: "2026-12-16T09:00", end: "2026-12-16T11:00" }, { start: "2026-12-16T12:00", end: null }] };
    expect(summarise(running, { from: "2026-12-16", to: "2026-12-16" }, "2026-12-16")).toMatchObject({ start: 540, finish: null });
  });

  it("gives each thing its total and share, and a colour that does not depend on the range", () => {
    const series = toSeries(time.things.map((thing) => ({ key: targetKey(thing), name: thing.name })));
    expect(breakdown(mySlices(time), series, twoWeeks)).toMatchObject([
      { name: "Alpha", minutes: 1110, share: 76, colour: 1 },
      { name: "Planning", minutes: 360, share: 24, colour: 2 },
    ]);
    expect(breakdown(mySlices(time), series, { from: "2026-12-09", to: "2026-12-09" })).toMatchObject([{ name: "Planning", share: 100, colour: 2 }]);
    const many = toSeries(Array.from({ length: 9 }, (_, index) => ({ key: String(index), name: String(index) })));
    expect(many.map(({ colour }) => colour)).toEqual([1, 2, 3, 4, 5, 6, 7, 0, 0]);
  });
});

describe("the managers' table", () => {
  const data = {
    people: [{ id: "p", name: "Priya" }, { id: "a", name: "Arun" }, { id: "n", name: "Nobody" }],
    projects: [],
    days: [
      { person: "p", project: A, day: "2026-12-07", minutes: 100 },
      { person: "p", project: B, day: "2026-12-07", minutes: 20 },
      { person: "p", project: A, day: "2026-12-14", minutes: 60 },
      { person: "a", project: A, day: "2026-12-16", minutes: 45 },
    ],
  };
  it("totals by day, week and month, and averages whole weeks and months only", () => {
    const week = teamGrid(data, twoWeeks, "week", "2026-12-21");
    expect(week.columns).toEqual(["2026-12-07", "2026-12-14"]);
    expect(week.rows).toEqual([
      { id: "a", name: "Arun", cells: [0, 45], total: 45, average: 22.5 },
      { id: "p", name: "Priya", cells: [120, 60], total: 180, average: 90 },
    ]);
    // Per day worked, and the second week is not over yet.
    expect(teamGrid(data, twoWeeks, "day", "2026-12-16").rows[1]).toMatchObject({ total: 180, average: 90 });
    expect(teamGrid(data, twoWeeks, "week", "2026-12-16").rows.map(({ average }) => average)).toEqual([0, 120]);
    expect(teamGrid(data, twoWeeks, "month", "2026-12-21").rows[1]).toMatchObject({ cells: [180], average: null });
    expect(teamGrid(data, { from: "2026-12-01", to: "2026-12-31" }, "month", "2027-01-01").rows[1].average).toBe(180);
  });
});

describe("ranges", () => {
  const today = "2026-12-16";
  it.each([
    ["today", "2026-12-16", "2026-12-16"],
    ["this-week", "2026-12-14", "2026-12-20"],
    ["this-month", "2026-12-01", "2026-12-31"],
    ["last-month", "2026-11-01", "2026-11-30"],
  ])("%s", (period, from, to) => expect(parseRange({ period }, myRanges, today)).toEqual({ period, from, to }));

  it("reads custom dates in either order, and at most a year", () => {
    expect(parseRange({ period: "last-week" }, teamRanges, today)).toMatchObject({ from: "2026-12-07", to: "2026-12-13" });
    expect(parseRange({ period: "custom", from: "2026-12-10", to: "2026-12-01" }, myRanges, today)).toMatchObject({ from: "2026-12-01", to: "2026-12-10" });
    expect(parseRange({ period: "custom", from: "2020-01-01", to: "2026-12-01" }, myRanges, today)).toMatchObject({ from: "2020-01-01", to: "2020-12-31" });
    expect(parseRange({ period: "toString", from: "x" }, myRanges, today).period).toBe("this-week");
    expect(parseRange({ period: "last-month" }, myRanges, "2027-01-31")).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(parseRange({ period: "this-month" }, myRanges, "2028-02-10")).toMatchObject({ from: "2028-02-01", to: "2028-02-29" });
  });

  it("knows the range before, and which weeks and months are whole", () => {
    expect(previousRange({ from: "2026-11-01", to: "2026-11-30" }, today)).toEqual({ from: "2026-10-02", to: "2026-10-31", upTo: "2026-11-30" });
    expect(previousRange({ from: today, to: today }, today)).toMatchObject({ from: "2026-12-15", to: "2026-12-15" });
    expect(wholeWeeks({ from: "2026-12-01", to: "2026-12-31" }, "2027-01-01")).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    expect(wholeWeeks({ from: "2026-12-07", to: "2026-12-13" }, "2026-12-13")).toEqual([]);
    expect(wholeMonths({ from: "2026-10-15", to: "2026-12-31" }, "2026-12-31")).toEqual(["2026-11-01"]);
  });
});

describe("words", () => {
  it("writes times, differences and spans", () => {
    expect([0, 45, 60, 425].map(formatMinutes)).toEqual(["0 min", "45 min", "1 h", "7 h 5 min"]);
    expect([0.2, 30, -90].map((minutes) => formatDifference(minutes))).toEqual(["The same", "30 min more", "1 h 30 min less"]);
    expect([569.6, 1560, 0].map(formatClock)).toEqual(["9:30 am", "2:00 am", "12:00 am"]);
    expect(formatSpan("2026-12-15T22:00", "2026-12-16T02:00")).toBe("10:00 pm – 2:00 am, 16 Dec 2026");
    expect(formatSpan("2026-12-15T09:00", null)).toBe("9:00 am – now");
    expect(describeRange({ from: "2026-12-14", to: "2026-12-20" })).toBe("14–20 Dec 2026");
  });

  it("reads back what a choice stands for, and nothing else", () => {
    for (const target of [{ project_id: A, label_id: null }, { project_id: null, label_id: B }]) expect(parseTarget(targetKey(target))).toEqual(target);
    for (const bad of ["break", "", "project:1", `other:${A}`, `project:${A}:x`]) expect(parseTarget(bad)).toBeNull();
  });
});
