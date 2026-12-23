import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import type { FeedItem } from "@/lib/ical";
import type { Item } from "@/lib/timeline";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, sql, uniqueEmail } from "../helpers/database";

const zone = "Asia/Kolkata";
const today = todayIn(zone);
const day = addDays(today, 2);
let project: string;
let other: string;
let self: string;
let selfRecord: string;
let teammate: string;
let outsider: string;
let viewer: string;

const timeline = async (who: string | undefined, from = day, to = day) =>
  ((await apiClient(who).rpc("timeline", { p_from: from, p_to: to })).data as unknown as { items: Item[] } | null)?.items ?? [];

async function addPerson(projectId: string, name: string) {
  const email = uniqueEmail("cal");
  const record = await addEmployeeRow(projectId, name, { email, start: "2026-01-01" });
  return { record, id: await createAuthUser(email) };
}

const save = (who: string, fields: Record<string, unknown>) =>
  apiClient(who).rpc("save_event", { p_title: "Site visit", p_all_day: false, p_start: `${day}T15:00`, p_end: `${day}T16:00`, ...fields } as never);

beforeAll(async () => {
  project = await addProjectRow("Calendared", { timezone: zone });
  other = await addProjectRow("Elsewhere", { timezone: zone });
  const person = await addPerson(project, "Cara Calendar");
  self = person.id;
  selfRecord = person.record;
  teammate = (await addPerson(project, "Teo Team")).id;
  outsider = (await addPerson(other, "Odin Other")).id;
  viewer = await createUserWithRole("admin");
  await giveAccess(viewer, project, "view");
});
afterAll(() => db.end());

describe("events", () => {
  it("are saved in the person's own time, and changed only by them", async () => {
    const { data: id, error } = await save(self, { p_project_id: project, p_location: "Town hall", p_notes: "Bring boots" });
    expect(error).toBeNull();
    const [row] = await sql<{ start: string; end: string }>(
      "select to_char(start_at at time zone $2, 'YYYY-MM-DD HH24:MI') as start, to_char(end_at at time zone $2, 'YYYY-MM-DD HH24:MI') as end from public.events where id = $1",
      [id, zone],
    );
    expect(row).toEqual({ start: `${day} 15:00`, end: `${day} 16:00` });
    // Someone else's id finds nothing to change, and the table takes no rows straight from the API.
    expect((await save(teammate, { p_id: id, p_title: "Mine now" })).error?.code).toBe("PT404");
    await apiClient(teammate).from("events").delete().eq("id", id as string);
    expect(await sql("select title from public.events where id = $1", [id])).toEqual([{ title: "Site visit" }]);
    expect((await apiClient(self).from("events").insert({ title: "Direct" } as never)).error?.code).toBe("42501");
    expect((await save(self, { p_id: id, p_title: "Site visit, moved", p_start: `${day}T17:00`, p_end: `${day}T18:00` })).error).toBeNull();
    expect(await sql("select title from public.events where id = $1", [id])).toEqual([{ title: "Site visit, moved" }]);
  });

  it("end after they start, last at most 60 days, and take only the person's projects", async () => {
    expect((await save(self, { p_end: `${day}T15:00` })).error?.code).toBe("PT422");
    expect((await save(self, { p_all_day: true, p_start: `${day}T00:00`, p_end: `${addDays(day, -1)}T00:00` })).error?.code).toBe("PT422");
    expect((await save(self, { p_all_day: true, p_start: `${day}T00:00`, p_end: `${addDays(day, 61)}T00:00` })).error?.code).toBe("23514");
    expect((await save(self, { p_project_id: other })).error?.code).toBe("42501");
    expect((await apiClient(undefined).rpc("save_event", { p_title: "x", p_all_day: false, p_start: `${day}T15:00`, p_end: `${day}T16:00` })).error).not.toBeNull();
  });

  it("shared as busy show others a busy block, with nothing else about them", async () => {
    const { data: id } = await save(self, { p_title: "Dentist", p_project_id: project, p_location: "Clinic", p_notes: "Tooth", p_sharing: "everyone", p_as_busy: true });
    const busy = (await timeline(outsider)).find((item) => item.id === id);
    expect(busy).toMatchObject({ kind: "event", status: "busy", title: null, note: null, location: null, project: null, project_id: null, person: "Cara Calendar" });
    expect(JSON.stringify(busy)).not.toMatch(/Dentist|Clinic|Tooth|Calendared/);
    // The row itself would show everything, so it can't be read at all.
    expect((await apiClient(outsider).from("events").select("id").eq("id", id as string)).data).toEqual([]);
    expect((await timeline(self)).find((item) => item.id === id)).toMatchObject({ title: "Dentist", status: null, location: "Clinic" });
    // "As busy" means nothing for an event nobody else can see.
    const { data: hidden } = await save(self, { p_sharing: "private", p_as_busy: true });
    expect(await sql("select as_busy from public.events where id = $1", [hidden])).toEqual([{ as_busy: false }]);
  });

  it("follow the usual setting, including as busy, and change at once when it changes", async () => {
    await sql(
      `insert into public.sharing_settings (profile_id, kind, sharing, as_busy) values ($1, 'event', 'team', true)
       on conflict (profile_id, kind) do update set sharing = excluded.sharing, as_busy = excluded.as_busy`,
      [self],
    );
    const { data: id } = await save(self, { p_title: "Following" });
    expect((await timeline(teammate)).find((item) => item.id === id)).toMatchObject({ status: "busy", title: null });
    expect((await timeline(outsider)).some((item) => item.id === id)).toBe(false);
    await sql("update public.sharing_settings set as_busy = false where profile_id = $1 and kind = 'event'", [self]);
    expect((await timeline(teammate)).find((item) => item.id === id)).toMatchObject({ status: null, title: "Following" });
    expect((await apiClient(teammate).from("events").select("title").eq("id", id as string)).data).toEqual([{ title: "Following" }]);
    // Only events can be shared as busy.
    await expect(sql("update public.sharing_settings set as_busy = true where profile_id = $1 and kind = 'event' returning 1", [self])).resolves.toHaveLength(1);
    await expect(sql("insert into public.sharing_settings (profile_id, kind, sharing, as_busy) values ($1, 'to_do', 'team', true)", [teammate])).rejects.toThrow(/sharing_settings_busy_check/);
    await sql("update public.sharing_settings set sharing = 'private', as_busy = false where profile_id = $1 and kind = 'event'", [self]);
  });

  it("do not tell others whom they are shared with", async () => {
    await save(self, { p_title: "Chosen", p_sharing: "people", p_people: [outsider] });
    expect((await apiClient(outsider).from("events").select("shared_with")).error?.code).toBe("42501");
    expect(JSON.stringify(await timeline(outsider))).not.toContain("shared_with");
    // The owner's own copy carries what the form needs.
    const mine = (await timeline(self)).find((item) => item.title === "Chosen");
    expect(mine?.event).toMatchObject({ sharing: "people", shared_with: [outsider], as_busy: false });
  });
});

describe("the timeline with events", () => {
  it("has a timed item once, and an all-day event once on each of its days", async () => {
    const from = addDays(day, -3);
    const to = addDays(day, 3);
    const { data: timed } = await save(self, { p_title: "Once" });
    const { data: long } = await save(self, { p_title: "Away", p_all_day: true, p_start: `${addDays(day, -1)}T00:00`, p_end: `${addDays(day, 1)}T00:00` });
    await sql(
      `insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at, ended_at)
       values ($1, gen_random_uuid(), 'work', $2, $3::timestamp at time zone $4, $3::timestamp at time zone $4 + interval '1 hour')`,
      [self, project, `${day} 09:00`, zone],
    );
    const items = await timeline(self, from, to);
    expect(items.filter((item) => item.id === timed)).toHaveLength(1);
    expect(items.filter((item) => item.kind === "time" && item.own)).toHaveLength(1);
    expect(items.filter((item) => item.title === "Away").map(({ day: date }) => date)).toEqual([addDays(day, -1), day, addDays(day, 1)]);
    expect(items.filter((item) => item.title === "Away").every((item) => item.event?.id === long)).toBe(true);
    const ids = items.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the calendar link", () => {
  const feed = async (token: string) => (await sql<{ feed: FeedItem[] | null }>("select public.calendar_feed($1) as feed", [token]))[0].feed;

  it("is made, read and turned off only by its owner, and only a hash is kept", async () => {
    expect((await apiClient(self).rpc("calendar_link")).data).toBeNull();
    const { data: token } = await apiClient(self).rpc("new_calendar_link");
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect((await apiClient(self).rpc("calendar_link")).data).not.toBeNull();
    expect((await apiClient(teammate).rpc("calendar_link")).data).toBeNull();
    expect(JSON.stringify(await sql("select * from public.calendar_links where profile_id = $1", [self]))).not.toContain(token as string);
    // Nobody reads the table or the feed through the API.
    for (const who of [self, teammate, undefined]) {
      expect((await apiClient(who).from("calendar_links" as never).select("*")).data ?? []).toEqual([]);
      expect((await apiClient(who).rpc("calendar_feed", { p_token: token as string })).error).not.toBeNull();
    }
    await apiClient(self).rpc("stop_calendar_link");
    expect((await apiClient(self).rpc("calendar_link")).data).toBeNull();
  });

  it("has the person's own events and open to-dos and their project's meetings, and nobody else's", async () => {
    await save(self, { p_title: "In the feed" });
    await save(teammate, { p_title: "Teammate's, shared", p_sharing: "everyone" });
    await sql("insert into public.to_dos (profile_id, title, due_on) values ($1, 'Open to-do', $2), ($1, 'Done to-do', $2)", [self, day]);
    await sql("update public.to_dos set done = true where title = 'Done to-do' and profile_id = $1", [self]);
    await addMeetingRow(project, today, { time: "10:00" });
    const { data: token } = await apiClient(self).rpc("new_calendar_link");
    const items = (await feed(token as string)) ?? [];
    const titles = items.map(({ title }) => title);
    expect(titles).toContain("In the feed");
    expect(titles).toContain("Open to-do");
    expect(titles).not.toContain("Done to-do");
    expect(titles).not.toContain("Teammate's, shared");
    expect(items.some(({ kind, project: name }) => kind === "meeting" && name === "Calendared")).toBe(true);
    expect(items.find(({ title }) => title === "In the feed")?.start).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/);
  });

  it("stops working when replaced, turned off, or when its owner loses access", async () => {
    const { data: first } = await apiClient(self).rpc("new_calendar_link");
    expect(await feed(first as string)).not.toBeNull();
    const { data: second } = await apiClient(self).rpc("new_calendar_link");
    expect(await feed(first as string)).toBeNull();
    expect(await feed(second as string)).not.toBeNull();
    await apiClient(self).rpc("stop_calendar_link");
    expect(await feed(second as string)).toBeNull();
    const { data: third } = await apiClient(self).rpc("new_calendar_link");
    await sql("update public.employees set status = 'archived', archived_at = now() where id = $1", [selfRecord]);
    expect(await feed(third as string)).toBeNull();
    await sql("update public.employees set status = 'active', archived_at = null where id = $1", [selfRecord]);
    expect(await feed(third as string)).not.toBeNull();
    expect(await feed("0".repeat(64))).toBeNull();
  });
});

describe("a manager with View", () => {
  it("sees a private event of the project's people nowhere", async () => {
    const { data: id } = await save(self, { p_title: "Private", p_project_id: project });
    expect((await timeline(viewer)).some((item) => item.id === id)).toBe(false);
    expect((await apiClient(viewer).from("events").select("id").eq("id", id as string)).data).toEqual([]);
  });
});
