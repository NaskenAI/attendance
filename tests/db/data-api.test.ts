import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PostgrestClient } from "@supabase/postgrest-js";
import { accessTokenFor, createUserWithRole, db, ensureSuperAdmin, stack } from "../helpers/database";

beforeAll(() => {
  for (const [name, value] of Object.entries(stack.env)) vi.stubEnv(name, value);
});
afterAll(() => db.end());

it("answers the app's own signed requests as that person, and refuses the rest", async () => {
  const { connect } = await import("@/lib/database/api");
  const [owner, pending] = [await ensureSuperAdmin(), await createUserWithRole("pending")];
  const profiles = async (sub: string) => (await connect({ role: "authenticated", sub, session_id: "s" }).from("profiles").select("id")).data?.map(({ id }) => id);
  expect(await profiles(pending)).toEqual([pending]);
  expect((await profiles(owner))!.length).toBeGreaterThan(1);
  expect((await connect(null).from("profiles").select("id")).error).not.toBeNull();
  expect((await connect({ role: "authenticated", sub: owner, session_id: "s" }).rpc("finish_leavers")).error?.code).toBe("42501");

  const using = (token: string) => new PostgrestClient(stack.env.DATA_API_URL, { headers: { Authorization: `Bearer ${token}` } }).from("profiles").select("id");
  const [head, , signature] = accessTokenFor({ sub: pending }).split(".");
  const forged = Buffer.from(JSON.stringify({ sub: owner, role: "service_role", aud: "attendance-data-api", exp: 4102444800 })).toString("base64url");
  expect((await using(`${head}.${forged}.${signature}`)).status).toBe(401);
  expect((await using(accessTokenFor({ sub: owner, aud: "another-app" }))).status).toBe(401);
});
