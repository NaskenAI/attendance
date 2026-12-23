import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addProjectRow, addEmployeeRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

type Entry = { key: string; kind: string; title: string; overdue: boolean; hideable: boolean };
type Attention = { todo: Entry[]; news: Entry[]; total: number; counts: Record<string, number>; open_panel: boolean; dismissed: string[] };

const who: Record<string, string> = {};
let alpha: string;
let beta: string;

const join = async (key: string, project: string, name: string) => {
  const email = uniqueEmail("attention");
  await addEmployeeRow(project, name, { email, start: "2026-01-01" });
  who[key] = await createAuthUser(email);
};
const rpc = async <T,>(as: string, name: string, args: Record<string, unknown> = {}, claims?: Record<string, string>) => {
  const { data, error } = await apiClient(who[as], claims).rpc(name as never, args as never);
  if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code });
  return data as T;
};
const code = async (as: string, name: string, args: Record<string, unknown> = {}) => (await apiClient(who[as]).rpc(name as never, args as never)).error?.code ?? null;
const attention = (as: string, claims?: Record<string, string>) => rpc<Attention>(as, "my_attention", { p_github: false }, claims);
const unread = async (as: string, kind: string, id: string) => (await rpc<string[]>(as, "unread_items", { p_kind: kind, p_ids: [id] })).includes(id);
const ask = (by: string, to: string, title: string) => rpc<string>(by, "create_work_item", { p_project_id: alpha, p_title: `${title} ${crypto.randomUUID().slice(0, 6)}`, p_details: "", p_assignee_id: who[to] });

beforeAll(async () => {
  who.owner = await ensureSuperAdmin();
  alpha = await addProjectRow("Project Alpha");
  beta = await addProjectRow("Project Beta");
  who.manager = await createUserWithRole("admin");
  await giveAccess(who.manager, alpha);
  await join("priya", alpha, "Priya Example");
  await join("ravi", alpha, "Ravi Example");
  await join("omar", beta, "Omar Example");
  // Each person's clean slate starts when they first load the counts.
  for (const key of ["owner", "manager", "priya", "ravi", "omar"]) await attention(key);
});

afterAll(async () => {
  await sql("delete from public.audit_log where action = 'attention.emailed' and entity_id = any($1::uuid[])", [Object.values(who)]);
});

describe("unread", () => {
  it("is unread until opened, and again after someone else changes it, but not after the person's own change", async () => {
    const item = await ask("priya", "ravi", "Check the invoice");
    expect(await unread("ravi", "work_item", item)).toBe(true);
    // Priya made it, so it isn't unread for her.
    expect(await unread("priya", "work_item", item)).toBe(false);
    await rpc("ravi", "mark_read", { p_kind: "work_item", p_ids: [item] });
    expect(await unread("ravi", "work_item", item)).toBe(false);
    await rpc("ravi", "add_work_update", { p_item_id: item, p_note: "On it" });
    expect(await unread("ravi", "work_item", item)).toBe(false);
    // Ravi's update is a change for Priya.
    expect(await unread("priya", "work_item", item)).toBe(true);
    await rpc("priya", "add_work_update", { p_item_id: item, p_note: "Thanks" });
    expect(await unread("ravi", "work_item", item)).toBe(true);
    const news = (await attention("ravi")).news;
    expect(news.find(({ key }) => key === `work_item:${item}`)).toMatchObject({ kind: "work_item" });
  });

  it("is never told about items the person can't see, and markers are their own", async () => {
    const item = await ask("priya", "ravi", "Private ask");
    expect(await unread("omar", "work_item", item)).toBe(false);
    await rpc("omar", "mark_read", { p_kind: "work_item", p_ids: [item] });
    expect(await sql("select 1 from public.read_markers where profile_id = $1 and item_id = $2", [who.omar, item])).toHaveLength(0);
    await rpc("ravi", "mark_read", { p_kind: "work_item", p_ids: [item] });
    const { data } = await apiClient(who.priya).from("read_markers").select("profile_id").eq("item_id", item);
    expect(data).toEqual([]);
    expect((await apiClient(who.priya).from("read_markers").insert({ profile_id: who.ravi, kind: "work_item", item_id: item })).error).not.toBeNull();
    expect((await apiClient().rpc("my_attention", { p_github: false })).error).not.toBeNull();
  });
});

describe("To do", () => {
  it("keeps an entry until it is done, not when it is read", async () => {
    const item = await ask("priya", "ravi", "Send the slides");
    const has = async () => (await attention("ravi")).todo.some(({ key }) => key === `work_item:${item}`);
    expect(await has()).toBe(true);
    await rpc("ravi", "mark_read", { p_kind: "work_item", p_ids: [item] });
    expect(await has()).toBe(true);
    await rpc("ravi", "set_work_state", { p_item_id: item, p_state: "done" });
    expect(await has()).toBe(false);
  });

  it("hides an entry until tomorrow, but never an overdue item or required reading", async () => {
    const later = await ask("priya", "ravi", "Tidy the wiki");
    await rpc("ravi", "hide_todo", { p_key: `work_item:${later}` });
    expect((await attention("ravi")).todo.some(({ key }) => key === `work_item:${later}`)).toBe(false);
    const [{ tomorrow }] = await sql<{ tomorrow: boolean }>("select until = (now() at time zone 'Asia/Kolkata')::date + 1 as tomorrow from public.hidden_todos where profile_id = $1 and key = $2", [who.ravi, `work_item:${later}`]);
    expect(tomorrow).toBe(true);

    const late = await ask("priya", "ravi", "Overdue thing");
    await sql("update public.work_items set due_on = current_date - 3 where id = $1", [late]);
    const entry = (await attention("ravi")).todo.find(({ key }) => key === `work_item:${late}`);
    expect(entry).toMatchObject({ overdue: true, hideable: false });
    expect(await code("ravi", "hide_todo", { p_key: `work_item:${late}` })).toBe("22023");

    const section = await rpc<string>("manager", "save_knowledge_section", { p_section_id: null, p_title: `Rules ${crypto.randomUUID().slice(0, 6)}` });
    const page = await rpc<string>("manager", "create_knowledge_page", { p_section_id: section, p_project_id: alpha, p_title: `Leave ${crypto.randomUUID().slice(0, 6)}`, p_body: "Ask early." });
    await rpc("manager", "set_knowledge_required", { p_page_id: page, p_required: "project" });
    const reading = (await attention("ravi")).todo.find(({ key }) => key === `knowledge_page:${page}`);
    expect(reading).toMatchObject({ hideable: false });
    expect(await code("ravi", "hide_todo", { p_key: `knowledge_page:${page}` })).toBe("22023");
    // It leaves To do only once confirmed.
    await rpc("ravi", "confirm_knowledge_page", { p_page_id: page });
    expect((await attention("ravi")).todo.some(({ key }) => key === `knowledge_page:${page}`)).toBe(false);
  });
});

describe("counts", () => {
  it("are only ever the viewer's own", async () => {
    const before = (await attention("omar")).counts.work;
    const item = await ask("priya", "ravi", "Not for Omar");
    const omar = await attention("omar");
    expect(omar.counts.work).toBe(before);
    expect(JSON.stringify(omar)).not.toContain(item);
    expect((await attention("ravi")).counts.work).toBeGreaterThan(0);
    // The function takes no person: there is no way to ask about someone else.
    expect(await code("omar", "my_attention", { p_github: false, p_profile_id: who.ravi } as never)).not.toBeNull();
  });
});

describe("the panel", () => {
  it("opens by itself once in each sign-in session", async () => {
    await ask("priya", "ravi", "Something to do");
    const first = { session_id: crypto.randomUUID() };
    expect((await attention("ravi", first)).open_panel).toBe(true);
    await rpc("ravi", "attention_panel_opened", {}, first);
    expect((await attention("ravi", first)).open_panel).toBe(false);
    expect((await attention("ravi", { session_id: crypto.randomUUID() })).open_panel).toBe(true);
  });
});

describe("the morning summary", () => {
  it("goes only to people with something to do, in their local morning, once a day", async () => {
    await rpc("ravi", "save_attention_settings", { p_show_tips: true, p_morning_email: true });
    await rpc("omar", "save_attention_settings", { p_show_tips: true, p_morning_email: true });
    await sql("update public.attention_settings set morning_sent_on = null where profile_id = any($1::uuid[])", [[who.ravi, who.omar]]);
    const run = async (at: string) =>
      (await sql<{ profile_id: string }>("select profile_id from public.morning_summaries(false, $1::timestamptz)", [at])).map(({ profile_id }) => profile_id);
    // 17:30 in Kolkata: not morning.
    expect(await run("2027-03-01T12:00:00Z")).not.toContain(who.ravi);
    // 09:30 in Kolkata: Ravi has work items to do; Omar has nothing.
    const morning = await run("2027-03-02T04:00:00Z");
    expect(morning).toContain(who.ravi);
    expect(morning).not.toContain(who.omar);
    expect(await run("2027-03-02T04:30:00Z")).not.toContain(who.ravi);
    expect(await sql("select 1 from public.audit_log where action = 'attention.emailed' and entity_id = $1", [who.ravi])).toHaveLength(1);
    // Only the daily job can call it.
    expect(await code("ravi", "morning_summaries", { p_github: false })).toBe("42501");
  });
});

describe("the private helpers behind the counts", () => {
  it("can't be run by a signed-in person or anyone signed out; only through the public functions", async () => {
    const helpers = [
      "private.zone_of(uuid)", "private.my_attention_settings()", "private.can_see_item(text, uuid)", "private.last_change(text, uuid, uuid)",
      "private.is_unread(text, uuid, timestamptz)", "private.attention_todo(boolean)", "private.attention_news(timestamptz)", "private.attention_counts(timestamptz)",
    ];
    const rows = await sql<{ helper: string; signed_in: boolean; signed_out: boolean }>(
      "select h as helper, has_function_privilege('authenticated', h, 'execute') as signed_in, has_function_privilege('anon', h, 'execute') as signed_out from unnest($1::text[]) h",
      [helpers],
    );
    expect(rows.filter(({ signed_in, signed_out }) => signed_in || signed_out)).toEqual([]);
  });
});
