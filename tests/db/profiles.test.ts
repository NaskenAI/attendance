import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiClient,
  createAuthUser,
  createUserWithRole,
  db,
  ensureSuperAdmin,
  roleOf,
  sql,
  SUPER_ADMIN_EMAIL,
  uniqueEmail,
} from "../helpers/supabase";

let superAdminId: string;
beforeAll(async () => {
  superAdminId = await ensureSuperAdmin();
});
afterAll(() => db.end());

describe("profile creation", () => {
  it("makes the configured Google account super admin with no manual SQL", async () => {
    expect(await roleOf(superAdminId)).toBe("super_admin");
  });

  it("makes every other verified Google account pending", async () => {
    expect(await roleOf(await createAuthUser(uniqueEmail("new")))).toBe("pending");
  });

  it("stores the email in lower case", async () => {
    const id = await createAuthUser(uniqueEmail("MiXeD"));
    const [row] = await sql<{ email: string }>("select email from public.profiles where id = $1", [id]);
    expect(row.email).toMatch(/^mixed-/);
  });

  it.each([
    ["Google has not verified the email", { emailVerified: false }],
    ["the auth server has not confirmed the email", { confirmed: false }],
    ["the provider is not Google", { provider: "email" }],
    ["the account has a password", { password: "$2a$10$abcdefghijklmnopqrstuv" }],
  ])("creates no profile when %s", async (_reason, options) => {
    expect(await roleOf(await createAuthUser(uniqueEmail("no-profile"), options))).toBeUndefined();
  });

  it("ignores claims a user can write into their own metadata", async () => {
    const id = await createAuthUser(uniqueEmail("liar"), {
      userMetadata: { email: SUPER_ADMIN_EMAIL, email_verified: true, role: "super_admin" },
    });
    expect(await roleOf(id)).toBe("pending");
  });
});

describe("super admin lock", () => {
  const demotions = ["admin", "pending", "rejected", "revoked"] as const;

  it.each(demotions)("the database owner cannot set the role to %s", async (role) => {
    await expect(
      sql("update public.profiles set role = $2 where id = $1", [superAdminId, role]),
    ).rejects.toThrow("cannot be changed");
  });

  it("the email cannot be changed and the row cannot be deleted", async () => {
    await expect(
      sql("update public.profiles set email = 'x@example.com' where id = $1", [superAdminId]),
    ).rejects.toThrow("cannot be changed");
    await expect(sql("delete from public.profiles where id = $1", [superAdminId])).rejects.toThrow(
      "cannot be deleted",
    );
    await expect(sql("truncate public.profiles cascade")).rejects.toThrow("cannot be truncated");
  });

  it("deleting the login account is blocked too", async () => {
    await expect(sql("delete from auth.users where id = $1", [superAdminId])).rejects.toThrow(
      "cannot be deleted",
    );
  });

  it("nobody else can become super admin", async () => {
    const id = await createUserWithRole("admin");
    await expect(
      sql("update public.profiles set role = 'super_admin' where id = $1", [id]),
    ).rejects.toThrow("only the configured account");
  });

  it.each(["super admin", "admin"])("a %s session cannot change it through the API", async (who) => {
    const api = apiClient(who === "admin" ? await createUserWithRole("admin") : superAdminId);
    expect((await api.from("profiles").update({ role: "admin" }).eq("id", superAdminId)).error?.code).toBe("42501");
    expect((await api.from("profiles").delete().eq("id", superAdminId)).error?.code).toBe("42501");
    for (const decision of ["approve", "reject", "revoke", "restore"] as const) {
      const { error } = await api.rpc("decide_access", {
        p_profile_id: superAdminId,
        p_decision: decision,
      });
      expect(error).not.toBeNull();
    }
    expect(await roleOf(superAdminId)).toBe("super_admin");
  });
});

describe("approving and revoking admins", () => {
  it("lets the super admin approve, revoke and restore, and logs each step", async () => {
    const id = await createUserWithRole("pending");
    const api = apiClient(superAdminId);
    for (const [decision, role] of [
      ["approve", "admin"],
      ["revoke", "revoked"],
      ["restore", "admin"],
    ] as const) {
      const { data, error } = await api.rpc("decide_access", { p_profile_id: id, p_decision: decision });
      expect(error).toBeNull();
      expect(data).toBe(role);
    }
    const log = await sql("select action, actor_id from public.audit_log where entity_id = $1 order by id", [id]);
    expect(log).toEqual([
      { action: "admin.approved", actor_id: superAdminId },
      { action: "admin.revoked", actor_id: superAdminId },
      { action: "admin.restored", actor_id: superAdminId },
    ]);
  });

  it("can reject a request and approve it later", async () => {
    const id = await createUserWithRole("pending");
    const api = apiClient(superAdminId);
    await api.rpc("decide_access", { p_profile_id: id, p_decision: "reject" });
    expect(await roleOf(id)).toBe("rejected");
    await api.rpc("decide_access", { p_profile_id: id, p_decision: "approve" });
    expect(await roleOf(id)).toBe("admin");
  });

  it("refuses a decision that does not fit the current role", async () => {
    const id = await createUserWithRole("pending");
    const { error } = await apiClient(superAdminId).rpc("decide_access", {
      p_profile_id: id,
      p_decision: "revoke",
    });
    expect(error?.code).toBe("22023");
  });

  it.each(["admin", "pending", "rejected", "revoked"] as const)(
    "a user who is %s cannot decide anything, including about themselves",
    async (role) => {
      const caller = await createUserWithRole(role);
      const pending = await createUserWithRole("pending");
      const otherAdmin = await createUserWithRole("admin");
      const api = apiClient(caller);
      for (const [target, decision] of [
        [pending, "approve"],
        [pending, "reject"],
        [otherAdmin, "revoke"],
        [caller, "approve"],
        [caller, "restore"],
      ] as const) {
        const { error } = await api.rpc("decide_access", { p_profile_id: target, p_decision: decision });
        expect(error?.code).toBe("42501");
      }
      expect((await api.from("profiles").update({ role: "admin" }).eq("id", caller)).error?.code).toBe("42501");
      expect(await roleOf(caller)).toBe(role);
      expect(await roleOf(pending)).toBe("pending");
      expect(await roleOf(otherAdmin)).toBe("admin");
    },
  );
});

describe("access requests", () => {
  const note = { p_full_name: "Asha Rao", p_organisation: "Example College", p_reason: "I teach CNS" };

  it("a pending user can save their own note", async () => {
    const id = await createUserWithRole("pending");
    expect((await apiClient(id).rpc("submit_access_request", note)).error).toBeNull();
    const { data } = await apiClient(id).from("profiles").select("full_name, organisation, request_reason");
    expect(data).toEqual([
      { full_name: "Asha Rao", organisation: "Example College", request_reason: "I teach CNS" },
    ]);
  });

  it("is limited to five an hour", async () => {
    const api = apiClient(await createUserWithRole("pending"));
    for (let i = 0; i < 5; i += 1) {
      expect((await api.rpc("submit_access_request", note)).error).toBeNull();
    }
    const { error, status } = await api.rpc("submit_access_request", note);
    expect(error).not.toBeNull();
    expect(status).toBe(429);
  });

  it.each(["rejected", "revoked", "admin"] as const)("is closed to a user who is %s", async (role) => {
    const { error } = await apiClient(await createUserWithRole(role)).rpc("submit_access_request", note);
    expect(error?.code).toBe("42501");
  });

  it("only the super admin can read other people's profiles", async () => {
    const pending = await createUserWithRole("pending");
    const admin = await createUserWithRole("admin");
    for (const id of [pending, admin]) {
      const { data } = await apiClient(id).from("profiles").select("id");
      expect(data).toEqual([{ id }]);
    }
    const { data } = await apiClient(superAdminId).from("profiles").select("id").in("id", [pending, admin]);
    expect(data).toHaveLength(2);
  });
});
