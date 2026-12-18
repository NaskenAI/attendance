import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

let owner: string;
let manager: string;
let asha: string;
let ben: string;
let project: string;

const join = async (name: string) => {
  const email = uniqueEmail("feedback");
  const record = await addEmployeeRow(project, name, { email, start: "2026-01-01" });
  return { id: await createAuthUser(email), record };
};
const fields = (overrides: Record<string, unknown> = {}) => ({
  p_kind: "bug",
  p_title: "The save button does nothing",
  p_details: "I pressed Save; I expected a toast; nothing happened.",
  p_impact: "slows",
  p_page: "/my/attendance",
  p_app_version: "abc1234",
  p_time_zone: "Asia/Kolkata",
  p_browser: "Chrome 142 on macOS",
  ...overrides,
});
const send = (who: string, overrides: Record<string, unknown> = {}) => apiClient(who).rpc("send_feedback", fields(overrides));
const sent = async (who: string, overrides: Record<string, unknown> = {}) => {
  const { data, error } = await send(who, overrides);
  if (error) throw new Error(error.message);
  return data as string;
};
// The smallest PNG and JPEG headers are enough: the bucket checks the declared type and the size.
const png = (bytes = 64) => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), new Uint8Array(bytes)], { type: "image/png" });

beforeAll(async () => {
  owner = await ensureSuperAdmin();
  manager = await createUserWithRole("admin");
  project = await addProjectRow("Feedback project");
  await giveAccess(manager, project);
  asha = (await join("Asha Example")).id;
  ben = (await join("Ben Example")).id;
});

describe("who reads a request", () => {
  it("is its sender and the owner; a manager sees only their own", async () => {
    const ashas = await sent(asha);
    const managers = await sent(manager, { p_kind: "idea", p_impact: "nice", p_details: null });
    const ids = async (who: string) => ((await apiClient(who).from("feedback").select("id").in("id", [ashas, managers])).data ?? []).map(({ id }) => id).sort();
    expect(await ids(asha)).toEqual([ashas]);
    expect(await ids(ben)).toEqual([]);
    expect(await ids(manager)).toEqual([managers]);
    expect(await ids(owner)).toEqual([ashas, managers].sort());
    // Not through the functions either.
    expect((await apiClient(ben).rpc("open_feedback", { p_feedback_id: ashas })).data).toBeNull();
    expect((await apiClient(ben).rpc("reply_feedback", { p_feedback_id: ashas, p_note: "Me too" })).error?.code).toBe("P0002");
    expect((await apiClient(manager).rpc("feedback_inbox", {})).error?.code).toBe("42501");
    const inbox = (await apiClient(owner).rpc("feedback_inbox", {})).data as { id: string; sender: string; sender_role: string }[];
    expect(inbox.find(({ id }) => id === ashas)).toMatchObject({ sender: "Asha Example", sender_role: "employee" });
    expect(inbox.find(({ id }) => id === managers)).toMatchObject({ sender_role: "manager" });
    // Senders don't get anyone's name back, not even their own.
    expect(((await apiClient(asha).rpc("my_feedback")).data as { sender: string | null }[])[0].sender).toBeNull();
    // Nobody can change or delete a request directly.
    await apiClient(owner).from("feedback").delete().eq("id", ashas);
    await apiClient(asha).from("feedback").update({ title: "Changed" }).eq("id", ashas);
    expect(await sql("select title from public.feedback where id = $1", [ashas])).toEqual([{ title: "The save button does nothing" }]);
  });

  it("filters and searches the inbox, treating % and _ as plain text", async () => {
    const run = crypto.randomUUID().slice(0, 8);
    const odd = await sent(ben, { p_title: `Export ${run} 100%_done label`, p_kind: "idea", p_impact: "blocks" });
    const found = async (args: Record<string, unknown>) =>
      ((await apiClient(owner).rpc("feedback_inbox", args)).data as { id: string }[]).map(({ id }) => id);
    expect(await found({ p_search: `${run} 100%_done` })).toEqual([odd]);
    expect(await found({ p_search: `${run} 100%_x` })).toEqual([]);
    expect(await found({ p_kind: "idea", p_impact: "blocks", p_sender: ben })).toEqual([odd]);
    expect(await found({ p_from: addDays(todayIn("Asia/Kolkata"), 1) })).not.toContain(odd);
  });
});

describe("what a request can say", () => {
  it("takes only a path on this site as the page", async () => {
    for (const page of ["https://evil.example/my", "//evil.example/my", "/\\evil.example", "javascript:alert(1)", "my/attendance", "/my attendance"]) {
      expect((await send(asha, { p_page: page })).error?.code, page).toBe("22023");
    }
    expect((await send(asha, { p_page: "/projects/1b2c/reviews" })).error).toBeNull();
    expect((await send(asha, { p_page: null })).error).toBeNull();
  });

  it("needs a reason for won't do, and only the owner sets a status", async () => {
    const id = await sent(asha);
    expect((await apiClient(owner).rpc("set_feedback_status", { p_feedback_id: id, p_status: "wont_do" })).error?.code).toBe("22023");
    expect((await apiClient(owner).rpc("set_feedback_status", { p_feedback_id: id, p_status: "wont_do", p_reason: "  " })).error?.code).toBe("22023");
    expect((await apiClient(asha).rpc("set_feedback_status", { p_feedback_id: id, p_status: "done" })).error?.code).toBe("42501");
    expect((await apiClient(manager).rpc("set_feedback_status", { p_feedback_id: id, p_status: "planned" })).error?.code).toBe("P0002");
    expect((await apiClient(owner).rpc("set_feedback_status", { p_feedback_id: id, p_status: "wont_do", p_reason: "Out of scope for now" })).error).toBeNull();
    // A pull request link only with done, and then the day is kept.
    expect((await apiClient(owner).rpc("set_feedback_status", { p_feedback_id: id, p_status: "planned", p_fixed_in: "https://github.com/example/app/pull/7" })).error?.code).toBe("22023");
    expect((await apiClient(owner).rpc("set_feedback_status", { p_feedback_id: id, p_status: "done", p_fixed_in: "javascript:alert(1)" })).error?.code).toBe("22023");
    expect((await apiClient(owner).rpc("set_feedback_status", { p_feedback_id: id, p_status: "done", p_fixed_in: "https://github.com/example/app/pull/7" })).error).toBeNull();
    const request = (await apiClient(asha).rpc("open_feedback", { p_feedback_id: id })).data as { status: string; fixed_in: string; fixed_on: string; events: { kind: string; status: string; note: string | null }[] };
    expect(request).toMatchObject({ status: "done", fixed_in: "https://github.com/example/app/pull/7", fixed_on: todayIn("Asia/Kolkata") });
    // The full history stays.
    expect(request.events.map(({ status, note }) => [status, note])).toEqual([["wont_do", "Out of scope for now"], ["done", null]]);
  });
});

describe("screenshots", () => {
  it("go only in the sender's own folder, as PNG or JPEG up to 5 MB, and are read only by the sender and the owner", async () => {
    const bucket = (who: string) => apiClient(who).storage.from("feedback");
    const name = `${asha}/${crypto.randomUUID()}.png`;
    expect((await bucket(asha).upload(name, png())).error).toBeNull();
    expect((await bucket(asha).upload(`${ben}/${crypto.randomUUID()}.png`, png())).error).not.toBeNull();
    expect((await bucket(asha).upload(`${asha}/${crypto.randomUUID()}.png`, png(5 * 1024 * 1024))).error).not.toBeNull();
    expect((await bucket(asha).upload(`${asha}/${crypto.randomUUID()}.txt`, new Blob(["hello"], { type: "text/plain" }))).error).not.toBeNull();
    expect((await bucket(asha).upload(`${asha}/${crypto.randomUUID()}.gif`, new Blob(["GIF89a"], { type: "image/gif" }))).error).not.toBeNull();
    // Nobody else can use it, or read it.
    expect((await send(ben, { p_screenshot: name })).error?.code).toBe("22023");
    const id = await sent(asha, { p_screenshot: name });
    expect((await send(asha, { p_screenshot: name })).error?.code).toBe("22023");
    expect((await bucket(ben).createSignedUrl(name, 60)).error).not.toBeNull();
    expect((await bucket(manager).createSignedUrl(name, 60)).error).not.toBeNull();
    expect((await bucket(asha).createSignedUrl(name, 60)).data?.signedUrl).toContain("token=");
    expect((await bucket(owner).createSignedUrl(name, 60)).data?.signedUrl).toContain("token=");
    // It can't be swapped or removed afterwards.
    await bucket(asha).remove([name]);
    expect(await sql("select count(*)::int as n from storage.objects where bucket_id = 'feedback' and name = $1", [name])).toEqual([{ n: 1 }]);
    expect((await bucket(asha).update(name, png(10))).error).not.toBeNull();
    expect((await apiClient(owner).rpc("open_feedback", { p_feedback_id: id })).data).toMatchObject({ has_screenshot: true, screenshot: name });
  });

  it("are refused by the database when the stored file is too big or not an image", async () => {
    for (const [size, type] of [[5 * 1024 * 1024 + 1, "image/png"], [100, "image/gif"]] as const) {
      const name = `${asha}/${crypto.randomUUID()}.png`;
      await sql(
        "insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values ('feedback', $1, $2::uuid, $2::text, jsonb_build_object('size', $3::bigint, 'mimetype', $4::text))",
        [name, asha, size, type],
      );
      expect((await send(asha, { p_screenshot: name })).error?.code).toBe("22023");
    }
  });
});

describe("following up", () => {
  afterEach(() => sql("delete from public.audit_log where action in ('feedback.emailed', 'filler.emailed')"));

  it("shows the sender a dot after the owner writes, until they open it", async () => {
    const id = await sent(ben);
    const unseen = async () => ((await apiClient(ben).rpc("feedback_badges")).data as { unseen: number }).unseen;
    const before = await unseen();
    await apiClient(ben).rpc("reply_feedback", { p_feedback_id: id, p_note: "It happens on Fridays too." });
    expect(await unseen()).toBe(before);
    await apiClient(owner).rpc("reply_feedback", { p_feedback_id: id, p_note: "Thanks, I can see it." });
    expect(await unseen()).toBe(before + 1);
    const mine = ((await apiClient(ben).rpc("my_feedback")).data as { id: string; unseen: boolean; last_reply: { note: string } }[]).find((one) => one.id === id);
    expect(mine).toMatchObject({ unseen: true, last_reply: { note: "Thanks, I can see it." } });
    await apiClient(ben).rpc("open_feedback", { p_feedback_id: id });
    expect(await unseen()).toBe(before);
    expect(((await apiClient(owner).rpc("feedback_badges")).data as { new: number }).new).toBeGreaterThan(0);
    expect(((await apiClient(manager).rpc("feedback_badges")).data as { new: number }).new).toBe(0);
  });

  it("claims an email for the sender within the daily limit, and counts it", async () => {
    const id = await sent(asha);
    const used = async () => (await sql<{ n: number }>("select private.emails_used_today() as n"))[0].n;
    const before = await used();
    expect((await apiClient(owner).rpc("claim_feedback_email", { p_feedback_id: id })).data).toMatch(/@/);
    expect(await used()).toBe(before + 1);
    expect((await apiClient(asha).rpc("claim_feedback_email", { p_feedback_id: id })).error?.code).toBe("42501");
    await sql("insert into public.audit_log (action, entity, entity_id) select 'filler.emailed', 'test', gen_random_uuid() from generate_series(1, $1::int)", [90 - (await used())]);
    expect((await apiClient(owner).rpc("claim_feedback_email", { p_feedback_id: id })).data).toBeNull();
  });
});

describe("people who left", () => {
  it("can't send or read their requests, which stay in the owner's inbox", async () => {
    const gone = await join("Gone Example");
    const id = await sent(gone.id);
    await sql("update public.employees set left_on = $2 where id = $1", [gone.record, addDays(todayIn("Asia/Kolkata"), -1)]);
    expect((await send(gone.id)).error?.code).toBe("42501");
    expect((await apiClient(gone.id).from("feedback").select("id").eq("id", id)).data).toEqual([]);
    expect((await apiClient(gone.id).storage.from("feedback").upload(`${gone.id}/${crypto.randomUUID()}.png`, png())).error).not.toBeNull();
    expect(((await apiClient(owner).rpc("feedback_inbox", {})).data as { id: string }[]).some((one) => one.id === id)).toBe(true);
    expect((await apiClient(owner).rpc("claim_feedback_email", { p_feedback_id: id })).data).toBeNull();
  });
});
