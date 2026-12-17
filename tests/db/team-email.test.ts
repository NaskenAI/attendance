import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/resend/route";
import { sendHeldEmails } from "@/lib/inbound-email";
import type { AppEmail, Conversation, RecordedEmail } from "@/lib/email-record";
import { sendTeamEmail } from "@/lib/team-email";
import { addEmployeeRow, addProjectRow, giveAccess } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, sql, stack, SUPER_ADMIN_EMAIL, uniqueEmail } from "../helpers/supabase";
import { deliveredEvent, gmailAnswer, outOfOffice, receivedEvent } from "../fixtures/resend";
import { signed, WEBHOOK_SECRET } from "../helpers/webhooks";

type Sent = {
  from: string; to: string; reply_to: string; subject: string; text: string; html?: string; key: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: string; content_id?: string }[]; tags: { name: string; value: string }[];
};
const SECRET_TEXT = "Only Gmail may keep this sentence";
const realFetch = globalThis.fetch;
let sent: Sent[];
let answer: () => Response | undefined;
/** What Resend holds about a received email. */
let stored: Record<string, unknown>;
let asked: string[];
/** How Resend answers when a received email is read. */
let readStatus: number;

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
      if (readStatus !== 200) return new Response("{}", { status: readStatus });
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
  readStatus = 200;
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
  it("is forwarded whole to the admin who started it, with an address to answer to", async () => {
    await send([asha.id, ben.id]);
    const replyTo = sent.find(({ to }) => to === asha.email)!.reply_to;
    sent = [];
    stored = { from: `Asha <${asha.email}>`, to: [replyTo], text: SECRET_TEXT, html: `<p>${SECRET_TEXT}</p>`, headers: {} };
    const event = received({ to: [replyTo], attachments: [{ id: "a", filename: "plan.pdf" }] });
    expect((await post(event)).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: adminEmail, reply_to: expect.stringMatching(/^reply\+[0-9a-f]{32}@team\.nasken\.ai$/), subject: "Re: Plan for Friday", from: '"Asha via Attendance" <team@updates.nasken.ai>' });
    expect(sent[0].reply_to).not.toBe(replyTo);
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

describe("a whole conversation", () => {
  const tokenOf = (email: Sent) => email.reply_to;
  const last = () => sent.at(-1)!;
  /** The service reports the id the email had when it left, which is the one in that person's mailbox. */
  const delivered = (email: Sent, messageId: string) => post(deliveredEvent({ recipient: email.tags[0].value, to: email.to, messageId }));
  const replyFromAsha = async (to: string, messageId: string, more: Record<string, unknown> = {}) => {
    stored = { from: `Asha <${asha.email}>`, to: [to], text: SECRET_TEXT, headers: {} };
    return post(receivedEvent({ from: asha.email, to, messageId, subject: "Re: Plan for Friday", ...more }));
  };
  /** What the admin's mail program sends when they press Reply in Gmail. */
  const answerFromGmail = async (to: string, messageId: string, { from = adminEmail, inReplyTo = "", email = {}, event = {} } = {}) => {
    stored = { ...gmailAnswer({ from: `Meera Example <${from}>`, to, messageId, inReplyTo, text: SECRET_TEXT }), ...email };
    return post(receivedEvent({ from, to, messageId, subject: "Re: Plan for Friday", ...event }));
  };
  /** One email to Asha, and her reply forwarded. Returns where the admin answers. */
  const start = async () => {
    await send([asha.id]);
    await delivered(last(), "<app-1@example.com>");
    await replyFromAsha(tokenOf(last()), "<asha-1@example.com>");
    await delivered(last(), "<app-2@example.com>");
    const address = tokenOf(last());
    sent = [];
    return address;
  };
  const theOnly = async () => recorded((await conversations())[0].id);
  const useUp = (count: number) =>
    sql(
      `insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, status, started_at)
       select 'limit ' || n || $1, 'digest', $1::uuid, '2026-11-30', 'x@example.com', $2, 'sent', now() from generate_series(1, $3::integer) n`,
      [projectId, admin, count],
    );
  const used = async () => Number((await sql("select private.emails_used_today() as used"))[0].used);

  it("goes back and forth through the app, in one thread for both", async () => {
    await send([asha.id, ben.id]);
    const first = sent.find(({ to }) => to === asha.email)!;
    await delivered(first, "<app-1@example.com>");
    await delivered(sent.find(({ to }) => to === ben.email)!, "<app-ben@example.com>");

    await replyFromAsha(tokenOf(first), "<asha-1@example.com>");
    const forward = last();
    expect(forward.to).toBe(adminEmail);
    // The first email left from the site, so the admin's mailbox has nothing to thread this with.
    expect(forward.headers).toBeUndefined();
    await delivered(forward, "<app-2@example.com>");

    expect((await answerFromGmail(tokenOf(forward), "<meera-1@mail.example.com>", {
      inReplyTo: "<app-2@example.com>", event: { attachments: [{ id: "a", filename: "plan.pdf" }] },
    })).status).toBe(200);
    const answered = last();
    expect(answered).toMatchObject({
      to: asha.email,
      from: '"Meera Example" <team@updates.nasken.ai>',
      subject: "Re: Plan for Friday",
      text: SECRET_TEXT,
      headers: { "In-Reply-To": "<asha-1@example.com>", References: "<app-1@example.com> <asha-1@example.com>" },
      attachments: [{ filename: "plan.pdf" }],
    });
    // Asha gets Asha's own address, never the admin's or the admin's mailbox.
    expect(tokenOf(answered)).toMatch(/^reply\+[0-9a-f]{32}@team\.nasken\.ai$/);
    expect([tokenOf(first), tokenOf(forward)]).not.toContain(tokenOf(answered));
    expect(JSON.stringify(answered)).not.toContain(adminEmail);
    await delivered(answered, "<app-3@example.com>");

    await replyFromAsha(tokenOf(answered), "<asha-2@example.com>");
    expect(last()).toMatchObject({
      to: adminEmail,
      reply_to: tokenOf(forward),
      headers: { "In-Reply-To": "<meera-1@mail.example.com>", References: "<app-2@example.com> <meera-1@mail.example.com>" },
    });
    await delivered(last(), "<app-4@example.com>");
    await answerFromGmail(tokenOf(forward), "<meera-2@mail.example.com>", { inReplyTo: "<app-4@example.com>" });
    expect(last().headers).toEqual({
      "In-Reply-To": "<asha-2@example.com>",
      References: "<app-1@example.com> <asha-1@example.com> <app-3@example.com> <asha-2@example.com>",
    });

    expect(await conversations()).toMatchObject([{ sent: 3, received: 2, problems: 0, held: 0 }]);
    expect((await theOnly()).map(({ direction, from, attachment_names }) => [direction, from, attachment_names])).toEqual([
      ["sent", adminEmail, []], ["received", "Asha", []], ["sent", adminEmail, ["plan.pdf"]], ["received", "Asha", []], ["sent", adminEmail, []],
    ]);
    // Two to start with. Then four that came in, each sent on.
    expect(await used()).toBe(10);
    for (const table of ["email_conversations", "emails", "email_recipients", "email_reply_addresses"]) {
      expect((await sql(`select to_jsonb(t)::text as row from public.${table} t`)).map(({ row }) => row).join()).not.toContain(SECRET_TEXT);
    }
  });

  it("answers the person whose reply it was, when two people reply", async () => {
    await send([asha.id, ben.id]);
    const [toAsha, toBen] = [asha, ben].map(({ email }) => sent.find(({ to }) => to === email)!);
    await replyFromAsha(tokenOf(toAsha), "<asha-1@example.com>");
    const fromAsha = last();
    stored = { from: ben.email, text: "Hello", headers: {} };
    await post(receivedEvent({ from: ben.email, to: tokenOf(toBen), messageId: "<ben-1@example.com>", subject: "Re: Plan for Friday" }));
    const fromBen = last();
    expect(tokenOf(fromAsha)).not.toBe(tokenOf(fromBen));
    await answerFromGmail(tokenOf(fromAsha), "<meera-1@mail.example.com>");
    expect(last()).toMatchObject({ to: asha.email, headers: { "In-Reply-To": "<asha-1@example.com>" } });
    await answerFromGmail(tokenOf(fromBen), "<meera-2@mail.example.com>");
    expect(last()).toMatchObject({ to: ben.email, headers: { "In-Reply-To": "<ben-1@example.com>", References: "<ben-1@example.com>" } });
  });

  it("is sent on once when the same event comes twice", async () => {
    const address = await start();
    stored = gmailAnswer({ from: adminEmail, to: address, messageId: "<meera-1@mail.example.com>", text: "Hi" });
    const event = receivedEvent({ from: adminEmail, to: address, messageId: "<meera-1@mail.example.com>" });
    answer = () => new Response("{}", { status: 429 });
    expect((await post(event)).status).toBe(500);
    answer = () => undefined;
    expect((await post(event)).status).toBe(200);
    expect((await post(event)).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(await conversations()).toMatchObject([{ sent: 2 }]);
  });

  /** Records it as not delivered, for this reason, and sends nothing. */
  const isRefused = async (problem: string) => {
    expect(sent).toEqual([]);
    expect((await theOnly()).at(-1)).toMatchObject({ direction: "sent", problem, recipients: [{ name: "Asha", status: "refused" }] });
    expect(await conversations()).toMatchObject([{ sent: 1, problems: 1 }]);
    const logged = [...vi.mocked(console.warn).mock.calls, ...vi.mocked(console.error).mock.calls].flat().join();
    expect(logged).not.toMatch(/@|Plan|Gmail may keep/);
  };

  it("rejects a forged admin sender", async () => {
    const address = await start();
    // SPF and DKIM pass for the forger's own domain, and DMARC says that this is not the From domain.
    await answerFromGmail(address, "<forged@example.net>", { email: { authentication: { spf: "pass", dkim: "gray", dmarc: "fail" } } });
    await isRefused("unproven");
  });

  it.each([
    ["SPF alone, where DMARC proves nothing", { authentication: { spf: "pass", dkim: "gray", dmarc: "gray" } }],
    ["no result at all", { authentication: null }],
    ["no headers", { headers: null }],
    ["another From than the event's", { from: "Meera <someone-else@nasken.ai>" }],
  ])("rejects a sender with %s", async (_, email) => {
    const address = await start();
    await answerFromGmail(address, "<forged@example.net>", { email });
    await isRefused("unproven");
  });

  it("rejects anyone but the admin it belongs to, even another manager", async () => {
    const address = await start();
    const other = await companyAdmin();
    await giveAccess(other, projectId);
    await answerFromGmail(address, "<other@mail.example.com>", { from: await emailOf(other) });
    await isRefused("sender");
  });

  it("rejects an admin whose access was removed, or is now only to view", async () => {
    const address = await start();
    await sql("update public.project_access set level = 'view' where profile_id = $1", [admin]);
    await answerFromGmail(address, "<meera-1@mail.example.com>");
    // Only to read the record below.
    await sql("update public.project_access set level = 'manage' where profile_id = $1", [admin]);
    await isRefused("access");
  });

  it.each([
    ["an out-of-office note", outOfOffice],
    ["a bulk email", { headers: { precedence: "bulk" } }],
    ["an auto_reply", { headers: { Precedence: "auto_reply" } }],
    ["a bounce", { headers: { "return-path": "<>" } }],
  ])("does not send on %s", async (_, email) => {
    const address = await start();
    await answerFromGmail(address, "<auto@mail.example.com>", { email });
    await isRefused("automatic");
  });

  it("does not send on what came from the app itself", async () => {
    const address = await start();
    await answerFromGmail(address, "<loop@example.com>", { from: "team@updates.nasken.ai" });
    await isRefused("loop");
  });

  it("does not write to someone who left", async () => {
    const address = await start();
    await sql("update public.employees set status = 'archived' where id = $1", [asha.id]);
    await answerFromGmail(address, "<meera-1@mail.example.com>");
    await isRefused("person");
  });

  it("holds emails at the daily limit, and sends them on when there is room", async () => {
    const address = await start();
    // What conversations may use is all 100, not the 90 for new emails.
    await useUp(99 - (await used()));
    await answerFromGmail(address, "<meera-1@mail.example.com>");
    expect(sent).toEqual([]);
    expect((await theOnly()).at(-1)).toMatchObject({ problem: null, recipients: [{ name: "Asha", status: "held" }] });
    expect(await conversations()).toMatchObject([{ sent: 1, held: 1, problems: 0 }]);
    expect(await used()).toBe(100);
    expect(await sendHeldEmails()).toBe(0);

    // The next day.
    await sql("delete from public.email_log");
    const before = await used();
    expect(await sendHeldEmails()).toBe(1);
    expect(last()).toMatchObject({ to: asha.email, text: SECRET_TEXT, headers: { "In-Reply-To": "<asha-1@example.com>" } });
    expect(await used()).toBe(before + 1);
    expect(await conversations()).toMatchObject([{ sent: 2, held: 0 }]);
    expect(await sendHeldEmails()).toBe(0);
  });

  it("holds a reply to the admin in the same way, and checks access again before sending what was held", async () => {
    await ensureSuperAdmin();
    const address = await start();
    await useUp(100);
    await answerFromGmail(address, "<meera-1@mail.example.com>");
    const token = (await sql("select token from public.email_recipients where status <> 'held' and token is not null"))[0].token;
    await replyFromAsha(`reply+${token}@team.nasken.ai`, "<asha-2@example.com>");
    expect(await conversations()).toMatchObject([{ held: 2 }]);
    await sql("delete from public.email_log");
    await sql("delete from public.project_access where profile_id = $1", [admin]);
    expect(await sendHeldEmails()).toBe(1);
    expect(last().to).toBe(SUPER_ADMIN_EMAIL);
    expect(await sql("select problem from public.emails where problem is not null")).toEqual([{ problem: "access" }]);
  });

  it("keeps a held email for later when the service is full or can't be read, and gives up when its text is gone", async () => {
    const address = await start();
    await useUp(100);
    await answerFromGmail(address, "<meera-1@mail.example.com>");
    await sql("delete from public.email_log");
    answer = () => new Response("{}", { status: 429 });
    expect(await sendHeldEmails()).toBe(0);
    expect(await conversations()).toMatchObject([{ held: 1 }]);
    answer = () => undefined;
    readStatus = 500;
    await expect(sendHeldEmails()).rejects.toThrow();
    expect(await conversations()).toMatchObject([{ held: 1 }]);
    readStatus = 404;
    expect(await sendHeldEmails()).toBe(0);
    expect(await conversations()).toMatchObject([{ held: 0, problems: 1 }]);
  });
});

it("lists the emails the app sent by itself, for managers", async () => {
  const digest = (await sql<{ id: string }>(
    `insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, status, started_at, sent_at)
     values ($1::text, 'digest', $1::uuid, '2026-11-30', 'boss@example.com', $2, 'sent', now(), now()) returning id`, [projectId, admin]))[0].id;
  await sql(
    `insert into public.email_log (key, kind, project_id, week_start, recipient, employee_id, status, created_at)
     values ($1 || 'r', 'reminder', $1::uuid, '2026-11-30', $2, $3, 'queued', now() - interval '1 hour'), ($1 || 's', 'reminder', $1::uuid, '2026-11-30', $2, $3, 'skipped', now())`,
    [projectId, asha.email, asha.id]);
  const asker = await createUserWithRole("pending");
  await sql("update public.profiles set request_notified_at = now() - interval '2 hours' where id = $1", [asker]);
  const list = async (who = admin) => (await apiClient(who).rpc("app_emails", { p_project_id: projectId })).data as unknown as AppEmail[];
  expect((await list()).map(({ kind }) => kind)).toEqual(["digest", "reminder"]);
  // An access request belongs to a project once the person says which one.
  await sql("insert into public.employee_requests (profile_id, email, full_name, project_id) values ($1, 'asker@example.com', 'Asker', $2)", [asker, projectId]);
  await post(deliveredEvent({ recipient: digest, to: "boss@example.com", messageId: "<digest@example.com>" }));
  await post({ type: "email.bounced", data: { email_id: "x", tags: { recipient: asker } } });
  expect(await list()).toMatchObject([
    { kind: "digest", name: "Meera Example", address: "boss@example.com", status: "delivered" },
    { kind: "reminder", name: "Asha", address: asha.email, status: "queued" },
    { kind: "access", address: SUPER_ADMIN_EMAIL, status: "bounced" },
  ]);
  const viewer = await createUserWithRole("admin");
  await giveAccess(viewer, projectId, "view");
  expect(await list(viewer)).toEqual([]);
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

  it("is recorded when the company's DMARC policy is none, which the service calls gray, and DKIM passed", async () => {
    stored = genuine({ authentication: { spf: "pass", dkim: "gray", dmarc: "gray" } });
    await post(copy());
    expect(await conversations()).toEqual([]);
    stored = genuine({ authentication: { spf: "gray", dkim: "pass", dmarc: "gray" } });
    await post(copy());
    expect(await conversations()).toHaveLength(1);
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
    "answers", "attachment_names", "conversation_id", "direction", "employee_id", "from_address", "happened_at", "id", "message_ids", "problem", "received_id", "subject",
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
  for (const id of [admin, viewer, await ensureSuperAdmin()]) {
    expect((await apiClient(id).from("email_reply_addresses").select("token")).error?.code).toBe("42501");
    expect((await apiClient(id).rpc("reply_address_owner", { p_token: "x" })).error?.code).toBe("42501");
    expect((await apiClient(id).rpc("release_held_email")).error?.code).toBe("42501");
  }
  expect((await apiClient(admin).rpc("begin_team_email", { p_sender_id: admin, p_project_id: projectId, p_subject: "x", p_employee_ids: [asha.id] })).error?.code).toBe("42501");
});
