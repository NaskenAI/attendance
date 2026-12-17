import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import type { MyTime } from "@/lib/time";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

const zone = "Asia/Kolkata";
const day = (offset: number) => addDays(todayIn(zone), offset);

let owner: string;
let manager: string;
let viewer: string;
let stranger: string;
let project: string;
let second: string;
let other: string;
afterAll(() => db.end());
beforeAll(async () => {
  owner = await ensureSuperAdmin();
  manager = await createUserWithRole("admin");
  viewer = await createUserWithRole("admin");
  stranger = await createUserWithRole("admin");
  project = await addProjectRow("Alpha");
  second = await addProjectRow("Beta");
  other = await addProjectRow("Gamma");
  await giveAccess(manager, project);
  await giveAccess(viewer, project, "view");
  await giveAccess(stranger, other);
});

async function addPerson(projectId = project, level?: "view" | "manage") {
  const email = uniqueEmail("clock");
  const employeeId = await addEmployeeRow(projectId, "Cleo Clock", { email });
  const id = await createAuthUser(email);
  if (level) await giveAccess(id, projectId, level);
  return { id, employeeId, api: apiClient(id) };
}
type Person = Awaited<ReturnType<typeof addPerson>>;
let me: Person;
beforeEach(async () => {
  me = await addPerson();
});

/**
 * A clock stops counting at 3 am, so a test that clocks in a few hours ago would find it
 * forgotten in the early morning. This gives the person a timezone where it is past 6 am.
 */
const daytime = () => {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return sql("insert into public.time_settings (profile_id, timezone) values ($1, $2)", [me.id, hour >= 6 ? zone : "America/New_York"]);
};

const ok = async (call: PromiseLike<{ error: unknown }>) => expect((await call).error).toBeNull();
const refused = async (call: PromiseLike<{ error: { code: string } | null }>, code: string) => expect((await call).error?.code).toBe(code);
/** Pretends that everything this person recorded happened earlier. */
const rewind = (minutes: number, id = me.id) =>
  sql("update public.time_entries set started_at = started_at - $2 * interval '1 minute', ended_at = ended_at - $2 * interval '1 minute' where profile_id = $1", [id, minutes]);
const clock = async (person = me) =>
  (await person.api.rpc("my_clock")).data as {
    timezone: string; worked_today: number; projects: { id: string }[]; labels: { name: string }[];
    running: { kind: string; project_id: string | null; forgotten: boolean; note: string | null } | null;
  };
const rows = (id = me.id) =>
  sql<{ kind: string; project_id: string | null; label_id: string | null; minutes: number | null; manual: boolean; edited: boolean }>(
    `select kind, project_id, label_id, manual, edited_at is not null as edited,
       (extract(epoch from ended_at - started_at) / 60)::int as minutes from public.time_entries where profile_id = $1 order by started_at`,
    [id],
  );
const myTime = async (from: string, to: string, person = me) => (await person.api.rpc("my_time", { p_from: from, p_to: to })).data as unknown as MyTime;
const entry = (start: string, end: string, more: object = {}) => ({ kind: "work", project_id: project, start, end, ...more });
const save = (entries: object[], person = me) => person.api.rpc("save_time", { p_entries: entries as never });
const addLabel = async (name = "Planning", person = me) => {
  const { data, error } = await person.api.from("time_labels").insert({ name }).select("id").single();
  expect(error).toBeNull();
  return data!.id;
};
/** An entry as the database owner, at any time and in any timezone. */
async function addEntry(start: string, end: string | null, more: { label?: string; project?: string; sharing?: string; people?: string[]; person?: string } = {}) {
  const [row] = await sql<{ id: string }>(
    `insert into public.time_entries (profile_id, shift_id, kind, project_id, label_id, started_at, ended_at, sharing, shared_with, note)
     values ($1, gen_random_uuid(), 'work', $2, $3, $4, $5, $6, $7, 'A note') returning id`,
    [more.person ?? me.id, more.label ? null : (more.project ?? project), more.label ?? null, start, end, more.sharing ?? null, more.people ?? []],
  );
  return row.id;
}
const audit = (id: string) => sql("select action, before, after from public.audit_log where actor_id = $1 and entity = 'time' order by id", [id]);

describe("the clock", () => {
  beforeEach(daytime);

  it("records work, a switch and a break, and never counts the break", async () => {
    const label = await addLabel();
    await ok(me.api.rpc("clock_in", { p_project_id: project }));
    await rewind(60);
    await ok(me.api.rpc("switch_work", { p_label_id: label }));
    await rewind(30);
    await ok(me.api.rpc("start_break"));
    expect((await clock()).running).toMatchObject({ kind: "break", project_id: null });
    await rewind(20);
    await ok(me.api.rpc("end_break", { p_project_id: project }));
    await rewind(10);
    await ok(me.api.rpc("clock_out"));
    expect(await rows()).toMatchObject([
      { kind: "work", project_id: project, minutes: 60 },
      { kind: "work", label_id: label, minutes: 30 },
      { kind: "break", minutes: 20 },
      { kind: "work", project_id: project, minutes: 10 },
    ]);
    const time = await myTime(day(-1), day(0));
    expect(time.entries.filter(({ kind }) => kind === "work").flatMap(({ days }) => days).reduce((sum, { minutes }) => sum + minutes, 0)).toBe(100);
    expect(time.shifts).toHaveLength(1);
    expect((await clock()).running).toBeNull();
    expect(await audit(me.id)).toEqual([]);
  });

  it("cannot be started twice, even at the same moment", async () => {
    const results = await Promise.all([1, 2, 3].map(() => me.api.rpc("clock_in", { p_project_id: project })));
    expect(results.filter(({ error }) => !error)).toHaveLength(1);
    expect(results.filter(({ error }) => error?.code === "PT409")).toHaveLength(2);
    await expect(sql("insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at) values ($1, gen_random_uuid(), 'work', $2, now() - interval '1 day')", [me.id, project])).rejects.toThrow();
  });

  it("refuses what does not fit its state", async () => {
    for (const name of ["start_break", "clock_out"] as const) await refused(me.api.rpc(name), "PT409");
    await ok(me.api.rpc("clock_in", { p_project_id: project }));
    await refused(me.api.rpc("end_break", { p_project_id: project }), "PT409");
    await rewind(5);
    await ok(me.api.rpc("start_break"));
    await refused(me.api.rpc("start_break"), "PT409");
    await refused(me.api.rpc("switch_work", { p_project_id: project }), "PT409");
  });

  it("only changes the entry when someone switches within the same minute", async () => {
    const label = await addLabel();
    await ok(me.api.rpc("clock_in", { p_project_id: project }));
    await rewind(10);
    // Moves the running entry to this very minute, so that a slow test cannot cross into the next one.
    await ok(me.api.rpc("switch_work", { p_label_id: label }));
    await sql("update public.time_entries set started_at = date_trunc('minute', now()) where profile_id = $1 and ended_at is null", [me.id]);
    await sql("update public.time_entries set ended_at = date_trunc('minute', now()) where profile_id = $1 and ended_at is not null", [me.id]);
    await ok(me.api.rpc("switch_work", { p_project_id: project }));
    const work = await rows();
    expect(work.filter(({ label_id }) => label_id).every(({ minutes }) => minutes !== null && minutes > 0)).toBe(true);
    expect(work.at(-1)).toMatchObject({ project_id: project, minutes: null });
  });

  it("drops a break that was still running at the end", async () => {
    await ok(me.api.rpc("clock_in", { p_project_id: project }));
    await rewind(30);
    await ok(me.api.rpc("start_break"));
    await rewind(15);
    await ok(me.api.rpc("clock_out"));
    expect(await rows()).toMatchObject([{ kind: "work", minutes: 30 }]);
  });

  it("offers the projects someone is on or can view, and refuses the rest", async () => {
    expect((await clock()).projects).toMatchObject([{ id: project }]);
    await refused(me.api.rpc("clock_in", { p_project_id: other }), "42501");
    await refused(me.api.rpc("clock_in", {}), "22023");
    const theirs = await addLabel("Calls", await addPerson());
    await refused(me.api.rpc("clock_in", { p_label_id: theirs }), "42501");
    await ok(apiClient(viewer).rpc("clock_in", { p_project_id: project }));
    await ok(apiClient(viewer).rpc("clock_out"));
  });

  it("keeps a note on the running entry", async () => {
    await ok(me.api.rpc("clock_in", { p_project_id: project }));
    await ok(me.api.rpc("set_clock_note", { p_note: "  Wrote tests " }));
    expect((await clock()).running?.note).toBe("Wrote tests");
  });
});

describe("a forgotten clock-out", () => {
  it.each([
    // Clocked in, timezone, and when it stops counting: 12 hours later or the next 3 am.
    ["2026-12-16T03:30:00Z", zone, "2026-12-16T15:30:00Z"], // 9:00 am, so 9:00 pm
    ["2026-12-16T12:30:00Z", zone, "2026-12-16T21:30:00Z"], // 6:00 pm, so 3:00 am
    ["2026-12-16T20:30:00Z", zone, "2026-12-16T21:30:00Z"], // 2:00 am, so 3:00 am
    ["2026-12-16T21:30:00Z", zone, "2026-12-17T09:30:00Z"], // 3:00 am, so 3:00 pm
    ["2026-12-16T23:00:00Z", "America/New_York", "2026-12-17T08:00:00Z"], // 6:00 pm, so 3:00 am
  ])("clocked in at %s in %s", async (start, timezone, limit) => {
    const [row] = await sql<{ at: Date }>("select private.clock_limit($1, $2) as at", [start, timezone]);
    expect(row.at.toISOString()).toBe(new Date(limit).toISOString());
  });

  it("counts nothing until its owner says when they stopped, and then only that", async () => {
    await daytime();
    await ok(me.api.rpc("clock_in", { p_project_id: project }));
    await rewind(26 * 60);
    expect((await clock()).running?.forgotten).toBe(true);
    const before = await myTime(day(-3), day(0));
    expect(before.entries[0]).toMatchObject({ end: null, days: [] });
    for (const name of ["start_break", "clock_out"] as const) await refused(me.api.rpc(name), "PT409");
    await refused(me.api.rpc("switch_work", { p_label_id: await addLabel() }), "PT409");

    const start = before.entries[0].start;
    const at = (minutes: number) => new Date(Date.parse(`${start}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);
    await refused(me.api.rpc("answer_forgotten_clock", { p_stopped: at(-1) }), "PT422");
    await refused(me.api.rpc("answer_forgotten_clock", { p_stopped: at(27 * 60) }), "PT422");
    await ok(me.api.rpc("answer_forgotten_clock", { p_stopped: at(95) }));
    expect(await rows()).toMatchObject([{ minutes: 95, edited: true }]);
    expect(await audit(me.id)).toMatchObject([{ action: "time.edited", after: { project: "Alpha", start, end: at(95) } }]);
    await refused(me.api.rpc("answer_forgotten_clock", { p_stopped: at(95) }), "PT409");
  });

  it("drops what came after they stopped", async () => {
    await daytime();
    await ok(me.api.rpc("clock_in", { p_project_id: project }));
    await rewind(60);
    await ok(me.api.rpc("start_break"));
    await rewind(30);
    await ok(me.api.rpc("end_break", { p_project_id: project }));
    await rewind(20 * 60);
    const { entries } = await myTime(day(-3), day(0));
    const during = new Date(Date.parse(`${entries[1].start}:00Z`) + 5 * 60_000).toISOString().slice(0, 16);
    await ok(me.api.rpc("answer_forgotten_clock", { p_stopped: during }));
    expect(await rows()).toMatchObject([{ kind: "work", minutes: 60 }]);
  });
});

describe("days and timezones", () => {
  it("splits a shift that crosses midnight, and again when the person changes their timezone", async () => {
    // 10:00 pm to 2:00 am in Kolkata.
    await addEntry("2026-12-15T16:30:00Z", "2026-12-15T20:30:00Z");
    expect((await myTime("2026-12-15", "2026-12-16")).entries[0].days).toEqual([
      { day: "2026-12-15", minutes: 120 },
      { day: "2026-12-16", minutes: 120 },
    ]);
    // Only the part inside the range counts.
    expect((await myTime("2026-12-16", "2026-12-16")).entries[0].days).toEqual([{ day: "2026-12-16", minutes: 120 }]);
    await ok(me.api.from("time_settings").upsert({ timezone: "Europe/London" }));
    const london = await myTime("2026-12-15", "2026-12-16");
    expect(london).toMatchObject({ timezone: "Europe/London", entries: [{ start: "2026-12-15T16:30", end: "2026-12-15T20:30", days: [{ day: "2026-12-15", minutes: 240 }] }] });
  });

  it("counts real time when the clocks change during a shift", async () => {
    await ok(me.api.from("time_settings").upsert({ timezone: "America/New_York" }));
    // 8 March 2026, 1:00 am to 4:00 am, with 2 am to 3 am skipped. 1 November 2026, with 1 am to 2 am repeated.
    await addEntry("2026-03-08T06:00:00Z", "2026-03-08T08:00:00Z");
    await addEntry("2026-11-01T04:00:00Z", "2026-11-01T08:00:00Z");
    expect((await myTime("2026-03-08", "2026-03-08")).entries[0]).toMatchObject({ start: "2026-03-08T01:00", end: "2026-03-08T04:00", days: [{ minutes: 120 }] });
    expect((await myTime("2026-11-01", "2026-11-01")).entries[0]).toMatchObject({ start: "2026-11-01T00:00", end: "2026-11-01T03:00", days: [{ minutes: 240 }] });
  });

  it("refuses a timezone that does not exist", async () => {
    await refused(me.api.from("time_settings").upsert({ timezone: "Mars/Base" }), "22023");
  });
});

describe("entries added and changed by hand", () => {
  it("marks them and writes them to the audit log, without details of label time", async () => {
    const label = await addLabel();
    await ok(save([entry(`${day(-1)}T09:00`, `${day(-1)}T10:00`), { kind: "work", label_id: label, start: `${day(-1)}T11:00`, end: `${day(-1)}T12:00` }]));
    const { entries } = await myTime(day(-1), day(-1));
    expect(entries).toMatchObject([{ manual: true, edited: false }, { manual: true }]);
    // A note alone is not an edit.
    await ok(save([{ ...entries[0], note: "Docs" }]));
    expect(await rows()).toMatchObject([{ edited: false }, { edited: false }]);
    await ok(save([{ ...entries[0], end: `${day(-1)}T10:30` }, { ...entries[1], end: `${day(-1)}T12:30` }]));
    expect(await rows()).toMatchObject([{ minutes: 90, edited: true }, { minutes: 90, edited: true }]);
    await ok(me.api.rpc("delete_time", { p_entry_id: entries[1].id }));
    const log = await audit(me.id);
    expect(log.map(({ action }) => action)).toEqual(["time.added", "time.added", "time.edited", "time.edited", "time.deleted"]);
    expect(log[0].after).toEqual({ project: "Alpha", start: `${day(-1)}T09:00`, end: `${day(-1)}T10:00`, timezone: zone });
    expect([log[1].after, log[3].before, log[3].after, log[4].before]).toEqual(Array(4).fill({ personal: true }));
  });

  it("refuses overlaps, and saves all or nothing", async () => {
    await ok(save([entry(`${day(-1)}T09:00`, `${day(-1)}T10:00`)]));
    await refused(save([entry(`${day(-1)}T12:00`, `${day(-1)}T13:00`), entry(`${day(-1)}T09:59`, `${day(-1)}T10:30`)]), "23P01");
    expect(await rows()).toHaveLength(1);
    await ok(save([entry(`${day(-1)}T10:00`, `${day(-1)}T10:30`)]));
    // Moving the line between two entries touches both.
    const { entries } = await myTime(day(-1), day(-1));
    await ok(save([{ ...entries[0], end: `${day(-1)}T10:15` }, { ...entries[1], start: `${day(-1)}T10:15` }]));
    expect((await rows()).map(({ minutes }) => minutes)).toEqual([75, 15]);
  });

  it("splits an entry in two", async () => {
    const label = await addLabel();
    const id = await addEntry(`${day(-1)}T09:00+05:30`, `${day(-1)}T11:00+05:30`);
    const whole = entry(`${day(-1)}T09:00`, `${day(-1)}T10:00`, { id });
    const part = { source: id, kind: "work", label_id: label, start: `${day(-1)}T10:00`, end: `${day(-1)}T11:00` };
    await refused(save([whole, { ...part, end: `${day(-1)}T11:30` }]), "PT422");
    await ok(save([whole, part]));
    expect(await rows()).toMatchObject([{ project_id: project, minutes: 60, edited: true, manual: false }, { label_id: label, minutes: 60, edited: true, manual: false }]);
    expect(new Set((await sql("select shift_id from public.time_entries where profile_id = $1", [me.id])).map(({ shift_id }) => shift_id)).size).toBe(1);
  });

  it("refuses impossible times, other people's entries and projects out of reach", async () => {
    const tomorrow = day(1);
    await refused(save([entry(`${tomorrow}T09:00`, `${tomorrow}T10:00`)]), "PT422");
    await refused(save([entry(`${day(-1)}T10:00`, `${day(-1)}T10:00`)]), "PT422");
    await refused(save([entry(`${day(-3)}T10:00`, `${day(-1)}T11:00`)]), "PT422");
    await refused(save([entry(`${day(-1)}T09:00`, `${day(-1)}T10:00`, { project_id: other })]), "42501");
    const id = await addEntry(`${day(-1)}T09:00+05:30`, `${day(-1)}T10:00+05:30`);
    await refused(save([entry(`${day(-1)}T09:00`, `${day(-1)}T10:00`, { id })], await addPerson()), "42501");
    await refused(apiClient(owner).rpc("delete_time", { p_entry_id: id }), "42501");
    await refused(apiClient(manager).rpc("share_time", { p_entry_id: id, p_sharing: "everyone" }), "42501");
    expect((await me.api.from("time_entries").delete().eq("id", id)).error?.code).toBe("42501");
  });
});

describe("the lock after seven days", () => {
  const old = day(-10);
  it("stops changes until someone who can edit the project unlocks it", async () => {
    const id = await addEntry(`${old}T09:00+05:30`, `${old}T10:00+05:30`);
    const change = [entry(`${old}T09:00`, `${old}T09:30`, { id })];
    expect((await myTime(old, old)).entries[0].locked).toBe(true);
    await refused(save(change), "PT423");
    await refused(me.api.rpc("delete_time", { p_entry_id: id }), "PT423");
    await refused(save([entry(`${old}T12:00`, `${old}T13:00`)]), "PT423");
    // Six days is still open.
    await ok(save([entry(`${day(-6)}T12:00`, `${day(-6)}T13:00`)]));

    for (const who of [me.id, viewer, stranger]) await refused(apiClient(who).rpc("unlock_time", { p_entry_id: id }), "42501");
    await ok(apiClient(manager).rpc("unlock_time", { p_entry_id: id }));
    expect(await sql("select after from public.audit_log where entity_id = $1 and action = 'time.unlocked' and actor_id = $2", [id, manager])).toMatchObject([{ after: { person: "Cleo Clock", project: "Alpha" } }]);
    await ok(save(change));
    await sql("update public.time_entries set unlocked_until = now() - interval '1 minute' where id = $1", [id]);
    await refused(save([{ ...change[0], end: `${old}T09:45` }]), "PT423");
  });

  it("never opens for label time, and a tech lead cannot unlock their own", async () => {
    const id = await addEntry(`${old}T09:00+05:30`, `${old}T10:00+05:30`, { label: await addLabel(), sharing: "everyone" });
    await refused(apiClient(owner).rpc("unlock_time", { p_entry_id: id }), "42501");
    const lead = await addPerson(project, "manage");
    const own = await addEntry(`${old}T09:00+05:30`, `${old}T10:00+05:30`, { person: lead.id });
    await refused(lead.api.rpc("unlock_time", { p_entry_id: own }), "42501");
    await ok(lead.api.rpc("unlock_time", { p_entry_id: await addEntry(`${old}T11:00+05:30`, `${old}T12:00+05:30`) }));
  });
});

describe("who sees time", () => {
  const who = ["self", "teammate", "outsider", "viewer", "manager", "lead", "owner", "signedOut", "left"] as const;
  const people: Partial<Record<(typeof who)[number], string>> = {};
  beforeAll(async () => {
    const teammate = await addPerson();
    const left = await addPerson();
    await sql("update public.employees set status = 'archived' where id = $1", [left.employeeId]);
    Object.assign(people, {
      teammate: teammate.id, outsider: (await addPerson(other)).id, viewer, manager,
      lead: (await addPerson(project, "view")).id, owner, left: left.id,
    });
  });
  const readers = async (id: string) => {
    const seen = [];
    for (const name of who) {
      const { data } = await apiClient(name === "self" ? me.id : people[name]).from("time_entries").select("id, note").eq("id", id);
      if (data?.length) seen.push(name);
    }
    return seen;
  };
  const sharedWith = async (id: string) => {
    const seen = [];
    for (const name of who.slice(1)) {
      const { data } = await apiClient(people[name]).rpc("shared_time", { p_from: day(-2), p_to: day(0) });
      if ((data as { id: string }[] | null)?.some((item) => item.id === id)) seen.push(name);
    }
    return seen;
  };
  const managers = ["viewer", "manager", "lead", "owner"];

  it.each([
    ["private", []],
    ["team", ["teammate", ...managers]],
    ["people", ["outsider"]],
    ["everyone", ["teammate", "outsider", ...managers]],
  ])("label time set to %s", async (sharing, expected) => {
    const label = await addLabel();
    const times = [`${day(-1)}T09:00+05:30`, `${day(-1)}T10:00+05:30`] as const;
    const chosen = sharing === "people" ? [people.outsider!, people.left!] : [];
    const own = await addEntry(...times, { label, sharing, people: chosen });
    expect(await readers(own)).toEqual(["self", ...expected]);
    expect(await sharedWith(own)).toEqual(expected);

    // The same through the person's setting, which applies at once to what has none of its own.
    await sql("update public.time_entries set sharing = null, shared_with = '{}' where id = $1", [own]);
    expect(await readers(own)).toEqual(["self"]);
    await ok(me.api.from("sharing_settings").upsert({ kind: "time", sharing: sharing as "team", shared_with: chosen }));
    expect(await readers(own)).toEqual(["self", ...expected]);
    // An entry's own setting wins over it.
    await ok(me.api.rpc("share_time", { p_entry_id: own, p_sharing: "private" }));
    expect(await readers(own)).toEqual(["self"]);
    for (const name of who.slice(1)) {
      expect((await apiClient(people[name]).from("time_labels").select("name").eq("id", label)).data ?? []).toEqual([]);
    }
  });

  it("always shows project time to the project's managers and tech lead, and their breaks to nobody", async () => {
    const id = await addEntry(`${day(-1)}T09:00+05:30`, `${day(-1)}T10:00+05:30`);
    expect(await readers(id)).toEqual(["self", ...managers]);
    expect(await sharedWith(id)).toEqual([]);
    await ok(me.api.from("sharing_settings").upsert({ kind: "time", sharing: "everyone" }));
    await ok(save([{ kind: "break", start: `${day(-1)}T10:00`, end: `${day(-1)}T10:30` }]));
    const [pause] = await sql<{ id: string }>("select id from public.time_entries where profile_id = $1 and kind = 'break'", [me.id]);
    expect(await readers(pause.id)).toEqual(["self"]);
  });

  it("means the team of today: moving or leaving ends it", async () => {
    const id = await addEntry(`${day(-1)}T09:00+05:30`, `${day(-1)}T10:00+05:30`, { label: await addLabel(), sharing: "team" });
    expect(await readers(id)).toContain("teammate");
    const { data: moved } = await apiClient(owner).rpc("move_employee", { p_employee_id: me.employeeId, p_project_id: other });
    expect(await readers(id)).toEqual(["self", "outsider", "owner"]);
    await sql("update public.employees set status = 'archived' where id = $1", [moved]);
    expect(await readers(id)).toEqual([]);
  });

  it("hides whom it is shared with, and a label's name", async () => {
    const id = await addEntry(`${day(-1)}T09:00+05:30`, `${day(-1)}T10:00+05:30`, { label: await addLabel("Job search"), sharing: "people", people: [people.outsider!] });
    expect((await apiClient(people.outsider).from("time_entries").select("shared_with" as "id").eq("id", id)).error?.code).toBe("42501");
    const { data } = await apiClient(people.outsider).rpc("shared_time", { p_from: day(-2), p_to: day(0) });
    expect(JSON.stringify(data)).not.toContain("Job search");
    expect((data as { id: string }[]).find((item) => item.id === id)).toMatchObject({ person: "Cleo Clock", project: null, minutes: 60 });
  });

  it("lists active people to choose from, and nobody to outsiders", async () => {
    const ids = ((await me.api.rpc("people_to_share_with")).data ?? []).map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining([people.teammate, owner, manager]));
    expect(ids).not.toContain(me.id);
    expect(ids).not.toContain(people.left);
    expect((await apiClient(people.left).rpc("people_to_share_with")).data).toEqual([]);
  });
});

describe("managers' totals", () => {
  type Totals = { people: { id: string; name: string }[]; days: { person: string; project: string; day: string; minutes: number }[] };
  const totals = async (by: string, projectId?: string) =>
    (await apiClient(by).rpc("project_time", { p_from: "2026-12-14", p_to: "2026-12-16", p_project_id: projectId })).data as unknown as Totals;

  it("have project time only, never labels, and split days by the project's timezone", async () => {
    const label = await addLabel();
    await addEntry("2026-12-15T16:30:00Z", "2026-12-15T20:30:00Z");
    await addEntry("2026-12-14T03:30:00Z", "2026-12-14T04:30:00Z", { label, sharing: "everyone" });
    await addEntry("2026-12-14T05:30:00Z", "2026-12-14T06:00:00Z", { project: second });
    const mine = ({ days }: Totals) => days.filter(({ person }) => person === me.id).map(({ day: on, project: of, minutes }) => [on, of, minutes]);
    const alpha = [["2026-12-15", project, 120], ["2026-12-16", project, 120]];
    expect(mine(await totals(manager))).toEqual(alpha);
    expect(mine(await totals(viewer, project))).toEqual(alpha);
    expect(mine(await totals(owner))).toEqual([["2026-12-14", second, 30], ...alpha]);
    expect(mine(await totals(stranger))).toEqual([]);
    expect(await totals(me.id)).toMatchObject({ people: [], days: [] });
    const { data } = await apiClient(manager).rpc("project_time_entries", { p_from: "2026-12-14", p_to: "2026-12-16", p_person_id: me.id });
    expect(data).toMatchObject([{ person: "Cleo Clock", project: "Alpha", minutes: 240, note: "A note" }]);
    expect((await me.api.rpc("project_time_entries", { p_from: "2026-12-14", p_to: "2026-12-16" })).data).toEqual([]);
  });

  it("show a week's time on the person's report, to them and to whoever can view the project", async () => {
    await addEntry("2026-12-15T16:30:00Z", "2026-12-15T20:30:00Z");
    const minutes = async (id: string) => (await apiClient(id).rpc("report_minutes", { p_employee_id: me.employeeId, p_week: "2026-12-14" })).data;
    expect(await minutes(me.id)).toBe(240);
    expect(await minutes(viewer)).toBe(240);
    expect(await minutes((await addPerson()).id)).toBeNull();
    expect(await minutes(stranger)).toBeNull();
    // Also after they left, when the account is no longer tied to the record.
    await sql("update public.employees set status = 'archived' where id = $1", [me.employeeId]);
    expect(await minutes(manager)).toBe(240);
  });
});

describe("labels", () => {
  it("are unique for one person, and can be put away without losing time", async () => {
    const id = await addLabel("Planning");
    await refused(me.api.from("time_labels").insert({ name: "planning" }), "23505");
    await addEntry(`${day(-1)}T09:00+05:30`, `${day(-1)}T10:00+05:30`, { label: id });
    await ok(me.api.from("time_labels").update({ archived: true }).eq("id", id));
    expect((await clock()).labels).toEqual([]);
    expect((await myTime(day(-1), day(-1))).things).toEqual([{ project_id: null, label_id: id, name: "Planning" }]);
    await refused(me.api.rpc("clock_in", { p_label_id: id }), "42501");
  });
});
