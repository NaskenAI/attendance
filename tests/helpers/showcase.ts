// Made-up data for the route checks and for screenshots: two projects, one person in each role, and a little of
// everything the app shows. Every name and address is invented.
import { addDays, todayIn } from "@/lib/dates";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, giveAccess, tick } from "./project-data";
import { apiClient, createAuthUser, createUserWithRole, ensureSuperAdmin, sql, uniqueEmail } from "./supabase";

const zone = "Asia/Kolkata";

export type Showcase = Awaited<ReturnType<typeof seedShowcase>>;

async function call<T>(as: string, name: string, args: Record<string, unknown>) {
  const { data, error } = await apiClient(as).rpc(name as never, args as never);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data as T;
}

/** Each call makes a fresh set, so test files never share rows. Screenshots pass plain: true for names without a suffix. */
export async function seedShowcase({ plain = false } = {}) {
  const today = todayIn(zone);
  const run = plain ? "" : ` ${Math.random().toString(36).slice(2, 6)}`;
  const project = await addProjectRow(`Riverside Survey${run}`, { timezone: zone });
  const other = await addProjectRow(`Hilltop Library${run}`, { timezone: "Europe/London" });
  await addScheduleRow(project, addDays(today, -60), [1, 3, 5], "10:00");
  await addScheduleRow(other, addDays(today, -60), [2, 4], "16:00");

  const owner = await ensureSuperAdmin();
  const manager = await createUserWithRole("admin");
  await sql("update public.profiles set full_name = 'Meera Example' where id = $1", [manager]);
  await giveAccess(manager, project);
  await giveAccess(manager, other);

  const person = async (on: string, name: string, account = true) => {
    const email = uniqueEmail("show");
    const record = await addEmployeeRow(on, name, { email, start: addDays(today, -60) });
    return { record, profile: account ? await createAuthUser(email) : null };
  };
  const employee = await person(project, "Asha Example");
  const lead = await person(project, "Bilal Example");
  await giveAccess(lead.profile!, project, "view");
  const others = [await person(project, "Chen Example", false), await person(project, "Divya Example", false), await person(other, "Eshan Example")];

  // Ten past meetings, most attended.
  let meeting = "";
  for (let back = 1, made = 0; made < 10; back += 1) {
    const date = addDays(today, -back);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (![1, 3, 5].includes(weekday)) continue;
    meeting = await addMeetingRow(project, date, { time: "10:00" });
    for (const [index, one] of [employee, lead, ...others.slice(0, 2)].entries()) if ((made + index) % 4 !== 0) await tick(meeting, one.record);
    made += 1;
  }

  // Work: one overdue, one asked by the employee, a blocker.
  const overdue = await call<string>(manager, "create_work_item", { p_project_id: project, p_title: "Send the site photos", p_details: "From Tuesday's walk.", p_assignee_id: employee.profile });
  await sql("update public.work_items set due_on = $2 where id = $1", [overdue, addDays(today, -3)]);
  const asked = await call<string>(employee.profile!, "create_work_item", { p_project_id: project, p_title: "Check the survey wording", p_details: "", p_assignee_id: lead.profile });
  const blocker = await call<string>(employee.profile!, "raise_blocker", { p_project_id: project, p_what: "Survey tool login", p_why: "No account yet", p_unblocker_id: manager });

  // A submitted weekly report, and this week's due.
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) - 7);
  const [report] = await sql<{ id: string }>(
    `insert into public.weekly_reports (employee_id, week_start, done, next_steps, blockers, status, due_on, late, submitted_at)
     values ($1, $2, 'Visited three sites.', 'Write up the notes.', '', 'submitted', $3, false, now() - interval '3 days') returning id`,
    [employee.record, monday, addDays(monday, 4)],
  );

  // Knowledge: a required page and a suggestion waiting for review.
  const section = await call<string>(manager, "save_knowledge_section", { p_section_id: null, p_title: `Ways of working${run}` });
  const page = await call<string>(manager, "create_knowledge_page", { p_section_id: section, p_project_id: null, p_title: "Leave policy", p_body: "Ask a week ahead.\n\nTell your tech lead." });
  await call(manager, "set_knowledge_required", { p_page_id: page, p_required: "everyone", p_project_id: null });
  const draft = await call<string>(employee.profile!, "save_knowledge_draft", { p_draft_id: null, p_page_id: page, p_section_id: null, p_project_id: null, p_title: "Leave policy", p_body: "Ask a week ahead.\n\nTell your tech lead and your manager.", p_note: "Add the manager" });
  await call(employee.profile!, "submit_knowledge_draft", { p_draft_id: draft });

  // Feedback, a file, a team email, to-dos and events.
  const feedback = await call<string>(employee.profile!, "send_feedback", { p_kind: "idea", p_title: "Show the week on the calendar", p_details: "A week view would help.", p_impact: "nice", p_page: "/calendar", p_app_version: "abc1234", p_time_zone: zone, p_browser: "Firefox on Linux" });
  await sql("insert into public.project_files (project_id, title, purpose, kind, url, added_by) values ($1, 'Survey plan', 'The plan for the season', 'spec', 'https://example.com/plan', $2)", [project, manager]);
  const [conversation] = await sql<{ id: string }>("insert into public.email_conversations (project_id, started_by, subject) values ($1, $2, 'Site visit on Friday') returning id", [project, manager]);
  await sql("insert into public.emails (conversation_id, direction, from_address, subject) values ($1, 'sent', 'team@example.com', 'Site visit on Friday')", [conversation.id]);
  await sql("insert into public.to_dos (profile_id, title, due_on) values ($1, 'Print the maps', $2), ($1, 'Book the van', $3)", [employee.profile, today, addDays(today, 2)]);
  await sql(
    `insert into public.events (profile_id, title, start_at, end_at, project_id)
     values ($1, 'Site walk', ($2::date + time '14:00') at time zone $3, ($2::date + time '16:00') at time zone $3, $4)`,
    [employee.profile, today, zone, project],
  );

  // Two hours on the project yesterday.
  await sql(
    `insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at, ended_at)
     values ($1, gen_random_uuid(), 'work', $2, ($3::date + time '09:30') at time zone $4, ($3::date + time '11:30') at time zone $4)`,
    [employee.profile, project, addDays(today, -1), zone],
  );

  // Someone waiting for approval.
  const waiting = await createAuthUser(uniqueEmail("waiting"));
  await sql("update public.profiles set full_name = 'Farah Example' where id = $1", [waiting]);
  await sql("insert into public.employee_requests (profile_id, email, full_name, project_id) select id, email, 'Farah Example', $2 from public.profiles where id = $1", [waiting, project]);

  return {
    today, project, other, meeting, overdue, asked, blocker, report: report.id, week: monday, section, page, draft, feedback, conversation: conversation.id,
    people: { owner, manager, lead: lead.profile!, employee: employee.profile!, leadRecord: lead.record, employeeRecord: employee.record },
  };
}
