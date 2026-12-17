import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addEmployeeRow, addProjectRow } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, sql, uniqueEmail } from "../helpers/supabase";

type Api = ReturnType<typeof apiClient>;
const link = { title: "Spec", purpose: "What to build", kind: "spec", url: "https://docs.example.com/d/1" } as const;
let admin: Api;
let projectId: string;
let first: Api;
let second: Api;
let outsider: Api;

async function employee(project: string, name: string) {
  const email = uniqueEmail("files");
  await addEmployeeRow(project, name, { email });
  return apiClient(await createAuthUser(email));
}
async function add(api: Api, values: object = {}) {
  return api.from("project_files").insert({ ...link, project_id: projectId, ...values }).select("id").single();
}

beforeAll(async () => {
  admin = apiClient(await createUserWithRole("admin"));
  projectId = await addProjectRow("Files project");
  first = await employee(projectId, "First Person");
  second = await employee(projectId, "Second Person");
  outsider = await employee(await addProjectRow("Another project"), "Out Sider");
});
afterAll(() => db.end());

describe("project files", () => {
  it("are seen by admins and the project's own employees only", async () => {
    const { data } = await add(first);
    for (const api of [admin, first, second]) {
      expect((await api.from("project_files").select("id").eq("id", data!.id)).data).toHaveLength(1);
    }
    expect((await outsider.from("project_files").select("id")).data).toEqual([]);
    expect((await outsider.rpc("project_file_list", { p_project_id: projectId })).data).toEqual([]);
  });

  it("list who added them, newest first, and whether the viewer may change them", async () => {
    await sql("delete from public.project_files where project_id = $1", [projectId]);
    await add(first, { title: "Older" });
    await add(admin, { title: "Newer" });
    const list = async (api: Api) =>
      (await api.rpc("project_file_list", { p_project_id: projectId })).data!.map((file) => [file.title, file.added_by_name, file.can_edit]);
    expect(await list(second)).toEqual([["Newer", "Test Person", false], ["Older", "First Person", false]]);
    expect((await list(first)).map(([, , edit]) => edit)).toEqual([false, true]);
    expect((await list(admin)).map(([, , edit]) => edit)).toEqual([true, true]);
  });

  it("are added by an employee to their own project only, in their own name", async () => {
    // Without asking for the row back, which the read rule alone would refuse.
    const { error } = await outsider.from("project_files").insert({ ...link, project_id: projectId });
    expect(error?.code).toBe("42501");
    const [{ id }] = await sql("select id from public.profiles where role = 'admin' limit 1");
    expect((await add(first, { added_by: id })).error?.code).toBe("42501");
  });

  it("are changed or deleted by whoever added them, or an admin", async () => {
    const { data } = await add(first);
    const change = (api: Api, values: object) => api.from("project_files").update(values).eq("id", data!.id).select("id");
    for (const api of [second, outsider]) {
      expect((await change(api, { title: "Hijacked" })).data).toEqual([]);
      expect((await api.from("project_files").delete().eq("id", data!.id).select("id")).data).toEqual([]);
    }
    expect((await change(first, { title: "Mine" })).data).toHaveLength(1);
    expect((await change(admin, { title: "Fixed" })).data).toHaveLength(1);
    expect((await change(first, { project_id: projectId })).error?.code).toBe("42501");
    expect((await first.from("project_files").delete().eq("id", data!.id).select("id")).data).toHaveLength(1);
  });

  it("are out of reach once someone is archived", async () => {
    const email = uniqueEmail("leaver");
    const id = await addEmployeeRow(projectId, "Leaver", { email });
    const api = apiClient(await createAuthUser(email));
    const { data } = await add(api);
    await admin.from("employees").update({ status: "archived" }).eq("id", id);
    expect((await api.from("project_files").select("id")).data).toEqual([]);
    expect((await api.from("project_files").delete().eq("id", data!.id).select("id")).data).toEqual([]);
  });

  it("must be plain https links", async () => {
    const bad = ["http://a.example", "javascript:alert(1)", "https://", "https://bank.example@evil.example/", "https://a.example/x y", "https://a.example\\@b.example", `https://a.example/${"x".repeat(2000)}`];
    for (const url of bad) expect((await add(admin, { url })).error?.code, url).toBe("23514");
    for (const url of ["https://a.example", "https://drive.example/file/d/1/view?x=a@b#y"]) expect((await add(admin, { url })).error, url).toBeNull();
  });

  it("are logged with their address when added, edited and deleted", async () => {
    const { data } = await add(first);
    await first.from("project_files").update({ url: "https://docs.example.com/d/2" }).eq("id", data!.id);
    await first.from("project_files").update({ title: "Spec" }).eq("id", data!.id); // Nothing changes.
    await admin.from("project_files").delete().eq("id", data!.id);
    const log = await sql("select action, before->>'url' as before, after->>'url' as after from public.audit_log where entity_id = $1 order by id", [data!.id]);
    expect(log).toEqual([
      { action: "file.added", before: null, after: link.url },
      { action: "file.edited", before: link.url, after: "https://docs.example.com/d/2" },
      { action: "file.deleted", before: "https://docs.example.com/d/2", after: null },
    ]);
  });
});
