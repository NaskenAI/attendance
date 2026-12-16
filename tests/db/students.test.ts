import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { timeZoneNames } from "@/lib/timezones";
import { assertLocalDevelopment, seed } from "@/scripts/seed.mts";
import { apiClient, createUserWithRole, db, sql, stack } from "../helpers/supabase";

let api: ReturnType<typeof apiClient>;
let classId: string;

beforeAll(async () => {
  api = apiClient(await createUserWithRole("admin"));
  const { data, error } = await api.from("classes").insert({ name: "Import test", timezone: "Asia/Kolkata" }).select("id").single();
  if (error) throw error;
  classId = data.id;
});
afterAll(() => db.end());

describe("adding many students", () => {
  it("adds every row or none, and logs each student", async () => {
    const row = (n: number) => ({ class_id: classId, full_name: `Import ${n}`, roll_number: `I${n}` });
    const first = await api.from("students").insert([row(1), row(2)]);
    expect(first.error).toBeNull();
    const clash = await api.from("students").insert([row(3), { ...row(4), roll_number: "i2" }]);
    expect(clash.error?.code).toBe("23505");

    const saved = await sql("select full_name from public.students where class_id = $1 order by 1", [classId]);
    expect(saved.map((student) => student.full_name)).toEqual(["Import 1", "Import 2"]);
    const log = await sql("select action from public.audit_log where related_id = $1", [classId]);
    expect(log.map((entry) => entry.action)).toEqual(["student.created", "student.created"]);
  });
});

it("the database knows every timezone the class form offers", async () => {
  const unknown = await sql(
    "select name from unnest($1::text[]) as offered (name) where name not in (select name from pg_timezone_names)",
    [timeZoneNames()],
  );
  expect(unknown).toEqual([]);
});

describe("seed script", () => {
  it("refuses production and any database that is not local", () => {
    const hosted = "postgresql://postgres:x@db.abcdefghijklmnopqrst.supabase.co:5432/postgres";
    expect(() => assertLocalDevelopment(hosted, {})).toThrow("only writes to the local database");
    for (const env of [{ NODE_ENV: "production" }, { VERCEL: "1" }, { VERCEL_ENV: "preview" }]) {
      expect(() => assertLocalDevelopment(stack.DB_URL, env)).toThrow("does not run in production");
    }
    expect(() => assertLocalDevelopment(stack.DB_URL, {})).not.toThrow();
  });

  it("adds one demo class however often it runs", async () => {
    const client = await db.connect();
    try {
      await client.query("begin");
      const added = await seed(client);
      expect([0, 30]).toContain(added);
      expect(await seed(client)).toBe(0);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});
