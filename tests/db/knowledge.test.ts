import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "../helpers/supabase";

const zone = "Asia/Kolkata";
const who: Record<string, string> = {};
const records: Record<string, string> = {};
let alpha: string;
let beta: string;
let section: string;

const join = async (key: string, project: string, name: string) => {
  const email = uniqueEmail("knowledge");
  records[key] = await addEmployeeRow(project, name, { email, start: "2026-01-01" });
  who[key] = await createAuthUser(email);
};
const rpc = async <T,>(as: string, name: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await apiClient(who[as]).rpc(name as never, args as never);
  if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code });
  return data as T;
};
const code = async (as: string, name: string, args: Record<string, unknown> = {}) =>
  (await apiClient(who[as]).rpc(name as never, args as never)).error?.code ?? null;
const sees = async (as: string, page: string) => ((await apiClient(who[as]).from("knowledge_pages").select("id").eq("id", page)).data ?? []).length === 1;
const page = (as: string, project: string | null, title = "Leave policy", body = "Ask a week ahead.") =>
  rpc<string>(as, "create_knowledge_page", { p_section_id: section, p_project_id: project, p_title: `${title} ${crypto.randomUUID().slice(0, 6)}`, p_body: body });

beforeAll(async () => {
  who.owner = await ensureSuperAdmin();
  alpha = await addProjectRow("Project Alpha");
  beta = await addProjectRow("Project Beta");
  who.manager = await createUserWithRole("admin");
  await giveAccess(who.manager, alpha);
  await join("priya", alpha, "Priya Example");
  await join("omar", beta, "Omar Example");
  await join("lead", alpha, "Lead Example");
  await giveAccess(who.lead, alpha, "manage");
  section = await rpc<string>("manager", "save_knowledge_section", { p_section_id: null, p_title: `Rules ${crypto.randomUUID().slice(0, 6)}` });
});

describe("who sees a page", () => {
  it("shows a project page to that project's people, managers and the Owner, not to other projects", async () => {
    const id = await page("lead", alpha, "Deploy checklist");
    expect(await sees("priya", id)).toBe(true);
    expect(await sees("lead", id)).toBe(true);
    expect(await sees("manager", id)).toBe(true);
    expect(await sees("owner", id)).toBe(true);
    expect(await sees("omar", id)).toBe(false);
    expect(await rpc("omar", "knowledge_page", { p_page_id: id })).toBeNull();
    expect(await rpc("omar", "knowledge_history", { p_page_id: id })).toBeNull();
    expect(await code("omar", "ask_knowledge_question", { p_page_id: id, p_body: "Why?" })).toBe("P0002");
    const home = await rpc<{ projects: { id: string; pages: { id: string }[] }[] }>("omar", "knowledge_home");
    expect(home.projects.some(({ pages }) => pages.some((one) => one.id === id))).toBe(false);
    // Only that project's tech leads publish there, not other employees.
    expect(await code("priya", "create_knowledge_page", { p_section_id: section, p_project_id: alpha, p_title: "Mine", p_body: "" })).toBe("42501");
    expect(await code("lead", "create_knowledge_page", { p_section_id: section, p_project_id: null, p_title: "Company", p_body: "" })).toBe("42501");
    expect(await code("lead", "create_knowledge_page", { p_section_id: section, p_project_id: beta, p_title: "Beta", p_body: "" })).toBe("42501");
  });

  it("stops at someone's last working day", async () => {
    await join("leaving", alpha, "Leaving Example");
    const company = await page("manager", null, "Expenses");
    const project = await page("manager", alpha, "Standups");
    expect(await sees("leaving", company)).toBe(true);
    expect(await sees("leaving", project)).toBe(true);
    await sql("update public.employees set left_on = $2 where id = $1", [records.leaving, todayIn(zone)]);
    expect(await sees("leaving", company)).toBe(true);
    await sql("update public.employees set left_on = $2 where id = $1", [records.leaving, addDays(todayIn(zone), -1)]);
    expect(await sees("leaving", company)).toBe(false);
    expect(await sees("leaving", project)).toBe(false);
    expect(await code("leaving", "knowledge_home")).toBe("42501");
    expect(await code("leaving", "save_knowledge_draft", { p_draft_id: null, p_page_id: company, p_section_id: null, p_project_id: null, p_title: "x", p_body: "x", p_note: null })).toBe("P0002");
    // Their pages stay, with their name.
    const theirs = await rpc<string>("manager", "create_knowledge_page", { p_section_id: section, p_project_id: null, p_title: `By a leaver ${crypto.randomUUID().slice(0, 6)}`, p_body: "x" });
    await sql("update public.knowledge_pages set created_by = $2 where id = $1", [theirs, who.leaving]);
    expect(await rpc("priya", "knowledge_page", { p_page_id: theirs })).toMatchObject({ author: "Leaving Example" });
  });
});

describe("suggestions", () => {
  it("aren't published until someone who publishes there approves", async () => {
    const id = await page("manager", null, "Security", "Lock your screen.");
    const draft = await rpc<string>("priya", "save_knowledge_draft", {
      p_draft_id: null, p_page_id: id, p_section_id: null, p_project_id: null, p_title: "Security", p_body: "Lock your screen. Use a password manager.", p_note: "Add passwords",
    });
    // A draft is the writer's own until sent.
    expect(await rpc("manager", "knowledge_draft", { p_draft_id: draft })).toBeNull();
    expect(await rpc("omar", "knowledge_draft", { p_draft_id: draft })).toBeNull();
    await rpc("priya", "submit_knowledge_draft", { p_draft_id: draft });
    expect((await rpc<{ body: string }>("priya", "knowledge_page", { p_page_id: id })).body).toBe("Lock your screen.");
    expect(await code("priya", "review_knowledge_draft", { p_draft_id: draft, p_decision: "publish" })).toBe("P0002");
    expect(await code("omar", "knowledge_draft", { p_draft_id: draft })).toBeNull();
    expect((await rpc<{ id: string }[]>("manager", "knowledge_to_review")).some((one) => one.id === draft)).toBe(true);
    expect((await rpc<{ current: { body: string } }>("manager", "knowledge_draft", { p_draft_id: draft })).current.body).toBe("Lock your screen.");
    // Asking for changes or declining needs a reason.
    expect(await code("manager", "review_knowledge_draft", { p_draft_id: draft, p_decision: "decline", p_note: " " })).toBe("22023");
    await rpc("manager", "review_knowledge_draft", { p_draft_id: draft, p_decision: "changes", p_note: "Name the manager we use" });
    expect((await rpc<{ id: string; status: string; review_note: string }[]>("priya", "my_knowledge_drafts")).find((one) => one.id === draft))
      .toMatchObject({ status: "changes_requested", review_note: "Name the manager we use" });
    await rpc("priya", "save_knowledge_draft", { p_draft_id: draft, p_page_id: null, p_section_id: null, p_project_id: null, p_title: "Security", p_body: "Lock your screen. Use the company password manager.", p_note: "Add passwords" });
    await rpc("priya", "submit_knowledge_draft", { p_draft_id: draft });
    await rpc("manager", "review_knowledge_draft", { p_draft_id: draft, p_decision: "publish", p_change: "small_fix" });
    expect(await rpc("priya", "knowledge_page", { p_page_id: id })).toMatchObject({ body: "Lock your screen. Use the company password manager.", version: 2, updated_by: "Priya Example" });
    const history = await rpc<{ number: number; author: string; published_by: string; from_suggestion: boolean }[]>("priya", "knowledge_history", { p_page_id: id });
    expect(history[0]).toMatchObject({ number: 2, author: "Priya Example", from_suggestion: true });
    // A new page from an employee works the same way.
    const fresh = await rpc<string>("priya", "save_knowledge_draft", { p_draft_id: null, p_page_id: null, p_section_id: section, p_project_id: alpha, p_title: "Pairing", p_body: "Pair on Fridays.", p_note: null });
    await rpc("priya", "submit_knowledge_draft", { p_draft_id: fresh });
    expect(await code("omar", "review_knowledge_draft", { p_draft_id: fresh, p_decision: "publish" })).toBe("P0002");
    const made = await rpc<string>("lead", "review_knowledge_draft", { p_draft_id: fresh, p_decision: "publish" });
    expect(await rpc("priya", "knowledge_page", { p_page_id: made })).toMatchObject({ title: "Pairing", author: "Priya Example", project: "Project Alpha" });
  });
});

describe("a suggestion written on an older version", () => {
  it("is published only when the reviewer says Publish anyway", async () => {
    const id = await page("manager", null, "Expenses", "Keep receipts.");
    const draft = await rpc<string>("priya", "save_knowledge_draft", { p_draft_id: null, p_page_id: id, p_section_id: null, p_project_id: null, p_title: "Expenses", p_body: "Keep receipts for a year.", p_note: null });
    await rpc("priya", "submit_knowledge_draft", { p_draft_id: draft });
    // Someone publishes a change after the suggestion was written.
    await rpc("manager", "edit_knowledge_page", { p_page_id: id, p_title: "Expenses", p_body: "Keep receipts. Claim within 30 days.", p_change: "small_fix", p_base: 1 });
    const shown = await rpc<{ base_version: number; current: { version: number } }>("manager", "knowledge_draft", { p_draft_id: draft });
    expect([shown.base_version, shown.current.version]).toEqual([1, 2]);

    expect(await code("manager", "review_knowledge_draft", { p_draft_id: draft, p_decision: "publish", p_change: "small_fix" })).toBe("PT409");
    expect(await sql("select version, body from public.knowledge_pages where id = $1", [id])).toEqual([{ version: 2, body: "Keep receipts. Claim within 30 days." }]);
    expect(await sql("select status from public.knowledge_drafts where id = $1", [draft])).toEqual([{ status: "submitted" }]);
    await rpc("manager", "review_knowledge_draft", { p_draft_id: draft, p_decision: "publish", p_change: "small_fix", p_anyway: true });
    expect(await sql("select version, body from public.knowledge_pages where id = $1", [id])).toEqual([{ version: 3, body: "Keep receipts for a year." }]);
  });

  it("is published as usual when the page hasn't changed", async () => {
    const id = await page("manager", null, "Parking", "Park at the back.");
    const draft = await rpc<string>("priya", "save_knowledge_draft", { p_draft_id: null, p_page_id: id, p_section_id: null, p_project_id: null, p_title: "Parking", p_body: "Park at the back or the side.", p_note: null });
    await rpc("priya", "submit_knowledge_draft", { p_draft_id: draft });
    await rpc("manager", "review_knowledge_draft", { p_draft_id: draft, p_decision: "publish", p_change: "small_fix" });
    expect(await sql("select version from public.knowledge_pages where id = $1", [id])).toEqual([{ version: 2 }]);
  });
});

describe("required reading", () => {
  afterEach(() => sql("delete from public.audit_log where action = 'knowledge.emailed'"));

  it("keeps confirmations after a small fix, and asks again when the rules change", async () => {
    const id = await page("manager", alpha, "On-call");
    const state = async (as: string) => rpc<{ must_confirm: boolean; confirmed_at: string | null }>(as, "knowledge_page", { p_page_id: id });
    expect(await state("priya")).toMatchObject({ must_confirm: false });
    await rpc("manager", "set_knowledge_required", { p_page_id: id, p_required: "project" });
    expect(await state("priya")).toMatchObject({ must_confirm: true, confirmed_at: null });
    expect(await state("omar").catch(() => null)).toBeNull();
    const unconfirmed = async () => (await rpc<{ required: { id: string }[] }>("priya", "knowledge_home")).required.some((one) => one.id === id);
    expect(await unconfirmed()).toBe(true);
    await rpc("priya", "confirm_knowledge_page", { p_page_id: id });
    expect((await state("priya")).confirmed_at).not.toBeNull();
    expect(await unconfirmed()).toBe(false);

    await rpc("manager", "edit_knowledge_page", { p_page_id: id, p_title: "On-call", p_body: "Fixed a typo.", p_change: "small_fix", p_base: 1 });
    expect((await state("priya")).confirmed_at).not.toBeNull();
    // Someone else's edit since you opened it is never overwritten.
    expect(await code("manager", "edit_knowledge_page", { p_page_id: id, p_title: "On-call", p_body: "Old copy", p_change: "small_fix", p_base: 1 })).toBe("PT409");

    const readers = async () => rpc<{ id: string; confirmed_at: string | null }[]>("manager", "knowledge_readers", { p_page_id: id });
    expect((await readers()).find((one) => one.id === who.priya)?.confirmed_at).not.toBeNull();
    expect(await code("priya", "knowledge_readers", { p_page_id: id })).toBe("42501");

    await rpc("manager", "edit_knowledge_page", { p_page_id: id, p_title: "On-call", p_body: "Now two people are on call.", p_change: "rules_changed", p_base: 2 });
    expect((await state("priya")).confirmed_at).toBeNull();
    expect(await unconfirmed()).toBe(true);
    expect((await readers()).find((one) => one.id === who.priya)?.confirmed_at).toBeNull();
    // Everyone in the audience is emailed once per rules change, within the limit, not the editor.
    const emailed = await rpc<{ id: string }[]>("manager", "claim_knowledge_emails", { p_page_id: id });
    expect(emailed.map(({ id: person }) => person)).toContain(who.priya);
    expect(emailed.map(({ id: person }) => person)).not.toContain(who.omar);
    expect(await rpc("manager", "claim_knowledge_emails", { p_page_id: id })).toEqual([]);
    expect(await sql("select count(*)::int as n from public.audit_log where action = 'knowledge.emailed' and entity_id = $1", [id])).toEqual([{ n: emailed.length }]);
  });

  it("restores an old version as a new one", async () => {
    const id = await page("manager", null, "Holidays", "Version one");
    await rpc("manager", "edit_knowledge_page", { p_page_id: id, p_title: "Holidays", p_body: "Version two", p_change: "small_fix" });
    expect(await code("priya", "restore_knowledge_version", { p_page_id: id, p_number: 1, p_change: "small_fix" })).toBe("42501");
    expect(await rpc("manager", "restore_knowledge_version", { p_page_id: id, p_number: 1, p_change: "small_fix" })).toBe(3);
    expect(await rpc("priya", "knowledge_page", { p_page_id: id })).toMatchObject({ body: "Version one", version: 3 });
    const history = await rpc<{ number: number; restored_from: number | null }[]>("priya", "knowledge_history", { p_page_id: id });
    expect(history.map(({ number, restored_from }) => [number, restored_from])).toEqual([[3, 1], [2, null], [1, null]]);
    expect(await rpc("priya", "knowledge_version", { p_page_id: id, p_number: 2 })).toMatchObject({ body: "Version two" });
  });
});

describe("questions", () => {
  it("are asked and answered by readers; publishers accept and fold an answer in; nothing is deleted", async () => {
    const id = await page("manager", alpha, "Code review");
    const question = await rpc<string>("priya", "ask_knowledge_question", { p_page_id: id, p_body: "Who reviews on Fridays?" });
    const answer = await rpc<string>("lead", "answer_knowledge_question", { p_question_id: question, p_body: "The tech lead." });
    expect(await code("priya", "accept_knowledge_answer", { p_answer_id: answer })).toBe("42501");
    await rpc("manager", "accept_knowledge_answer", { p_answer_id: answer });
    await rpc("manager", "edit_knowledge_page", { p_page_id: id, p_title: "Code review", p_body: "On Fridays the tech lead reviews.", p_change: "small_fix", p_answer: answer });
    const read = await rpc<{ questions: { answers: { accepted: boolean; folded_version: number }[] }[] }>("priya", "knowledge_page", { p_page_id: id });
    expect(read.questions[0].answers[0]).toMatchObject({ accepted: true, folded_version: 2 });
    await apiClient(who.manager).from("knowledge_questions").delete().eq("id", question);
    expect(await sql("select count(*)::int as n from public.knowledge_questions where id = $1", [question])).toEqual([{ n: 1 }]);
  });
});

describe("images", () => {
  it("go in the writer's own folder under a scope they read, and are read only by that scope", async () => {
    const bucket = (as: string) => apiClient(who[as]).storage.from("knowledge");
    const image = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: "image/png" });
    const name = `${alpha}/${who.priya}/${crypto.randomUUID()}.png`;
    expect((await bucket("priya").upload(name, image)).error).toBeNull();
    expect((await bucket("priya").upload(`${beta}/${who.priya}/${crypto.randomUUID()}.png`, image)).error).not.toBeNull();
    expect((await bucket("priya").upload(`${alpha}/${who.lead}/${crypto.randomUUID()}.png`, image)).error).not.toBeNull();
    expect((await bucket("priya").upload(`company/${who.priya}/${crypto.randomUUID()}.gif`, new Blob(["GIF89a"], { type: "image/gif" }))).error).not.toBeNull();
    expect((await bucket("lead").createSignedUrl(name, 60)).data?.signedUrl).toContain("token=");
    expect((await bucket("omar").createSignedUrl(name, 60)).error).not.toBeNull();
    const company = `company/${who.omar}/${crypto.randomUUID()}.png`;
    expect((await bucket("omar").upload(company, image)).error).toBeNull();
    expect((await bucket("priya").createSignedUrl(company, 60)).data?.signedUrl).toContain("token=");
  });
});
