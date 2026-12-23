import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addEmployeeRow, addProjectRow, createManager } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/database";

type Result = { status?: "approved" | "invited"; problem?: string; id?: string; emailed?: boolean } & Record<string, unknown>;

let owner: ReturnType<typeof apiClient>;
let alpha: string;
let beta: string;
let closed: string;

beforeAll(async () => {
  owner = apiClient(await ensureSuperAdmin());
  alpha = await addProjectRow("Invite Alpha");
  beta = await addProjectRow("Invite Beta");
  closed = await addProjectRow("Invite Closed");
});
// The emails claimed here would count against the day's limit in the browser tests, which share the database.
afterAll(async () => {
  await sql("delete from public.audit_log where action in ('manager_invite.emailed', 'employee_invite.emailed')");
  await db.end();
});

const invite = async (email: string, access: { project_id: string; level: "view" | "manage" }[], options: { confirm?: boolean; api?: typeof owner } = {}) => {
  const { data, error } = await (options.api ?? owner).rpc("invite_manager", {
    p_email: email, p_full_name: "Invited Person", p_access: access, p_confirm: options.confirm ?? false,
  });
  if (error) throw error;
  return data as unknown as Result;
};
const profileOf = async (id: string) =>
  (await sql<{ role: string; decided_by: string | null }>("select role::text, decided_by from public.profiles where id = $1", [id]))[0];
const accessOf = (id: string) => sql("select project_id, level::text from public.project_access where profile_id = $1 order by level", [id]);
const auditFor = (id: string) => sql<{ action: string }>("select action from public.audit_log where entity_id = $1 order by created_at, action", [id]);

describe("an invited email", () => {
  it("becomes a manager on first sign-in, with exactly the invited access, and the invite is used", async () => {
    const email = uniqueEmail("invited");
    // A project archived after the invite is never given.
    const result = await invite(email, [{ project_id: alpha, level: "manage" }, { project_id: beta, level: "view" }, { project_id: closed, level: "view" }]);
    expect(result).toMatchObject({ status: "invited", emailed: false });
    await sql("update public.projects set archived = true where id = $1", [closed]);

    const id = await createAuthUser(email);
    expect(await profileOf(id)).toMatchObject({ role: "admin", decided_by: expect.any(String) });
    expect(await accessOf(id)).toEqual([{ project_id: alpha, level: "manage" }, { project_id: beta, level: "view" }]);
    expect(await sql("select used_by from public.manager_invites where id = $1", [result.id])).toEqual([{ used_by: id }]);
    expect((await auditFor(result.id!)).map(({ action }) => action)).toEqual(["manager_invite.created", "manager_invite.used"]);
    await sql("update public.projects set archived = false where id = $1", [closed]);
  });

  it("matches whatever the letter case", async () => {
    const email = uniqueEmail("cased");
    await invite(email.toUpperCase(), [{ project_id: alpha, level: "view" }]);
    const id = await createAuthUser(email.replace(/^c/, "C"));
    expect(await profileOf(id)).toMatchObject({ role: "admin" });
    expect(await accessOf(id)).toEqual([{ project_id: alpha, level: "view" }]);
  });

  it("doesn't match an email Google didn't verify, or an account made with a password", async () => {
    const email = uniqueEmail("unverified");
    await invite(email, [{ project_id: alpha, level: "manage" }]);
    const id = await createAuthUser(email, { emailVerified: false });
    expect(await sql("select 1 from public.profiles where id = $1 and role = 'admin'", [id])).toEqual([]);
    expect(await accessOf(id)).toEqual([]);
    expect(await sql("select used_at from public.manager_invites where email = $1", [email])).toEqual([{ used_at: null }]);

    const other = uniqueEmail("password");
    await invite(other, [{ project_id: alpha, level: "manage" }]);
    const withPassword = await createAuthUser(other, { password: "x" });
    expect(await accessOf(withPassword)).toEqual([]);
  });

  it("does nothing once expired or revoked: they land as a request", async () => {
    const [late, taken] = [uniqueEmail("expired"), uniqueEmail("revoked")];
    const expired = await invite(late, [{ project_id: alpha, level: "manage" }]);
    await sql("update public.manager_invites set expires_at = now() - interval '1 minute' where id = $1", [expired.id]);
    const revoked = await invite(taken, [{ project_id: alpha, level: "manage" }]);
    expect((await owner.rpc("revoke_manager_invite", { p_invite_id: revoked.id! })).error).toBeNull();
    for (const email of [late, taken]) {
      const id = await createAuthUser(email);
      expect(await profileOf(id)).toMatchObject({ role: "pending" });
      expect(await accessOf(id)).toEqual([]);
    }
    expect((await auditFor(revoked.id!)).map(({ action }) => action)).toEqual(["manager_invite.created", "manager_invite.revoked"]);
  });

  it("can be renewed when expired, and then works", async () => {
    const email = uniqueEmail("renewed");
    const result = await invite(email, [{ project_id: beta, level: "view" }]);
    await sql("update public.manager_invites set expires_at = now() - interval '1 day' where id = $1", [result.id]);
    expect(await invite(email, [])).toEqual({ problem: "invited", id: result.id });
    expect((await owner.rpc("renew_manager_invite", { p_invite_id: result.id! })).data).toBe(false);
    const id = await createAuthUser(email);
    expect(await accessOf(id)).toEqual([{ project_id: beta, level: "view" }]);
  });

  it("can have its access changed before it is used", async () => {
    const email = uniqueEmail("changed");
    const result = await invite(email, [{ project_id: alpha, level: "manage" }]);
    const changed = await owner.rpc("change_manager_invite", { p_invite_id: result.id!, p_access: [{ project_id: beta, level: "view" }] });
    expect(changed.error).toBeNull();
    const id = await createAuthUser(email);
    expect(await accessOf(id)).toEqual([{ project_id: beta, level: "view" }]);
    expect((await owner.rpc("change_manager_invite", { p_invite_id: result.id!, p_access: [] })).error?.code).toBe("PT409");
  });
});

describe("the invite email", () => {
  it("takes one of the day's emails when asked to, and none when the day's emails are used up", async () => {
    const left = async () => (await owner.rpc("emails_left_today")).data as number;
    const before = await left();
    const first = await owner.rpc("invite_manager", { p_email: uniqueEmail("emailed"), p_full_name: "Emailed", p_access: [], p_email_them: true });
    expect(first.data).toMatchObject({ status: "invited", emailed: true });
    expect(await left()).toBe(before - 1);
    expect((await auditFor((first.data as Result).id!)).map(({ action }) => action)).toEqual(["manager_invite.created", "manager_invite.emailed"]);
    if (before > 1) {
      await sql(
        `insert into public.audit_log (action, entity, entity_id) select 'test.emailed', 'test', gen_random_uuid() from generate_series(1, $1::integer)`,
        [before - 1],
      );
    }
    const second = await owner.rpc("invite_manager", { p_email: uniqueEmail("unsent"), p_full_name: "Unsent", p_access: [], p_email_them: true });
    expect(second.data).toMatchObject({ status: "invited", emailed: false });
    await sql("delete from public.audit_log where action = 'test.emailed'");
  });
});

describe("without an invite", () => {
  it("someone still lands as a request", async () => {
    const id = await createAuthUser(uniqueEmail("uninvited"));
    expect(await profileOf(id)).toMatchObject({ role: "pending" });
  });
});

describe("adding a manager by email", () => {
  it("approves at once someone who signed in and is waiting, with the chosen access", async () => {
    const id = await createUserWithRole("pending");
    const [{ email }] = await sql<{ email: string }>("select email from public.profiles where id = $1", [id]);
    const result = await invite(email, [{ project_id: alpha, level: "view" }]);
    expect(result).toMatchObject({ status: "approved" });
    expect(await profileOf(id)).toMatchObject({ role: "admin" });
    expect(await accessOf(id)).toEqual([{ project_id: alpha, level: "view" }]);
  });

  it("asks first about someone rejected or revoked before", async () => {
    for (const role of ["rejected", "revoked"] as const) {
      const id = await createUserWithRole(role);
      const [{ email }] = await sql<{ email: string }>("select email from public.profiles where id = $1", [id]);
      expect(await invite(email, [{ project_id: alpha, level: "manage" }])).toMatchObject({ problem: "confirm", role });
      expect(await profileOf(id)).toMatchObject({ role });
      expect(await invite(email, [{ project_id: alpha, level: "manage" }], { confirm: true })).toMatchObject({ status: "approved" });
      expect(await profileOf(id)).toMatchObject({ role: "admin" });
      expect(await accessOf(id)).toEqual([{ project_id: alpha, level: "manage" }]);
    }
  });

  it("refuses an employee's email, pointing at them, before and after they sign in", async () => {
    const email = uniqueEmail("staff");
    const employee = await addEmployeeRow(alpha, "Staff Person", { email });
    expect(await invite(email, [{ project_id: alpha, level: "manage" }])).toEqual({ problem: "employee", employee_id: employee, project_id: alpha, name: "Staff Person" });
    await createAuthUser(email);
    expect(await invite(email.toUpperCase(), [])).toMatchObject({ problem: "employee", employee_id: employee });
    expect(await sql("select 1 from public.manager_invites where email = $1", [email])).toEqual([]);
  });

  it("refuses a current manager, and points a former one at Restore", async () => {
    const manager = await createUserWithRole("admin");
    const [{ email }] = await sql<{ email: string }>("select email from public.profiles where id = $1", [manager]);
    expect(await invite(email, [])).toEqual({ problem: "manager" });
    await sql("update public.profiles set left_on = current_date - 1 where id = $1", [manager]);
    expect(await invite(email, [])).toMatchObject({ problem: "former_manager" });
  });

  it("takes only open projects, each once, with View or Edit", async () => {
    await sql("update public.projects set archived = true where id = $1", [closed]);
    for (const access of [[{ project_id: closed, level: "view" }], [{ project_id: alpha, level: "owner" }], [{ project_id: alpha, level: "view" }, { project_id: alpha, level: "manage" }]]) {
      const { error } = await owner.rpc("invite_manager", { p_email: uniqueEmail("bad"), p_full_name: "Bad", p_access: access });
      expect(error?.code).toBe("22023");
    }
    await sql("update public.projects set archived = false where id = $1", [closed]);
  });
});

describe("who can do it", () => {
  it("is the Owner only: a manager can't create, change, revoke, renew or read invites", async () => {
    const result = await invite(uniqueEmail("guarded"), [{ project_id: alpha, level: "view" }]);
    for (const api of [apiClient(await createManager()), apiClient(await createUserWithRole("employee")), apiClient(await createUserWithRole("pending"))]) {
      const tried = await api.rpc("invite_manager", { p_email: uniqueEmail("sneaky"), p_full_name: "Sneaky", p_access: [] });
      expect(tried.error?.code).toBe("42501");
      expect((await api.rpc("change_manager_invite", { p_invite_id: result.id!, p_access: [] })).error?.code).toBe("42501");
      expect((await api.rpc("revoke_manager_invite", { p_invite_id: result.id! })).error?.code).toBe("42501");
      expect((await api.rpc("renew_manager_invite", { p_invite_id: result.id! })).error?.code).toBe("42501");
      expect((await api.from("manager_invites").select("id")).data).toEqual([]);
      expect((await api.from("manager_invite_access").select("project_id")).data).toEqual([]);
      expect((await api.from("manager_invites").insert({ email: "x@example.com", full_name: "X" })).error?.code).toBe("42501");
    }
    expect((await owner.from("manager_invites").select("id").eq("id", result.id!)).data).toHaveLength(1);
  });
});

describe("an employee's sign-in email", () => {
  it("is taken once a day, for someone who hasn't signed in, by someone who can change the project", async () => {
    const email = uniqueEmail("newcomer");
    const employee = await addEmployeeRow(alpha, "New Comer", { email });
    const manager = apiClient(await createManager());
    const outsider = apiClient(await createUserWithRole("admin"));
    expect((await outsider.rpc("claim_sign_in_email", { p_employee_id: employee })).error?.code).toBe("42501");
    expect((await manager.rpc("claim_sign_in_email", { p_employee_id: employee })).data).toMatchObject({ email, name: "New Comer", project: "Invite Alpha" });
    expect((await manager.rpc("claim_sign_in_email", { p_employee_id: employee })).data).toBeNull();
    const { data } = await manager.from("employees").select("signed_in").eq("id", employee).single();
    expect(data).toEqual({ signed_in: false });
    await createAuthUser(email);
    expect((await manager.from("employees").select("signed_in").eq("id", employee).single()).data).toEqual({ signed_in: true });
  });
});
