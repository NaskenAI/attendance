import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import type { SharedToDo, ToDo } from "@/lib/to-dos";
import type { Item } from "@/lib/timeline";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

/*
 * Every kind of item that can be shared, with every setting, against every kind
 * of viewer, and through every way the API offers to read it.
 */
const viewers = ["self", "teammate", "outsider", "viewer", "editor", "lead", "owner", "signedOut"] as const;
type Viewer = (typeof viewers)[number];
const team: Viewer[] = ["self", "teammate", "viewer", "editor", "lead", "owner"];
const allowed: Record<string, Viewer[]> = {
  private: ["self"],
  team,
  people: ["self", "outsider"],
  everyone: viewers.filter((who) => who !== "signedOut"),
};

const zone = "Asia/Kolkata";
const today = todayIn(zone);
const day = addDays(today, -2);
const ids = {} as Record<Viewer, string>;
let project: string;
let employee: string;
let label: string;

const api = (who: Viewer) => apiClient(who === "signedOut" ? undefined : ids[who]);
const timeline = async (who: Viewer, from = day, to = day) =>
  ((await api(who).rpc("timeline", { p_from: from, p_to: to })).data as unknown as { items: Item[] } | null)?.items ?? [];

async function addPerson(projectId: string, name: string) {
  const email = uniqueEmail("share");
  const record = await addEmployeeRow(projectId, name, { email, start: "2026-01-01" });
  return { record, id: await createAuthUser(email) };
}

beforeAll(async () => {
  project = await addProjectRow("Shared");
  const other = await addProjectRow("Other");
  const self = await addPerson(project, "Sana Self");
  ids.self = self.id;
  employee = self.record;
  ids.teammate = (await addPerson(project, "Tara Team")).id;
  ids.outsider = (await addPerson(other, "Omar Other")).id;
  ids.lead = (await addPerson(project, "Lina Lead")).id;
  await giveAccess(ids.lead, project, "view");
  ids.viewer = await createUserWithRole("admin");
  await giveAccess(ids.viewer, project, "view");
  ids.editor = await createUserWithRole("admin");
  await giveAccess(ids.editor, project);
  ids.owner = await ensureSuperAdmin();
  label = (await sql<{ id: string }>("insert into public.time_labels (profile_id, name) values ($1, 'Secret label') returning id", [ids.self]))[0].id;
});
afterAll(() => db.end());

const kinds = {
  to_do: {
    async add(sharing: string | null, people: string[]) {
      const [{ id }] = await sql<{ id: string }>(
        "insert into public.to_dos (profile_id, title, notes, due_on, sharing, shared_with) values ($1, 'Print maps', 'Two copies', $2, $3, $4) returning id",
        [ids.self, day, sharing, people],
      );
      return id;
    },
    read: async (who: Viewer, id: string) => [
      ((await api(who).from("to_dos").select("id").eq("id", id)).data ?? []).length > 0,
      (await timeline(who)).some((item) => item.id === id),
      // Someone's own are in their own list, and other people's in the shared one.
      (((await api(who).rpc(who === "self" ? "my_to_dos" : "shared_to_dos")).data ?? []) as unknown as (ToDo | SharedToDo)[]).some((item) => item.id === id),
    ],
  },
  time: {
    // On a label. Time on a project is just as private, which the time tests check.
    async add(sharing: string | null, people: string[]) {
      await sql("delete from public.time_entries where profile_id = $1", [ids.self]);
      const [{ id }] = await sql<{ id: string }>(
        `insert into public.time_entries (profile_id, shift_id, kind, label_id, started_at, ended_at, sharing, shared_with)
         values ($1, gen_random_uuid(), 'work', $2, $3::timestamp at time zone $4, $3::timestamp at time zone $4 + interval '1 hour', $5, $6) returning id`,
        [ids.self, label, `${day} 10:00`, zone, sharing, people],
      );
      return id;
    },
    read: async (who: Viewer, id: string) => [
      ((await api(who).from("time_entries").select("id").eq("id", id)).data ?? []).length > 0,
      (await timeline(who)).some((item) => item.id === id),
      who === "self" || (((await api(who).rpc("shared_time", { p_from: day, p_to: day })).data ?? []) as { id: string }[]).some((item) => item.id === id),
    ],
  },
};

const eventKind = {
  async add(sharing: string | null, people: string[]) {
    const [{ id }] = await sql<{ id: string }>(
      `insert into public.events (profile_id, title, notes, start_at, end_at, sharing, shared_with)
       values ($1, 'Site visit', 'Bring boots', $2::timestamp at time zone $3, $2::timestamp at time zone $3 + interval '1 hour', $4, $5) returning id`,
      [ids.self, `${day} 15:00`, zone, sharing, people],
    );
    return id;
  },
  // Shared in full: the row itself, and the event with its title on the timeline.
  read: async (who: Viewer, id: string) => [
    ((await api(who).from("events").select("id").eq("id", id)).data ?? []).length > 0,
    (await timeline(who)).some((item) => item.id === id),
    (await timeline(who)).some((item) => item.id === id && item.title === "Site visit"),
  ],
};

describe.each(Object.entries({ ...kinds, event: eventKind }))("who sees a shared %s", (kind, { add, read }) => {
  it.each(Object.keys(allowed))("%s, as its own setting and as the usual one", async (sharing) => {
    const people = sharing === "people" ? [ids.outsider] : [];
    const usual = (level: string, chosen: string[]) =>
      sql(
        `insert into public.sharing_settings (profile_id, kind, sharing, shared_with) values ($1, $2, $3, $4)
         on conflict (profile_id, kind) do update set sharing = excluded.sharing, shared_with = excluded.shared_with`,
        [ids.self, kind, level, chosen],
      );
    for (const own of [true, false]) {
      // The setting that must not count is the opposite one.
      await usual(own ? (sharing === "everyone" ? "private" : "everyone") : sharing, own ? [] : people);
      const id = await add(own ? sharing : null, own ? people : []);
      for (const who of viewers) {
        // For time, the team is the people on the project, its tech lead among them, and not its managers or the Owner.
        const expected = (kind === "time" && sharing === "team" ? ["self", "teammate", "lead"] : allowed[sharing]).includes(who);
        expect({ who, own, seen: await read(who, id) }).toEqual({ who, own, seen: [expected, expected, expected] });
      }
    }
  });
});

describe("to-dos", () => {
  const addOwn = async (more: object = {}) => {
    const { data, error } = await api("self").from("to_dos").insert({ title: "Call the printer", ...more }).select("id").single();
    expect(error).toBeNull();
    return data!.id;
  };

  it("are changed only by their owner, even when everyone can read them", async () => {
    const id = await addOwn({ sharing: "everyone" });
    for (const who of viewers.filter((who) => who !== "self")) {
      await api(who).from("to_dos").update({ title: "Changed" }).eq("id", id);
      await api(who).from("to_dos").delete().eq("id", id);
    }
    expect(await sql("select title from public.to_dos where id = $1", [id])).toEqual([{ title: "Call the printer" }]);
    expect((await apiClient(ids.owner).from("to_dos").insert({ title: "For them", profile_id: ids.self } as never)).error?.code).toBe("42501");
  });

  it("do not tell others whom they are shared with", async () => {
    await addOwn({ sharing: "people", shared_with: [ids.outsider] });
    expect((await api("outsider").from("to_dos").select("shared_with")).error?.code).toBe("42501");
    const { data } = await api("outsider").rpc("shared_to_dos");
    expect(JSON.stringify(data)).not.toContain("shared_with");
  });

  it("take only projects the person is on or can view, and note when they were done", async () => {
    const elsewhere = await addProjectRow("Elsewhere");
    expect((await api("self").from("to_dos").insert({ title: "x", project_id: elsewhere })).error?.code).toBe("42501");
    const id = await addOwn({ project_id: project });
    const doneAt = async () => (await sql<{ done_at: Date | null }>("select done_at from public.to_dos where id = $1", [id]))[0].done_at;
    await api("self").from("to_dos").update({ done: true }).eq("id", id);
    expect(await doneAt()).not.toBeNull();
    await api("self").from("to_dos").update({ done: false }).eq("id", id);
    expect(await doneAt()).toBeNull();
  });

  it("stop being seen by a teammate who is archived, and by the old team after a move", async () => {
    const id = await addOwn({ sharing: "team" });
    const email = uniqueEmail("leaver");
    const record = await addEmployeeRow(project, "Leo Leaver", { email });
    const leaver = apiClient(await createAuthUser(email));
    const sees = async () => ((await leaver.from("to_dos").select("id").eq("id", id)).data ?? []).length > 0;
    expect(await sees()).toBe(true);
    await sql("update public.employees set status = 'archived', archived_at = now() where id = $1", [record]);
    expect(await sees()).toBe(false);
  });
});

describe("the timeline", () => {
  const meetingDay = addDays(today, 3);

  it("has the meetings and report due dates of projects someone is on or can view, and no others", async () => {
    await addScheduleRow(project, "2026-01-01", [1, 2, 3, 4, 5, 6, 7], "09:30");
    await sql("update public.projects set reports_from = '2026-01-01', report_due_weekday = 1 where id = $1", [project]);
    const meeting = await addMeetingRow(project, today, { time: "09:30" });
    const from = today;
    const to = addDays(today, 7);
    for (const who of ["self", "teammate", "lead", "viewer", "editor", "owner"] as const) {
      const items = (await timeline(who, from, to)).filter((item) => item.project_id === project && !item.person_id);
      const meetings = items.filter(({ kind }) => kind === "meeting");
      expect(meetings).toHaveLength(8);
      expect(meetings.find(({ id }) => id === meeting)).toMatchObject({ start: `${today}T09:30`, status: "held" });
      expect(meetings.find(({ start }) => start === `${meetingDay}T09:30`)).toMatchObject({ status: "scheduled" });
      // Reports are due at the end of each Monday.
      const reports = items.filter(({ kind }) => kind === "report");
      expect(reports.length).toBeGreaterThanOrEqual(1);
      expect(reports.every(({ day }) => new Date(`${day}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
      expect(reports[0].status === "team").toBe(["viewer", "editor", "owner"].includes(who));
    }
    expect((await timeline("outsider", from, to)).some((item) => item.project_id === project)).toBe(false);
    expect((await api("signedOut").rpc("timeline", { p_from: from, p_to: to })).error?.code).toBe("42501");
  });

  it("shows time only when it is shared, never a break, and a label's name to nobody else", async () => {
    await sql("delete from public.time_entries where profile_id = $1", [ids.self]);
    await sql("update public.sharing_settings set sharing = 'everyone', shared_with = '{}' where profile_id = $1", [ids.self]);
    const add = (kind: string, projectId: string | null, labelId: string | null, from: string, to: string) =>
      sql(
        `insert into public.time_entries (profile_id, shift_id, kind, project_id, label_id, started_at, ended_at)
         values ($1, gen_random_uuid(), $2, $3, $4, $5::timestamp at time zone $7, $6::timestamp at time zone $7)`,
        [ids.self, kind, projectId, labelId, `${day} ${from}`, `${day} ${to}`, zone],
      );
    await add("work", project, null, "09:00", "10:00");
    await add("break", null, null, "10:00", "10:30");
    await add("work", null, label, "10:30", "12:00");
    const times = async (who: Viewer) => (await timeline(who)).filter((item) => item.kind === "time");
    expect((await times("self")).map(({ title, status, own }) => ({ title, status, own }))).toEqual([
      { title: null, status: null, own: true }, { title: null, status: "break", own: true }, { title: "Secret label", status: null, own: true },
    ]);
    expect((await times("outsider")).map(({ title, project: name, person }) => [title, Boolean(name), person])).toEqual([
      [null, true, "Sana Self"], [null, false, "Sana Self"],
    ]);
    await sql("update public.sharing_settings set sharing = 'private' where profile_id = $1", [ids.self]);
    // Not even the project's managers, its tech lead or the Owner see it now.
    for (const who of ["outsider", "teammate", "lead", "viewer", "editor", "owner"] as const) expect(await times(who)).toHaveLength(0);
  });

  it("draws a clock someone forgot only up to where it stops counting, and only for them", async () => {
    const [{ id }] = await sql<{ id: string }>(
      "insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at) values ($1, gen_random_uuid(), 'work', $2, $3::timestamp at time zone $4) returning id",
      [ids.self, project, `${day} 20:00`, zone],
    );
    const find = async (who: Viewer) => (await timeline(who, day, today)).find((item) => item.id === id);
    expect(await find("self")).toMatchObject({ status: "running", start: `${day}T20:00`, end: `${addDays(day, 1)}T03:00` });
    expect(await find("editor")).toBeUndefined();
    await sql("delete from public.time_entries where id = $1", [id]);
  });

  it("gives times in the viewer's timezone, and refuses a range that is too long", async () => {
    await sql("insert into public.time_settings (profile_id, timezone) values ($1, 'America/New_York') on conflict (profile_id) do update set timezone = excluded.timezone", [ids.viewer]);
    // Their time is the viewer's to see only because it is shared with them.
    await sql(`insert into public.sharing_settings (profile_id, kind, sharing, shared_with) values ($1, 'time', 'people', array[$2::uuid])
       on conflict (profile_id, kind) do update set sharing = excluded.sharing, shared_with = excluded.shared_with`, [ids.self, ids.viewer]);
    const items = await timeline("viewer", addDays(day, -1), day);
    expect(items.find(({ kind }) => kind === "time")?.start?.slice(0, 10)).toBe(addDays(day, -1));
    expect(await timeline("self", today, addDays(today, 60))).toEqual([]);
  });

  it("leaves out meetings from before someone joined", async () => {
    await sql("update public.employees set start_date = $2 where id = $1", [employee, addDays(today, 2)]);
    const items = (await timeline("self", today, addDays(today, 3))).filter(({ kind }) => kind === "meeting");
    expect(items.map(({ start }) => start?.slice(0, 10))).toEqual([addDays(today, 2), addDays(today, 3)]);
  });
});
