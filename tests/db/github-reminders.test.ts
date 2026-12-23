import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createUserWithRole, sql, uniqueEmail } from "../helpers/database";

const zone = "Asia/Kolkata";
const today = todayIn(zone);
let project: string;
let editor: string;
let viewer: string;
let stranger: string;
const people: Record<string, string> = {};

// Reminders count against today's email limit, which the browser tests that follow on the same database expect to be full.
afterAll(async () => {
  await sql("delete from public.audit_log where action = 'github.reminded' and related_id = $1", [project]);
});

type Listed = { id: string; name: string; has_email: boolean; reminded_today: boolean };
const listed = async (who: string) => ((await apiClient(who).rpc("github_not_connected", { p_project_id: project })).data ?? []) as Listed[];
const names = async (who: string) => (await listed(who)).map(({ name }) => name);
const claim = (who: string) => apiClient(who).rpc("claim_github_reminders", { p_project_id: project });

beforeAll(async () => {
  project = await addProjectRow("Connecting", { timezone: zone });
  const other = await addProjectRow("Elsewhere", { timezone: zone });
  editor = await createUserWithRole("admin");
  viewer = await createUserWithRole("admin");
  stranger = await createUserWithRole("admin");
  await giveAccess(editor, project);
  await giveAccess(viewer, project, "view");
  await giveAccess(stranger, other);
  const add = async (key: string, name: string, more: Parameters<typeof addEmployeeRow>[2] = {}) =>
    (people[key] = await addEmployeeRow(project, name, { email: uniqueEmail("gh"), start: "2026-01-01", ...more }));
  await add("waiting", "Ada Example");
  await add("noEmail", "Bo Example", { email: undefined });
  await sql("update public.employees set email = null where id = $1", [people.noEmail]);
  await add("connected", "Cy Example");
  await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, 'cy-example')", [people.connected, 7_000_001]);
  await add("archived", "Di Example", { archived: "2026-06-01" });
  await add("left", "Ed Example");
  await sql("update public.employees set left_on = $2 where id = $1", [people.left, addDays(today, -1)]);
  await add("leaving", "Fa Example");
  await sql("update public.employees set left_on = $2 where id = $1", [people.leaving, addDays(today, 3)]);
  // Someone in the app, on another project.
  const elsewhere = await addEmployeeRow(other, "Gu Example", { email: uniqueEmail("gh"), start: "2026-01-01" });
  await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, 'gu-example')", [elsewhere, 7_000_002]);
});

describe("not connected to GitHub yet", () => {
  it("lists active people without an account, leaving out archived people and those past their last day", async () => {
    expect(await names(editor)).toEqual(["Ada Example", "Bo Example", "Fa Example"]);
    expect((await listed(editor)).find(({ name }) => name === "Bo Example")).toMatchObject({ has_email: false, reminded_today: false });
  });

  it("is shown to everyone who can see the project, View included, and to nobody else", async () => {
    expect(await names(viewer)).toEqual(await names(editor));
    expect((await apiClient(stranger).rpc("github_not_connected", { p_project_id: project })).error?.code).toBe("42501");
  });
});

describe("GitHub accounts that don't match anyone", () => {
  it("says only which accounts someone in the app has linked", async () => {
    const { data } = await apiClient(viewer).rpc("github_accounts_linked", { p_project_id: project, p_ids: [7_000_001, 7_000_002, 7_000_003] });
    // Linked here, linked on another project, and nobody's.
    expect([...(data ?? [])].sort()).toEqual([7_000_001, 7_000_002]);
    expect((await apiClient(stranger).rpc("github_accounts_linked", { p_project_id: project, p_ids: [7_000_002] })).error?.code).toBe("42501");
  });
});

describe("reminders", () => {
  it("are for editors only", async () => {
    expect((await claim(viewer)).error?.code).toBe("42501");
    expect((await claim(stranger)).error?.code).toBe("42501");
  });

  it("go at most once a day to each person with an email, each in the audit log", async () => {
    const used = async () => (await sql<{ n: number }>("select private.emails_used_today() as n"))[0].n;
    const before = await used();
    const first = (await claim(editor)).data as { id: string; email: string }[];
    expect(first.map(({ id }) => id).sort()).toEqual([people.waiting, people.leaving].sort());
    expect(await used()).toBe(before + 2);
    const logged = await sql("select actor_id, related_id from public.audit_log where action = 'github.reminded' and entity_id = $1", [people.waiting]);
    expect(logged).toEqual([{ actor_id: editor, related_id: project }]);
    // A second press the same day sends nothing, and the list says so.
    expect((await claim(editor)).data).toEqual([]);
    expect((await listed(viewer)).find(({ id }) => id === people.waiting)?.reminded_today).toBe(true);
    // The next day they can be reminded again.
    await sql("update public.audit_log set created_at = created_at - interval '1 day' where action = 'github.reminded' and entity_id = $1", [people.waiting]);
    expect(((await claim(editor)).data as { id: string }[]).map(({ id }) => id)).toEqual([people.waiting]);
  });
});
