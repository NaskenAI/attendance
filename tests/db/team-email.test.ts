import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/resend/route";
import type { Conversation, RecordedEmail } from "@/lib/email-record";
import { sendTeamEmail } from "@/lib/team-email";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, stack, SUPER_ADMIN_EMAIL, uniqueEmail } from "../helpers/supabase";
import { signed, WEBHOOK_SECRET } from "../helpers/webhooks";

type Sent = {
  from: string; to: string; reply_to: string; subject: string; text: string; html?: string; key: string;
  attachments?: { filename: string; content: string; content_id?: string }[]; tags: { name: string; value: string }[];
};
const SECRET_TEXT = "Only Gmail may keep this sentence";
const realFetch = globalThis.fetch;
let sent: Sent[];
let answer: () => Response | undefined;
/** What Resend holds about a received email. */
let stored: Record<string, unknown>;
let asked: string[];

let projectId: string;
let admin: string;
let adminEmail: string;
let asha: { id: string; email: string };
let ben: { id: string; email: string };

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", stack.API_URL);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.PUBLISHABLE_KEY);
  vi.stubEnv("SUPABASE_SECRET_KEY", stack.SECRET_KEY);
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("RESEND_WEBHOOK_SECRET", WEBHOOK_SECRET);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Nothing leaves this machine: calls to the email service are caught here.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://files.example.com/plan.pdf") return new Response("a file");
    if (!url.startsWith("https://api.resend.com")) return realFetch(input, init);
    const path = url.slice("https://api.resend.com".length);
    asked.push(path);
    if (path.startsWith("/emails/receiving/")) {
      return Response.json(
        path.includes("/attachments")
          ? { data: [{ filename: "plan.pdf", size: 6, content_type: "application/pdf", content_id: "<plan>", download_url: "https://files.example.com/plan.pdf" }] }
          : stored,
      );
    }
    const refused = answer();
    if (refused) return refused;
    const key = new Headers(init?.headers).get("Idempotency-Key");
    const emails = [JSON.parse(String(init?.body))].flat();
    sent.push(...emails.map((email) => ({ ...email, key })));
    const ids = emails.map((_, index) => ({ id: `resend-${key}-${index}` }));
    return Response.json(path === "/emails/batch" ? { data: ids } : ids[0]);
  });
});
afterAll(() => db.end());

const addPerson = async (project: string, name: string) => {
  const email = uniqueEmail(name.toLowerCase());
  return { id: await addEmployeeRow(project, name, { email }), email };
};
const emailOf = async (id: string) => (await sql<{ email: string }>("select email from public.profiles where id = $1", [id]))[0].email;
/** An admin with an address at the company's own domain. */
const companyAdmin = async () => {
  const id = await createAuthUser(`test-${Date.now()}-${Math.random().toString(36).slice(2)}@nasken.ai`);
  await sql("update public.profiles set role = 'admin', full_name = 'Meera Example' where id = $1", [id]);
  return id;
};

beforeEach(async () => {
  sent = [];
  asked = [];
  answer = () => undefined;
  stored = {};
  // Today's count starts again for each test.
  await sql("delete from public.email_conversations");
  await sql("delete from public.review_requests");
  await sql("delete from public.email_log");
  await sql("update public.profiles set request_notified_at = null where request_notified_at is not null");
  projectId = await addProjectRow("Team project");
  admin = await companyAdmin();
  adminEmail = await emailOf(admin);
  await giveAccess(admin, projectId);
  asha = await addPerson(projectId, "Asha");
  ben = await addPerson(projectId, "Ben");
});

const send = (employeeIds: string[], more: Partial<Parameters<typeof sendTeamEmail>[0]> = {}) =>
  sendTeamEmail({ senderId: admin, projectId, subject: "Plan for Friday", text: SECRET_TEXT, employeeIds, ...more });

const post = (event: unknown, headers?: Record<string, string>) => {
  const body = JSON.stringify(event);
  return POST(new Request("https://attendance.example.com/api/webhooks/resend", { method: "POST", body, headers: headers ?? signed(body) }));
};
let emails = 0;
const received = (data: Record<string, unknown>) => ({
  type: "email.received",
  created_at: new Date().toISOString(),
  data: { email_id: `in-${Date.now()}-${++emails}`, from: asha.email, to: [], cc: [], bcc: [], received_for: [], message_id: `<reply-${emails}@mail.example.com>`, subject: "Re: Plan for Friday", attachments: [], ...data },
});
const conversations = async (who = admin) =>
  (await apiClient(who).rpc("project_conversations", { p_project_id: projectId })).data as unknown as Conversation[];
const recorded = async (id: string) =>
  (await apiClient(admin).rpc("email_list", { p_conversation_id: id })).data as unknown as RecordedEmail[];
const left = async () => (await apiClient(admin).rpc("emails_left_today")).data;

describe("sending", () => {
  it("gives each person their own email and reply address", async () => {
    const outcome = await send([asha.id, ben.id]);
    expect(outcome).toMatchObject({ people: 2, result: { sent: true } });
    expect(sent.map(({ to }) => to).sort()).toEqual([asha.email, ben.email].sort());
    for (const email of sent) {
      expect(email.from).toBe('"Meera Example via Attendance" <team@updates.nasken.ai>');
      expect(email.reply_to).toMatch(/^reply\+[0-9a-f]{32}@team\.nasken\.ai$/);
      expect(email.text).toContain(SECRET_TEXT);
    }
    expect(new Set(sent.map(({ reply_to }) => reply_to)).size).toBe(2);
    const [conversation] = await conversations();
    expect(conversation).toMatchObject({ subject: "Plan for Friday", sent: 1, received: 0, problems: 0, people: ["Asha", "Ben"] });
    expect(await recorded(conversation.id)).toMatchObject([
      { direction: "sent", from_address: adminEmail, recipients: [{ name: "Asha", status: "sent" }, { name: "Ben", status: "sent" }] },
    ]);
  });

  it("is only for managers, and only to the project's active people with an address", async () => {
    const viewer = await createUserWithRole("admin");
    await giveAccess(viewer, projectId, "view");
    const elsewhere = await addPerson(await addProjectRow("Elsewhere"), "Elsewhere");
    const silent = await addEmployeeRow(projectId, "No Address");
    const gone = await addPerson(projectId, "Gone");
    await sql("update public.employees set status = 'archived' where id = $1", [gone.id]);
    expect(await send([asha.id], { senderId: viewer })).toBe("refused");
    for (const id of [elsewhere.id, silent, gone.id]) expect(await send([asha.id, id])).toBe("refused");
    expect(await send([])).toBe("refused");
    expect(sent).toEqual([]);
    expect(await conversations()).toEqual([]);
  });

  it("shares one daily limit with every other email, and sends nothing when it would go over", async () => {
    expect(await left()).toBe(90);
    await send([asha.id, ben.id]);
    expect(await left()).toBe(88);
    await sql(
      `insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, status, started_at)
       select 'limit ' || n || $1, 'digest', $1::uuid, '2026-11-30', 'x@example.com', $2, 'sent', now() from generate_series(1, 87) n`,
      [projectId, admin],
    );
    sent = [];
    expect(await send([asha.id, ben.id])).toEqual({ left: 1 });
    expect(sent).toEqual([]);
    expect(await send([asha.id])).toMatchObject({ people: 1 });
    expect(await left()).toBe(0);
    // The weekly emails stop as well.
    expect((await sql("select public.claim_email() as email"))[0].email).toBeNull();
  });

  it("says so when the service refuses, or does not answer", async () => {
    answer = () => new Response("{}", { status: 422 });
    expect(await send([asha.id])).toMatchObject({ result: { sent: false, certain: true } });
    expect((await conversations())[0]).toMatchObject({ problems: 1 });
    expect(await left()).toBe(90);
    answer = () => { throw new Error("offline"); };
    const lost = await send([ben.id]);
    expect(lost).toMatchObject({ result: { sent: false, certain: false } });
    expect((await recorded((lost as { conversationId: string }).conversationId))[0].recipients[0].status).toBe("sending");
  });
});

describe("delivery events", () => {
  it("update the person they are about, whatever order they come in", async () => {
    const { conversationId } = (await send([asha.id, ben.id])) as { conversationId: string };
    const tagOf = (email: string) => sent.find(({ to }) => to === email)!.tags[0].value;
    const event = (type: string, email: string) => ({ type, data: { email_id: "resend-x", message_id: "<sent-1@example.com>", tags: { recipient: tagOf(email) } } });
    for (const [type, email] of [["email.delivered", asha.email], ["email.sent", asha.email], ["email.bounced", ben.email]]) {
      expect((await post(event(type, email))).status).toBe(200);
    }
    expect((await recorded(conversationId))[0].recipients.map(({ status }) => status)).toEqual(["delivered", "bounced"]);
    await post(event("email.complained", asha.email));
    expect((await conversations())[0].problems).toBe(2);
    // Events this app does not follow, and those of other emails.
    expect((await post({ type: "email.opened", data: { email_id: "x", tags: {} } })).status).toBe(200);
    expect((await post({ type: "email.delivered", data: { email_id: "x" } })).status).toBe(200);
  });
});

describe("a reply", () => {
  it("is forwarded whole to the admin who started it, and answering goes to the person who replied", async () => {
    await send([asha.id, ben.id]);
    const replyTo = sent.find(({ to }) => to === asha.email)!.reply_to;
    sent = [];
    stored = { from: `Asha <${asha.email}>`, to: [replyTo], text: SECRET_TEXT, html: `<p>${SECRET_TEXT}</p>`, headers: {} };
    const event = received({ to: [replyTo], attachments: [{ id: "a", filename: "plan.pdf" }] });
    expect((await post(event)).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: adminEmail, reply_to: asha.email, subject: "Re: Plan for Friday", from: '"Asha via Attendance" <team@updates.nasken.ai>' });
    expect(sent[0].text).toContain(SECRET_TEXT);
    expect(sent[0].html).toContain(`<p>${SECRET_TEXT}</p>`);
    expect(sent[0].attachments).toEqual([{ filename: "plan.pdf", content: Buffer.from("a file").toString("base64"), content_type: "application/pdf", content_id: "plan" }]);

    // The same event again changes nothing.
    expect((await post(event)).status).toBe(200);
    expect(sent).toHaveLength(1);
    const [conversation] = await conversations();
    expect(conversation).toMatchObject({ sent: 1, received: 1 });
    expect((await recorded(conversation.id))[1]).toMatchObject({ direction: "received", from: "Asha", attachment_names: ["plan.pdf"] });
    // Two sent, one received, one forwarded.
    expect(await left()).toBe(86);
  });

  it("goes to the super admin when the one who started it lost the project", async () => {
    await ensureSuperAdmin();
    await send([asha.id]);
    const replyTo = sent[0].reply_to;
    await sql("delete from public.project_access where profile_id = $1", [admin]);
    stored = { from: asha.email, text: "Hello" };
    await post(received({ to: [replyTo.toUpperCase()] }));
    expect(sent.at(-1)!.to).toBe(SUPER_ADMIN_EMAIL);
  });

  it("is tried again when the service is busy, without being recorded twice", async () => {
    await send([asha.id]);
    const event = received({ to: [sent[0].reply_to] });
    stored = { from: asha.email, text: "Hello" };
    answer = () => new Response("{}", { status: 429 });
    expect((await post(event)).status).toBe(500);
    answer = () => undefined;
    expect((await post(event)).status).toBe(200);
    expect(sent.at(-1)!.to).toBe(adminEmail);
    expect((await conversations())[0].received).toBe(1);
  });

  it("is dropped without a valid token, before anything is read", async () => {
    await send([asha.id]);
    asked = [];
    sent = [];
    for (const to of [`reply+${"0".repeat(32)}@team.nasken.ai`, "reply@team.nasken.ai", "someone@team.nasken.ai", `reply+${"0".repeat(32)}@example.com`]) {
      expect((await post(received({ to: [to] }))).status).toBe(200);
    }
    expect(asked).toEqual([]);
    expect(sent).toEqual([]);
    expect((await conversations())[0].received).toBe(0);
    // The log says that it happened, and nothing about the email.
    expect(vi.mocked(console.warn).mock.calls.flat().join()).not.toMatch(/@|Plan/);
  });
});

it("rejects an event with a bad signature", async () => {
  await send([asha.id]);
  const event = received({ to: [sent[0].reply_to] });
  asked = [];
  const headers = signed("something else");
  expect((await post(event, headers)).status).toBe(401);
  expect((await post(event, {})).status).toBe(401);
  vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
  expect((await post(event)).status).toBe(401);
  vi.stubEnv("RESEND_WEBHOOK_SECRET", WEBHOOK_SECRET);
  expect(asked).toEqual([]);
  expect((await conversations())[0].received).toBe(0);
});

describe("a copy of an email written in Gmail", () => {
  const copy = (data: Record<string, unknown> = {}) => received({ from: adminEmail, to: [asha.email], received_for: ["log@team.nasken.ai"], subject: "Room change", ...data });
  const genuine = (more: Record<string, unknown> = {}) => ({
    from: `Meera <${adminEmail}>`, to: [asha.email, "guest@example.com"], cc: [], text: SECRET_TEXT, headers: {},
    authentication: { spf: "pass", dkim: "pass", dmarc: "pass" }, ...more,
  });

  it("is recorded under the project of the person it went to", async () => {
    stored = genuine();
    const event = copy();
    await post(event);
    await post(event);
    const list = await conversations();
    expect(list).toMatchObject([{ subject: "Room change", sent: 1, people: ["Asha"] }]);
    expect((await recorded(list[0].id))[0]).toMatchObject({ direction: "sent", from_address: adminEmail, recipients: [{ name: "Asha", status: "sent" }] });
    expect(sent).toEqual([]);
    // Only the copy itself counts: Gmail sent the email.
    expect(await left()).toBe(89);

    // An answer in the same thread joins it.
    const { data } = event;
    stored = genuine({ headers: { "in-reply-to": data.message_id, references: `<other@example.com> ${data.message_id}` } });
    await post(copy({ subject: "Re: Room change" }));
    expect(await conversations()).toMatchObject([{ subject: "Room change", sent: 2 }]);
  });

  it("is dropped when it is forged, not from the company, or not from an admin", async () => {
    // SPF and DKIM can pass for the forger's own domain. Only DMARC ties them to the From address.
    stored = genuine({ authentication: { spf: "pass", dkim: "pass", dmarc: "fail" } });
    expect((await post(copy())).status).toBe(200);
    stored = genuine({ authentication: null });
    expect((await post(copy())).status).toBe(200);
    stored = genuine({ from: "Meera <someone-else@nasken.ai>" });
    expect((await post(copy())).status).toBe(200);
    stored = genuine({ from: `<${adminEmail}>, <x@example.com>` });
    expect((await post(copy())).status).toBe(200);
    const outside = await createUserWithRole("admin");
    await giveAccess(outside, projectId);
    stored = genuine({ from: await emailOf(outside) });
    expect((await post(copy({ from: await emailOf(outside) }))).status).toBe(200);
    const formerAddress = await emailOf(admin);
    await sql("update public.profiles set role = 'revoked' where id = $1", [admin]);
    stored = genuine({ from: formerAddress });
    expect((await post(copy())).status).toBe(200);
    expect(await sql("select 1 from public.emails")).toEqual([]);
  });

  it("is dropped when nobody it went to is in a project the admin manages", async () => {
    await sql("update public.project_access set level = 'view' where profile_id = $1", [admin]);
    stored = genuine();
    expect((await post(copy())).status).toBe(200);
    expect(await sql("select 1 from public.emails")).toEqual([]);
  });
});

it("stores details only: no text, and nowhere to put it", async () => {
  await send([asha.id]);
  stored = { from: asha.email, text: SECRET_TEXT, html: SECRET_TEXT };
  await post(received({ to: [sent[0].reply_to], attachments: [{ filename: "plan.pdf" }] }));
  for (const table of ["email_conversations", "emails", "email_recipients", "audit_log"]) {
    const rows = await sql(`select to_jsonb(t)::text as row from public.${table} t`);
    expect(rows.filter(({ row }) => row.includes(SECRET_TEXT) || row.includes(Buffer.from("a file").toString("base64"))), table).toEqual([]);
  }
  const columns = await sql("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'emails' order by 1");
  expect(columns.map(({ column_name }) => column_name)).toEqual([
    "attachment_names", "conversation_id", "direction", "employee_id", "from_address", "happened_at", "id", "message_ids", "received_id", "subject",
  ]);
});

it("keeps reply tokens from everyone, and the record from employees and viewers", async () => {
  await send([asha.id]);
  const viewer = await createUserWithRole("admin");
  await giveAccess(viewer, projectId, "view");
  for (const id of [await createAuthUser(asha.email), viewer]) {
    const api = apiClient(id);
    for (const table of ["email_conversations", "emails", "email_recipients"] as const) expect((await api.from(table).select("id")).data).toEqual([]);
    expect(await conversations(id)).toEqual([]);
    expect((await api.rpc("email_list", { p_employee_id: asha.id })).data).toEqual([]);
  }
  expect((await apiClient(admin).from("email_recipients").select("token")).error?.code).toBe("42501");
  expect((await apiClient(admin).rpc("begin_team_email", { p_sender_id: admin, p_project_id: projectId, p_subject: "x", p_employee_ids: [asha.id] })).error?.code).toBe("42501");
});
