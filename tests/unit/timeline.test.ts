import { describe, expect, it } from "vitest";
import { groupToDos } from "@/lib/to-dos";
import { describeView, itemsOn, parseTimeline, placeOnDay, rangeOf, titleOf, toLanes, whenOf, type Item } from "@/lib/timeline";

const base: Item = {
  kind: "time", id: "1", own: true, person_id: null, person: null, project_id: null, project: null, title: null,
  start: null, end: null, day: null, note: null, status: null, link: null,
};
const item = (more: Partial<Item>): Item => ({ ...base, ...more });
const id = "0b8f1a54-7a44-4c7e-9b58-0a1a3f1c2d3e";

describe("the timeline's address", () => {
  it("falls back to today and the day view", () => {
    expect(parseTimeline({ view: "year", date: "soon", person: "x", kind: "y", project: ["a"] }, "2026-12-17")).toEqual({ view: "day", date: "2026-12-17" });
    expect(parseTimeline({ view: "week", person: "me", project: id, kind: "to_do" }, "2026-12-17")).toEqual({
      view: "week", date: "2026-12-17", person: "me", project: id, kind: "to_do",
    });
  });
  it("shows the week from Monday to Sunday", () => {
    expect(rangeOf({ view: "week", date: "2026-12-17" })).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(describeView({ view: "week", date: "2026-12-30" })).toBe("28 Dec 2026 – 3 Jan 2027");
    expect(describeView({ view: "day", date: "2026-12-17" })).toBe("17 Dec 2026");
  });
});

describe("lanes", () => {
  const items = [
    item({ id: "a", person_id: "p2", person: "Zoe", own: false, project_id: "x" }),
    item({ id: "b", kind: "to_do", title: "Mine" }),
    item({ id: "c", person_id: "p1", person: "Ann", own: false, kind: "to_do" }),
    item({ id: "d", kind: "meeting", project_id: "x", own: false }),
  ];
  const names = (filter: Parameters<typeof toLanes>[1]) => toLanes(items, filter).map(({ name, items: list }) => [name, list.map((one) => one.id).join("")]);
  it("put the viewer first, with their projects' meetings, and then others by name", () => {
    expect(names({})).toEqual([["Me", "bd"], ["Ann", "c"], ["Zoe", "a"]]);
  });
  it("can be filtered by project, person and kind", () => {
    expect(names({ project: "x" })).toEqual([["Me", "d"], ["Zoe", "a"]]);
    expect(names({ person: "p1" })).toEqual([["Ann", "c"]]);
    expect(names({ person: "me" })).toEqual([["Me", "bd"]]);
    expect(names({ kind: "to_do" })).toEqual([["Me", "b"], ["Ann", "c"]]);
  });
});

describe("placing items on a day", () => {
  const day = "2026-12-16";
  const place = (list: Partial<Item>[], now = "2026-12-16T23:00") => placeOnDay(list.map(item), day, now).map(({ item: one, row, start, width }) => [one.id, row, start, width]);
  it("puts what overlaps on rows of its own, and reuses a row that is free", () => {
    expect(
      place([
        { id: "a", start: `${day}T09:00`, end: `${day}T11:00` },
        { id: "b", start: `${day}T10:00`, end: `${day}T12:00` },
        { id: "c", start: `${day}T11:00`, end: `${day}T12:00` },
      ]),
    ).toEqual([["a", 0, 540, 120], ["b", 1, 600, 120], ["c", 0, 660, 60]]);
  });
  it("cuts off what goes past midnight, and leaves out other days", () => {
    expect(
      place([
        { id: "night", start: "2026-12-15T22:00", end: `${day}T02:00` },
        { id: "late", start: `${day}T23:00`, end: "2026-12-17T01:00" },
        { id: "until midnight", start: "2026-12-15T20:00", end: `${day}T00:00` },
        { id: "tomorrow", start: "2026-12-17T09:00", end: "2026-12-17T10:00" },
      ]),
    ).toEqual([["night", 0, 0, 120], ["late", 0, 1380, 60]]);
  });
  it("draws a running item up to now, and gives a meeting room for its name", () => {
    expect(place([{ id: "run", start: `${day}T09:00`, status: "running" }], `${day}T10:30`)).toEqual([["run", 0, 540, 90]]);
    expect(place([{ id: "meet", kind: "meeting", start: `${day}T23:50` }])).toEqual([["meet", 0, 1350, 90]]);
  });
  const now = `${day}T23:00`;
  it("does not carry something still running into days that have not come yet", () => {
    const list = [item({ id: "run", start: "2026-12-15T22:00", status: "running" }), item({ id: "meet", kind: "meeting", start: "2026-12-15T22:00", status: "held" })];
    expect(["2026-12-15", day, "2026-12-17", "2026-12-18"].map((on) => itemsOn(list, on, now).map((one) => one.id))).toEqual([["run", "meet"], ["run"], [], []]);
  });
  it("lists a night shift on both days of a week, and nothing on the day it only ends at midnight", () => {
    const list = [item({ id: "night", start: "2026-12-15T22:00", end: `${day}T02:00` }), item({ id: "eve", start: "2026-12-15T20:00", end: `${day}T00:00` }), item({ id: "due", kind: "to_do", day })];
    expect(itemsOn(list, day, now).map((one) => one.id)).toEqual(["night", "due"]);
    expect(itemsOn(list, "2026-12-15", now).map((one) => one.id)).toEqual(["night", "eve"]);
  });
});

it("names items without giving away a label", () => {
  expect(titleOf(item({ own: false }))).toBe("Working");
  expect(titleOf(item({ title: "Planning" }))).toBe("Planning");
  expect(titleOf(item({ kind: "meeting", project: "Maps" }))).toBe("Maps meeting");
  expect(whenOf(item({ start: "2026-12-16T09:00", end: "2026-12-16T10:00" }))).toBe("16 Dec 2026, 9:00 am – 10:00 am");
  expect(whenOf(item({ kind: "to_do", day: "2026-12-16" }))).toBe("16 Dec 2026");
});

it("groups to-dos by when they are due", () => {
  const list = [["2026-12-16", false], ["2026-12-17", false], ["2026-12-18", false], [null, false], ["2026-12-01", true]].map(([due_on, done]) => ({ due_on, done }) as { due_on: string | null; done: boolean });
  expect(groupToDos(list, "2026-12-17").map(({ name, items }) => [name, items.length])).toEqual([["Overdue", 1], ["Today", 1], ["Upcoming", 1], ["No date", 1], ["Done", 1]]);
  expect(groupToDos(list.slice(0, 1), "2026-12-17")).toHaveLength(1);
});
