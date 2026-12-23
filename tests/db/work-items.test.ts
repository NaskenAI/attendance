import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

const zone = "Asia/Kolkata";
const today = todayIn(zone);
let project: string;
let other: string;
const who: Record<string, string> = {};
const records: Record<string, string> = {};

async function join(key: string, name: string, on = project) {
  const email = uniqueEmail("work");
  records[key] = await addEmployeeRow(on, name, { email, start: "2026-01-01" });
  who[key] = await createAuthUser(email);
}

const create = async (by: string, assignee: string, title: string, due?: string) => {
  const { data, error } = await apiClient(by).rpc("create_work_item", {
    p_project_id: project, p_title: title, p_details: "Details", p_assignee_id: assignee, p_due_on: due,
  });
  if (error) throw error;
  return data!;
};
const sees = async (person: string, item: string) => ((await apiClient(person).from("work_items").select("id").eq("id", item)).data ?? []).length === 1;
const item = async (person: string, id: string) =>
  (await apiClient(person).rpc("work_item", { p_item_id: id })).data as { state: string; assignee_id: string; overdue: boolean; days_overdue: number | null; due_on: string; events: { kind: string; note: string | null }[] } | null;

beforeAll(async () => {
  project = await addProjectRow("Asks", { timezone: zone });
  other = await addProjectRow("Elsewhere", { timezone: zone });
  await join("asker", "Ana Example");
  await join("doer", "Bea Example");
  await join("bystander", "Cal Example");
  await join("lead", "Dee Example");
  await join("outsider", "Eli Example", other);
  who.owner = await ensureSuperAdmin();
  who.editor = await createUserWithRole("admin");
  who.viewer = await createUserWithRole("admin");
  who.stranger = await createUserWithRole("admin");
  await giveAccess(who.editor, project);
  await giveAccess(who.viewer, project, "view");
  await giveAccess(who.lead, project, "view");
  await giveAccess(who.stranger, other);
});

describe("who can see an item", () => {
  it("is its creator, its assignee, editors, and managers and the owner who can see the project", async () => {
    const id = await create(who.asker, who.doer, "Share the survey link");
    const seen = Object.fromEntries(await Promise.all(Object.keys(who).map(async (key) => [key, await sees(who[key], id)])));
    expect(seen).toEqual({
      asker: true, doer: true, editor: true, viewer: true, owner: true,
      // A teammate, a tech lead with View, another project's employee and another project's manager.
      bystander: false, lead: false, outsider: false, stranger: false,
    });
    // The history follows the item.
    expect((await apiClient(who.bystander).from("work_item_events").select("id").eq("item_id", id)).data).toEqual([]);
    expect((await apiClient(who.viewer).from("work_item_events").select("id").eq("item_id", id)).data).toHaveLength(1);
  });

  it("counts in a manager's own list only when assigned or escalated to them", async () => {
    const id = await create(who.asker, who.doer, "Book the hall");
    const mine = async (person: string) => (await apiClient(person).rpc("my_work")).data as Record<string, { id: string }[]>;
    expect((await mine(who.editor)).assigned.some((one) => one.id === id)).toBe(false);
    expect((await mine(who.editor)).escalated.some((one) => one.id === id)).toBe(false);
    const board = (await apiClient(who.editor).rpc("project_work", { p_project_id: project })).data as { open: { id: string }[] };
    expect(board.open.some((one) => one.id === id)).toBe(true);
  });

  it("can't be given to someone outside the project, and nothing can be deleted", async () => {
    const refused = await apiClient(who.asker).rpc("create_work_item", { p_project_id: project, p_title: "x", p_details: "", p_assignee_id: who.outsider });
    expect(refused.error?.code).toBe("PT422");
    expect((await apiClient(who.outsider).rpc("create_work_item", { p_project_id: project, p_title: "x", p_details: "", p_assignee_id: who.doer })).error?.code).toBe("42501");
    const id = await create(who.asker, who.doer, "Keep me");
    await apiClient(who.owner).from("work_items").delete().eq("id", id);
    await apiClient(who.asker).from("work_item_events").delete().eq("item_id", id);
    expect(await sql("select (select count(*) from public.work_items where id = $1)::int as items, (select count(*) from public.work_item_events where item_id = $1)::int as events", [id])).toEqual([{ items: 1, events: 1 }]);
  });

  it("lets only the assignee change the state, needs a reason to decline, and lets the creator reassign and cancel", async () => {
    const id = await create(who.asker, who.doer, "Print the posters");
    expect((await apiClient(who.asker).rpc("set_work_state", { p_item_id: id, p_state: "done" })).error?.code).toBe("42501");
    expect((await apiClient(who.doer).rpc("set_work_state", { p_item_id: id, p_state: "declined" })).error?.code).toBe("PT422");
    expect((await apiClient(who.doer).rpc("set_work_state", { p_item_id: id, p_state: "in_progress" })).error).toBeNull();
    expect((await apiClient(who.doer).rpc("add_work_update", { p_item_id: id, p_note: "Half done" })).error).toBeNull();
    expect((await apiClient(who.doer).rpc("reassign_work_item", { p_item_id: id, p_assignee_id: who.bystander })).error?.code).toBe("42501");
    expect((await apiClient(who.asker).rpc("reassign_work_item", { p_item_id: id, p_assignee_id: who.bystander })).error).toBeNull();
    expect((await apiClient(who.asker).rpc("cancel_work_item", { p_item_id: id, p_note: "Not needed" })).error).toBeNull();
    expect((await item(who.asker, id))?.events.map(({ kind }) => kind)).toEqual(["created", "state", "update", "reassigned", "cancelled"]);
  });
});

describe("due dates and overdue", () => {
  it("defaults to two working days, skipping the weekend", async () => {
    const due = async (from: string, days = 2) => (await sql<{ d: string }>("select private.add_working_days($1, $2)::text as d", [from, days]))[0].d;
    // Friday and Saturday both give Tuesday; Monday gives Wednesday.
    expect([await due("2026-12-18"), await due("2026-12-19"), await due("2026-12-21")]).toEqual(["2026-12-22", "2026-12-22", "2026-12-23"]);
    const id = await create(who.asker, who.doer, "Default due");
    expect((await item(who.asker, id))?.due_on).toBe(await due(today));
    await sql("update public.projects set work_due_days = 5 where id = $1", [project]);
    expect((await item(who.asker, await create(who.asker, who.doer, "Five days")))?.due_on).toBe(await due(today, 5));
    await sql("update public.projects set work_due_days = 2 where id = $1", [project]);
  });

  it("is worked out when read: an item due on a Friday is three days overdue on Monday", async () => {
    const id = await create(who.asker, who.doer, "Over the weekend");
    // Last Friday, from any day of the week.
    const friday = (await sql<{ d: string }>("select ($1::date - ((extract(isodow from $1::date)::int + 2) % 7) - case when extract(isodow from $1::date) = 5 then 7 else 0 end)::text as d", [today]))[0].d;
    await sql("update public.work_items set due_on = $2 where id = $1", [id, friday]);
    const read = await item(who.asker, id);
    expect(read).toMatchObject({ overdue: true });
    expect(read?.days_overdue).toBe((Date.parse(today) - Date.parse(friday)) / 86_400_000);
    // Due today is not overdue yet, and done is never overdue.
    await sql("update public.work_items set due_on = $2 where id = $1", [id, today]);
    expect((await item(who.asker, id))?.overdue).toBe(false);
  });
});

describe("escalation", () => {
  it("is recorded once per item, and goes to the project's managers and the owner", async () => {
    const id = await create(who.asker, who.doer, "Late one");
    await sql("update public.work_items set due_on = $2 where id = $1", [id, addDays(today, -3)]);
    const run = async () => (await sql<{ r: { profile_id: string; items: { id: string }[] }[] }>("select public.escalate_work_items() as r"))[0].r;
    const first = await run();
    const told = first.filter(({ items }) => items.some((one) => one.id === id)).map(({ profile_id }) => profile_id).sort();
    expect(told).toEqual([who.editor, who.viewer, who.owner].sort());
    expect((await run()).some(({ items }) => items.some((one) => one.id === id))).toBe(false);
    expect(await sql("select count(*)::int as n from public.work_item_events where item_id = $1 and kind = 'escalated'", [id])).toEqual([{ n: 1 }]);
    // It shows in the managers' Escalated list, and is not for anyone else to run.
    expect(((await apiClient(who.viewer).rpc("my_work")).data as { escalated: { id: string }[] }).escalated.some((one) => one.id === id)).toBe(true);
    expect(((await apiClient(who.lead).rpc("my_work")).data as { escalated: { id: string }[] }).escalated).toEqual([]);
    expect((await apiClient(who.owner).rpc("escalate_work_items")).error).not.toBeNull();
  });

  // Leave the limit as it was for the tests that follow, even if this one fails.
  afterEach(() => sql("delete from public.audit_log where action in ('filler.emailed', 'work.escalation.emailed')"));

  it("emails each manager one digest within the daily limit, and counts it", async () => {
    const id = await create(who.asker, who.doer, "Late and emailed");
    await sql("update public.work_items set due_on = $2 where id = $1", [id, addDays(today, -2)]);
    const used = async () => (await sql<{ n: number }>("select private.emails_used_today() as n"))[0].n;
    // Leave room for two of the three people to be told.
    const before = await used();
    await sql("insert into public.audit_log (action, entity, entity_id, created_at) select 'filler.emailed', 'test', gen_random_uuid(), now() from generate_series(1, $1::int)", [90 - before - 2]);
    const digests = (await sql<{ r: { profile_id: string }[] }>("select public.escalate_work_items(true) as r"))[0].r;
    expect(digests).toHaveLength(2);
    expect(await used()).toBe(90);
    expect(await sql("select count(*)::int as n from public.audit_log where action = 'work.escalation.emailed' and entity_id = any($1::uuid[])", [digests.map(({ profile_id }) => profile_id)])).toEqual([{ n: 2 }]);
    // Nobody is told twice, and the item is still escalated for everyone.
    expect((await sql<{ r: unknown[] }>("select public.escalate_work_items(true) as r"))[0].r).toEqual([]);
    expect(await sql("select count(*)::int as n from public.work_item_events where item_id = $1 and kind = 'escalated'", [id])).toEqual([{ n: 1 }]);
  });
});

describe("blockers", () => {
  it("are seen by everyone in the project, and resolve when the linked item is done", async () => {
    const { data: blocker } = await apiClient(who.asker).rpc("raise_blocker", { p_project_id: project, p_what: "Survey tool", p_why: "No login yet", p_unblocker_id: who.editor });
    expect((await apiClient(who.bystander).from("blockers").select("id").eq("id", blocker!)).data).toHaveLength(1);
    expect((await apiClient(who.outsider).from("blockers").select("id").eq("id", blocker!)).data).toEqual([]);
    const { data: taken } = await apiClient(who.doer).rpc("take_blocker", { p_blocker_id: blocker! });
    expect((await apiClient(who.bystander).rpc("take_blocker", { p_blocker_id: blocker! })).error?.code).toBe("PT409");
    expect(await item(who.doer, taken!)).toMatchObject({ assignee_id: who.doer, state: "open" });
    await apiClient(who.doer).rpc("set_work_state", { p_item_id: taken!, p_state: "done" });
    expect(await sql("select resolved_by from public.blockers where id = $1", [blocker])).toEqual([{ resolved_by: who.doer }]);
    expect((await sql<{ kind: string }>("select kind from public.blocker_events where blocker_id = $1 order by created_at", [blocker])).map(({ kind }) => kind)).toEqual(["raised", "taken", "resolved"]);
    // Only the person who raised it or a manager reopens it, with a note.
    expect((await apiClient(who.bystander).rpc("reopen_blocker", { p_blocker_id: blocker!, p_note: "Still stuck" })).error?.code).toBe("42501");
    expect((await apiClient(who.asker).rpc("reopen_blocker", { p_blocker_id: blocker!, p_note: "" })).error?.code).toBe("PT422");
    expect((await apiClient(who.asker).rpc("reopen_blocker", { p_blocker_id: blocker!, p_note: "Still stuck" })).error).toBeNull();
  });
});

describe("only the person who raised a blocker, a manager, or whoever is on it ends it", () => {
  const raise = async (what: string) => (await apiClient(who.asker).rpc("raise_blocker", { p_project_id: project, p_what: what, p_why: "Waiting on it" })).data as string;
  const resolved = async (blocker: string) => (await sql<{ resolved_at: string | null }>("select resolved_at from public.blockers where id = $1", [blocker]))[0].resolved_at;

  it("create_work_item takes no blocker id, and the function that links one isn't callable", async () => {
    const blocker = await raise("Projector");
    const { error } = await apiClient(who.bystander).rpc("create_work_item", {
      p_project_id: project, p_title: "Sneaky", p_details: "", p_assignee_id: who.bystander, p_blocker_id: blocker,
    } as never);
    expect(error).not.toBeNull();
    expect(await sql("select count(*)::int as n from public.work_items where blocker_id = $1", [blocker])).toEqual([{ n: 0 }]);
    expect(await sql(`select has_function_privilege('authenticated', 'private.new_work_item(uuid, text, text, uuid, date, uuid)', 'execute') as a,
      has_function_privilege('anon', 'private.new_work_item(uuid, text, text, uuid, date, uuid)', 'execute') as b`)).toEqual([{ a: false, b: false }]);
    // An ordinary item, done by its assignee, leaves the blocker alone.
    const own = await create(who.bystander, who.bystander, "My own item");
    expect((await apiClient(who.bystander).rpc("set_work_state", { p_item_id: own, p_state: "done" })).error).toBeNull();
    expect(await resolved(blocker)).toBeNull();
  });

  it("refuses a teammate on every route while someone else is on it", async () => {
    const blocker = await raise("Wi-Fi");
    const { data: taken } = await apiClient(who.doer).rpc("take_blocker", { p_blocker_id: blocker });
    const bystander = apiClient(who.bystander);
    expect((await bystander.rpc("resolve_blocker", { p_blocker_id: blocker, p_note: "Fixed" })).error?.code).toBe("42501");
    expect((await bystander.rpc("take_blocker", { p_blocker_id: blocker })).error?.code).toBe("PT409");
    // They can't see the item, so it isn't there for them to finish, take over or cancel.
    expect((await bystander.rpc("set_work_state", { p_item_id: taken!, p_state: "done" })).error?.code).toBe("P0002");
    expect((await bystander.rpc("reassign_work_item", { p_item_id: taken!, p_assignee_id: who.bystander })).error?.code).toBe("P0002");
    expect((await bystander.rpc("cancel_work_item", { p_item_id: taken! })).error?.code).toBe("P0002");
    await bystander.from("blockers").update({ resolved_at: new Date().toISOString() }).eq("id", blocker);
    await bystander.from("work_items").update({ state: "done" }).eq("id", taken!);
    expect(await resolved(blocker)).toBeNull();
    // The raiser can.
    expect((await apiClient(who.asker).rpc("resolve_blocker", { p_blocker_id: blocker, p_note: "Fixed" })).error).toBeNull();
    expect(await resolved(blocker)).not.toBeNull();
  });

  it("moves 'on it' to the new assignee when the item is reassigned", async () => {
    const blocker = await raise("Keys");
    const { data: taken } = await apiClient(who.doer).rpc("take_blocker", { p_blocker_id: blocker });
    expect((await apiClient(who.doer).rpc("reassign_work_item", { p_item_id: taken!, p_assignee_id: who.bystander, p_note: "You're closer" })).error).toBeNull();
    expect(await sql("select taken_by from public.blockers where id = $1", [blocker])).toEqual([{ taken_by: who.bystander }]);
    const events = await sql<{ kind: string; item_id: string | null }>("select kind, item_id from public.blocker_events where blocker_id = $1 order by created_at, id", [blocker]);
    expect(events.map(({ kind }) => kind)).toEqual(["raised", "taken", "taken"]);
    expect(events.at(-1)?.item_id).toBe(taken);
    // The old assignee no longer finishes it; the new one does, and that resolves it.
    expect((await apiClient(who.doer).rpc("set_work_state", { p_item_id: taken!, p_state: "done" })).error?.code).toBe("42501");
    expect((await apiClient(who.bystander).rpc("set_work_state", { p_item_id: taken!, p_state: "done" })).error).toBeNull();
    expect(await sql("select resolved_by from public.blockers where id = $1", [blocker])).toEqual([{ resolved_by: who.bystander }]);
  });
});

describe("when someone leaves", () => {
  it("their open assigned items go back to whoever asked; what they created and raised stays", async () => {
    const email = uniqueEmail("work");
    const record = await addEmployeeRow(project, "Fin Example", { email, start: "2026-01-01" });
    const leaver = await createAuthUser(email);
    const asked = await create(who.asker, leaver, "Finish the map");
    const theirs = await create(leaver, who.doer, "Check my numbers");
    const { data: blocker } = await apiClient(leaver).rpc("raise_blocker", { p_project_id: project, p_what: "Printer", p_why: "Out of ink" });
    expect((await apiClient(who.editor).rpc("mark_as_left", { p_employee_id: record, p_last_day: addDays(today, -1) })).error).toBeNull();

    const back = await item(who.asker, asked);
    expect(back).toMatchObject({ assignee_id: who.asker, state: "open" });
    expect(back?.events.at(-1)).toMatchObject({ kind: "returned" });
    expect(back?.events.at(-1)?.note).toMatch(/^Returned to Ana Example because Fin Example left\./);
    expect(await item(who.doer, theirs)).toMatchObject({ assignee_id: who.doer });
    expect((await apiClient(who.editor).from("blockers").select("resolved_at").eq("id", blocker!)).data).toEqual([{ resolved_at: null }]);
    // And the leaver summary lists both kinds of open items and the blocker.
    const summary = (await apiClient(who.editor).rpc("leaver_work", { p_employee_id: record })).data as { items: { title: string; role: string }[]; blockers: { what: string }[] };
    expect(summary.items.map(({ title, role }) => [title, role])).toEqual([["Check my numbers", "created by them"]]);
    expect(summary.blockers.map(({ what }) => what)).toEqual(["Printer"]);
    expect((await apiClient(who.bystander).rpc("leaver_work", { p_employee_id: record })).data).toBeNull();
  });
});

describe("Catch-up", () => {
  it("groups by day in the viewer's own time zone", async () => {
    const id = await create(who.asker, who.doer, "Across midnight");
    // 03:00 UTC is still the day before in Los Angeles, and morning in Kolkata.
    await sql("update public.work_item_events set created_at = '2026-11-10T03:00:00Z' where item_id = $1", [id]);
    await sql("insert into public.time_settings (profile_id, timezone) values ($1, 'America/Los_Angeles') on conflict (profile_id) do update set timezone = excluded.timezone", [who.doer]);
    await sql("insert into public.time_settings (profile_id, timezone) values ($1, 'Asia/Kolkata') on conflict (profile_id) do update set timezone = excluded.timezone", [who.asker]);
    const dayOf = async (person: string) => {
      const { data } = await apiClient(person).rpc("catch_up", { p_from: "2026-11-08", p_to: "2026-11-11" });
      const days = (data as { days: { day: string; entries: { item_id?: string }[] }[] }).days;
      return days.filter(({ entries }) => entries.some((entry) => entry.item_id === id)).map(({ day }) => day);
    };
    expect(await dayOf(who.doer)).toEqual(["2026-11-09"]);
    expect(await dayOf(who.asker)).toEqual(["2026-11-10"]);
    // Someone who can't see the item doesn't get it.
    expect(await dayOf(who.bystander)).toEqual([]);
  });

  it("starts from when the viewer last caught up", async () => {
    const { data: marked } = await apiClient(who.asker).rpc("mark_caught_up");
    const id = await create(who.doer, who.asker, "After catching up");
    const { data } = await apiClient(who.asker).rpc("catch_up", {});
    const result = data as { from: string; waiting_on_you: { id: string }[]; days: { entries: { item_id?: string }[] }[] };
    expect(Date.parse(result.from)).toBe(Date.parse(marked!));
    expect(result.days.flatMap(({ entries }) => entries).some((entry) => entry.item_id === id)).toBe(true);
    expect(result.waiting_on_you.some((one) => one.id === id)).toBe(true);
  });
});
