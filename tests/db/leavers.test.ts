import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { addEmployeeRow, addMeetingRow, addProjectRow, giveAccess, tick } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

const zone = "Asia/Kolkata";
const today = todayIn(zone);
let project: string;
let owner: string;
let editor: string;
let viewer: string;
let lead: { record: string; id: string };

type Summary = {
  person: { name: string; last_day: string; note: string | null; erased: boolean };
  records: { project: string; attendance: { expected: number; attended: number } }[];
  hours: { project: string; month: string; hours: number }[];
  weekly_reports: unknown[];
  emails: unknown[];
  files: unknown[];
};

async function addPerson(name: string, start = "2026-01-01") {
  const email = uniqueEmail("leaver");
  const record = await addEmployeeRow(project, name, { email, start });
  return { record, id: await createAuthUser(email), email };
}

const markAsLeft = (who: string, record: string, lastDay: string, note?: string) =>
  apiClient(who).rpc("mark_as_left", { p_employee_id: record, p_last_day: lastDay, p_note: note });
const ended = async (id: string) => (await apiClient(id).from("profiles").select("access_ended_on").eq("id", id).single()).data?.access_ended_on;
const row = async (record: string) =>
  (await sql<{ status: string; left_on: string | null; profile_id: string | null }>("select status, left_on::text, profile_id from public.employees where id = $1", [record]))[0];

beforeAll(async () => {
  project = await addProjectRow("Leaving", { timezone: zone });
  owner = await ensureSuperAdmin();
  editor = await createUserWithRole("admin");
  await giveAccess(editor, project);
  viewer = await createUserWithRole("admin");
  await giveAccess(viewer, project, "view");
  lead = await addPerson("Lena Lead");
  await giveAccess(lead.id, project, "manage");
});
afterAll(() => db.end());

describe("marking someone as left", () => {
  it("is for the owner and managers with Edit, never tech leads, viewers or themselves", async () => {
    const person = await addPerson("Ivo Example");
    for (const who of [viewer, lead.id, person.id]) {
      expect((await markAsLeft(who, person.record, today)).error?.code).toBe("42501");
    }
    expect((await apiClient(editor).rpc("mark_as_left", { p_employee_id: lead.record, p_last_day: today })).error).toBeNull();
    expect((await markAsLeft(editor, person.record, today)).error).toBeNull();
    expect((await markAsLeft(editor, person.record, today)).error?.code).toBe("PT409");
    const other = await addPerson("Una Example", "2026-06-01");
    expect((await markAsLeft(editor, other.record, "2026-05-01")).error?.code).toBe("PT422");
    // Put back for the other tests.
    await apiClient(owner).rpc("restore_leaver", { p_employee_id: lead.record });
    await giveAccess(lead.id, project, "manage");
  });

  it("ends access the day after the last working day, and keeps them linked", async () => {
    const person = await addPerson("Kai Example");
    await markAsLeft(editor, person.record, today, "Moved to another city");
    // Today is still a working day.
    expect(await ended(person.id)).toBeNull();
    expect((await apiClient(person.id).rpc("my_account")).data).not.toBeNull();
    expect(await row(person.record)).toMatchObject({ status: "active", left_on: today });

    const gone = await addPerson("Lio Example");
    const yesterday = addDays(today, -1);
    await markAsLeft(owner, gone.record, yesterday);
    expect(await ended(gone.id)).toBe(yesterday);
    expect((await apiClient(gone.id).rpc("my_account")).data).toBeNull();
    expect(await row(gone.record)).toMatchObject({ status: "archived", left_on: yesterday, profile_id: gone.id });
    expect(await sql("select role from public.profiles where id = $1", [gone.id])).toEqual([{ role: "employee" }]);
    // Nobody else learns anything from the column.
    expect((await apiClient(owner).from("profiles").select("access_ended_on").eq("id", gone.id).single()).data?.access_ended_on).toBeNull();
  });

  it("ends a tech lead's level and cancels review requests waiting for them", async () => {
    const reviewer = await addPerson("Rao Example");
    await giveAccess(reviewer.id, project, "view");
    const author = await addPerson("Ana Example");
    const [{ id: pull }] = await sql<{ id: string }>(
      `insert into public.pull_requests (repo, number, title, url, author_login, state, draft, files_changed, additions, deletions, created_at, updated_at)
       values ('example/repo', $1, 'Add maps', 'https://github.com/example/repo/pull/1', 'ana', 'open', false, 1, 1, 0, now(), now()) returning id`,
      [Math.floor(Math.random() * 1e6)],
    );
    await sql("insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id, email_status) values ($1, $2, $3, $4, 'sent')", [
      project, pull, author.record, reviewer.record,
    ]);
    const waiting = async () => (await sql("select 1 from private.waiting_requests($1) where reviewer_id = $2", [project, reviewer.record])).length;
    expect(await waiting()).toBe(1);
    await markAsLeft(editor, reviewer.record, addDays(today, -1));
    expect(await waiting()).toBe(0);
    expect(await sql("select cancelled_at is not null as cancelled from public.review_requests where reviewer_id = $1", [reviewer.record])).toEqual([{ cancelled: true }]);
    expect(await sql("select 1 from public.project_access where profile_id = $1", [reviewer.id])).toEqual([]);
  });

  it("stops counting meetings after the last day at once, even before it comes", async () => {
    const person = await addPerson("Mia Example");
    const lastDay = addDays(today, 2);
    await markAsLeft(editor, person.record, lastDay);
    const on = await addMeetingRow(project, lastDay, { time: "23:00" });
    const after = await addMeetingRow(project, addDays(lastDay, 1), { time: "06:00" });
    const expected = async (meeting: string) =>
      (await sql("select 1 from public.employees e join public.meetings m on m.id = $2 join public.projects p on p.id = m.project_id where e.id = $1 and private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone)", [person.record, meeting])).length;
    expect(await expected(on)).toBe(1);
    expect(await expected(after)).toBe(0);
  });

  it("keeps the private note for the owner and managers only", async () => {
    const person = await addPerson("Noa Example");
    await markAsLeft(editor, person.record, addDays(today, -1), "Personal reasons");
    const reads = async (who: string) => ((await apiClient(who).from("leaver_notes").select("note").eq("employee_id", person.record)).data ?? []).length > 0;
    expect([await reads(owner), await reads(editor), await reads(viewer), await reads(lead.id), await reads(person.id)]).toEqual([true, true, true, false, false]);
  });

  it("brings the same person back with all their history", async () => {
    const person = await addPerson("Oli Example");
    const meeting = await addMeetingRow(project, addDays(today, -3));
    await tick(meeting, person.record);
    await markAsLeft(editor, person.record, addDays(today, -1), "Will be back");
    expect((await apiClient(viewer).rpc("restore_leaver", { p_employee_id: person.record })).error?.code).toBe("42501");
    expect((await apiClient(editor).rpc("restore_leaver", { p_employee_id: person.record })).error).toBeNull();
    expect(await row(person.record)).toMatchObject({ status: "active", left_on: null, profile_id: person.id });
    expect(await ended(person.id)).toBeNull();
    expect((await apiClient(person.id).rpc("my_account")).data).not.toBeNull();
    expect(await sql("select 1 from public.attendance where employee_id = $1", [person.record])).toHaveLength(1);
    expect(await sql("select 1 from public.leaver_notes where employee_id = $1", [person.record])).toEqual([]);
  });

  it("keeps their private items private, from everyone", async () => {
    const person = await addPerson("Pia Example");
    await sql("insert into public.to_dos (profile_id, title, sharing) values ($1, 'Private plan', 'private'), ($1, 'Shared plan', 'everyone')", [person.id]);
    await markAsLeft(editor, person.record, addDays(today, -1));
    const titles = async (who: string) => ((await apiClient(who).from("to_dos").select("title").eq("profile_id", person.id)).data ?? []).map(({ title }) => title);
    expect(await titles(owner)).toEqual(["Shared plan"]);
    expect(await titles(editor)).toEqual(["Shared plan"]);
    expect(await titles(person.id)).toEqual([]);
  });
});

describe("managers who leave", () => {
  it("lose their access the day after, and come back with no projects", async () => {
    const manager = await createUserWithRole("admin");
    await giveAccess(manager, project);
    // Someone can't leave before they joined.
    expect((await apiClient(owner).rpc("mark_manager_as_left", { p_profile_id: manager, p_last_day: "2026-01-01" })).error?.code).toBe("PT422");
    await sql("update public.profiles set created_at = '2026-01-01' where id = $1", [manager]);
    const mark = (who: string, lastDay: string) => apiClient(who).rpc("mark_manager_as_left", { p_profile_id: manager, p_last_day: lastDay });
    expect((await mark(editor, today)).error?.code).toBe("42501");
    expect((await mark(owner, addDays(today, -1))).error).toBeNull();
    expect(await ended(manager)).toBe(addDays(today, -1));
    expect((await apiClient(manager).from("projects").select("id").eq("id", project)).data).toEqual([]);
    expect(await sql("select 1 from public.project_access where profile_id = $1", [manager])).toEqual([]);
    expect((await apiClient(owner).from("leaver_notes").select("profile_id").eq("profile_id", manager)).data).toEqual([]);
    expect((await apiClient(owner).rpc("restore_manager", { p_profile_id: manager })).error).toBeNull();
    expect(await ended(manager)).toBeNull();
    expect(await sql("select role, left_on from public.profiles where id = $1", [manager])).toEqual([{ role: "admin", left_on: null }]);
  });

  it("still have their name on what they did", async () => {
    const manager = await createUserWithRole("admin");
    await giveAccess(manager, project);
    await sql("update public.profiles set created_at = '2026-01-01' where id = $1", [manager]);
    await sql("insert into public.project_files (project_id, title, purpose, kind, url, added_by) values ($1, 'Plan', 'Reading', 'other', 'https://example.com/plan', $2)", [project, manager]);
    await apiClient(owner).rpc("mark_manager_as_left", { p_profile_id: manager, p_last_day: addDays(today, -1) });
    expect(await sql("select added_by from public.project_files where project_id = $1 and title = 'Plan'", [project])).toEqual([{ added_by: manager }]);
  });
});

describe("Delete", () => {
  it("is refused when there is history, and allowed for a mistake", async () => {
    const worked = await addPerson("Quin Example");
    const meeting = await addMeetingRow(project, addDays(today, -4));
    await tick(meeting, worked.record);
    const mistake = await addPerson("Ria Example");
    expect((await apiClient(owner).rpc("can_delete_employee", { p_employee_id: worked.record })).data).toBe(false);
    expect((await apiClient(owner).rpc("can_delete_employee", { p_employee_id: mistake.record })).data).toBe(true);
    expect((await apiClient(editor).rpc("can_delete_employee", { p_employee_id: mistake.record })).data).toBeNull();
    await apiClient(owner).from("employees").delete().eq("id", worked.record);
    expect(await sql("select 1 from public.employees where id = $1", [worked.record])).toHaveLength(1);
    await apiClient(owner).from("employees").delete().eq("id", mistake.record);
    expect(await sql("select 1 from public.employees where id = $1", [mistake.record])).toHaveLength(0);
  });

  it("counts time on their account as history", async () => {
    const person = await addPerson("Sol Example");
    await sql(
      "insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at, ended_at) values ($1, gen_random_uuid(), 'work', $2, now() - interval '3 hours', now() - interval '2 hours')",
      [person.id, project],
    );
    expect((await apiClient(owner).rpc("can_delete_employee", { p_employee_id: person.record })).data).toBe(false);
  });
});

describe("the leaver summary", () => {
  it("matches the records, and only managers and the owner read it", async () => {
    const person = await addPerson("Tara Example");
    const meetings = [await addMeetingRow(project, addDays(today, -6)), await addMeetingRow(project, addDays(today, -5))];
    await tick(meetings[0], person.record);
    await sql(
      `insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at, ended_at)
       values ($1, gen_random_uuid(), 'work', $2, $3::timestamp at time zone $4, $3::timestamp at time zone $4 + interval '90 minutes')`,
      [person.id, project, `${addDays(today, -5)} 10:00`, zone],
    );
    await markAsLeft(editor, person.record, addDays(today, -1), "Studies");
    const summary = (await apiClient(viewer).rpc("leaver_summary", { p_employee_id: person.record })).data as unknown as Summary;
    expect(summary.person).toMatchObject({ name: "Tara Example", last_day: addDays(today, -1), note: "Studies", erased: false });
    const report = (await apiClient(editor).rpc("attendance_report", { p_project_id: project, p_employee_id: person.record })).data as {
      figures: { expected: number; attended: number };
    };
    expect(summary.records[0].attendance).toMatchObject({ expected: report.figures.expected, attended: report.figures.attended });
    expect(summary.records[0].attendance.attended).toBe(1);
    expect(summary.hours).toEqual([{ project: "Leaving", month: addDays(today, -5).slice(0, 7), hours: 1.5 }]);
    for (const who of [lead.id, person.id]) expect((await apiClient(who).rpc("leaver_summary", { p_employee_id: person.record })).data).toBeNull();
  });

  it("lists former employees with their last working day", async () => {
    const person = await addPerson("Uma Example");
    await markAsLeft(editor, person.record, addDays(today, -2));
    const list = (await apiClient(viewer).rpc("former_employees", { p_project_id: project })).data as { id: string; last_day: string }[];
    expect(list.find(({ id }) => id === person.record)).toMatchObject({ last_day: addDays(today, -2) });
  });
});

describe("removing personal details", () => {
  const totals = async (record: string, profile: string) =>
    (
      await sql(
        `select (select count(*) from public.attendance where employee_id = $1)::int as marks,
           (select coalesce(sum(extract(epoch from ended_at - started_at)), 0) from public.time_entries where profile_id = $2)::int as seconds,
           (select count(*) from public.to_dos where profile_id = $2)::int as to_dos`,
        [record, profile],
      )
    )[0];

  let hour = 0;
  async function leaverWithHistory(name: string, lastDay: string) {
    const person = await addPerson(name);
    const meeting = await addMeetingRow(project, addDays(today, -8), { time: `0${++hour}:00`.slice(-5) });
    await tick(meeting, person.record);
    await sql("update public.employees set phone = '+91 90000 00000', notes = 'Likes maps' where id = $1", [person.record]);
    await sql(
      "insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at, ended_at, note) values ($1, gen_random_uuid(), 'work', $2, now() - interval '9 days', now() - interval '9 days' + interval '2 hours', 'Met the council')",
      [person.id, project],
    );
    await sql("insert into public.to_dos (profile_id, title, notes) values ($1, 'Call home', 'Mum')", [person.id]);
    await markAsLeft(owner, person.record, addDays(today, -1), "Asked to be forgotten");
    if (lastDay !== addDays(today, -1)) {
      await sql("update public.employees set start_date = $2::date - 10, left_on = $2 where id = $1", [person.record, lastDay]);
    }
    return person;
  }

  /** Every text column in the public schema, searched for the person's name and email. */
  async function traces(name: string, email: string) {
    const columns = await sql<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
       where table_schema = 'public' and t.table_type = 'BASE TABLE' and data_type in ('text', 'jsonb', 'ARRAY')`,
    );
    const found: string[] = [];
    for (const { table_name, column_name } of columns) {
      const [{ n }] = await sql<{ n: number }>(
        `select count(*)::int as n from public.${table_name} where ${column_name}::text ilike $1 or ${column_name}::text ilike $2`,
        [`%${name}%`, `%${email}%`],
      );
      if (n) found.push(`${table_name}.${column_name}`);
    }
    const [{ n }] = await sql<{ n: number }>("select count(*)::int as n from auth.users where email = $1 or raw_user_meta_data::text ilike $2", [email, `%${name}%`]);
    return n ? [...found, "auth.users"] : found;
  }

  it("now, for the owner only, with the name typed, and leaves totals as they were", async () => {
    const person = await leaverWithHistory("Vera Example", addDays(today, -1));
    const before = await totals(person.record, person.id);
    expect((await apiClient(editor).rpc("erase_former_employee", { p_employee_id: person.record, p_confirm: "Vera Example" })).error?.code).toBe("42501");
    expect((await apiClient(owner).rpc("erase_former_employee", { p_employee_id: person.record, p_confirm: "Vera" })).error?.code).toBe("PT422");
    expect((await apiClient(owner).rpc("erase_former_employee", { p_employee_id: person.record, p_confirm: "Vera Example" })).error).toBeNull();
    expect(await totals(person.record, person.id)).toEqual(before);
    expect(await traces("Vera Example", person.email)).toEqual([]);
    expect(await sql("select 1 from public.time_entries where profile_id = $1 and note is not null", [person.id])).toEqual([]);
    const [{ full_name }] = await sql<{ full_name: string }>("select full_name from public.employees where id = $1", [person.record]);
    expect(full_name).toMatch(/^Former employee #\d+$/);
    expect((await apiClient(owner).rpc("restore_leaver", { p_employee_id: person.record })).error?.code).toBe("PT409");
  });

  it("is refused for someone who has not left", async () => {
    const person = await addPerson("Wes Example");
    expect((await apiClient(owner).rpc("erase_former_employee", { p_employee_id: person.record, p_confirm: "Wes Example" })).error?.code).toBe("PT409");
  });

  it("happens by itself after the owner's number of years, and not before", async () => {
    expect((await apiClient(editor).rpc("set_retention", { p_years: 1 })).error?.code).toBe("42501");
    const old = await leaverWithHistory("Xia Example", addDays(today, -400));
    const recent = await leaverWithHistory("Yan Example", addDays(today, -1));
    const before = await totals(old.record, old.id);
    // With no number set, nothing is removed.
    await apiClient(owner).rpc("set_retention", { p_years: null as never });
    await sql("select public.finish_leavers()");
    expect(await sql("select erased_at from public.employees where id = $1", [old.record])).toEqual([{ erased_at: null }]);
    expect((await apiClient(owner).rpc("set_retention", { p_years: 1 })).error).toBeNull();
    await sql("select public.finish_leavers()");
    expect(await traces("Xia Example", old.email)).toEqual([]);
    expect(await totals(old.record, old.id)).toEqual(before);
    expect(await sql("select erased_at is null as kept from public.employees where id = $1", [recent.record])).toEqual([{ kept: true }]);
    await apiClient(owner).rpc("set_retention", { p_years: null as never });
  });
});

describe("the daily job", () => {
  it("counts each leaver once, even with answered review requests on closed pull requests", async () => {
    const reviewer = await addPerson("Una Example");
    const author = await addPerson("Ivo Example");
    const [{ id: pull }] = await sql<{ id: string }>(
      `insert into public.pull_requests (repo, number, title, url, author_login, state, draft, files_changed, additions, deletions, created_at, updated_at)
       values ('example/repo', $1, 'Fix maps', 'https://github.com/example/repo/pull/2', 'ivo', 'merged', false, 1, 1, 0, now(), now()) returning id`,
      [Math.floor(Math.random() * 1e6)],
    );
    await sql("insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id, email_status) values ($1, $2, $3, $4, 'sent')", [
      project, pull, author.record, reviewer.record,
    ]);
    // Marked by hand in the past, so the job finishes leaving for them.
    await sql("update public.employees set left_on = $2 where id = $1", [reviewer.record, addDays(today, -2)]);
    const first = (await sql<{ r: { finished: number } }>("select public.finish_leavers() as r"))[0].r;
    expect(first.finished).toBeGreaterThanOrEqual(1);
    expect(await row(reviewer.record)).toMatchObject({ status: "archived" });
    // A merged pull request's request stays as it was.
    expect(await sql("select cancelled_at from public.review_requests where reviewer_id = $1", [reviewer.record])).toEqual([{ cancelled_at: null }]);
    // Everyone is finished now, so a second run that day has nothing to do.
    const again = (await sql<{ r: { finished: number; erased: number } }>("select public.finish_leavers() as r"))[0].r;
    expect(again.finished).toBe(0);
  });
});
