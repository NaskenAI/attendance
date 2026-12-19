import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addEmployeeRow, addMeetingRow, addProjectRow, addScheduleRow, giveAccess, tick, uniqueCode } from "../helpers/project-data";
import { apiClient, createAuthUser, createUserWithRole, db, ensureSuperAdmin, roleOf, sql, uniqueEmail } from "../helpers/supabase";

/*
 * Who can do what in project A, for every table and every function. Anything
 * new in the database has to be added here, or the last tests fail.
 */
const everyone = ["superAdmin", "managerA", "viewerA", "managerB", "leadA", "viewLeadA", "employeeA", "pending", "signedOut"] as const;
type Who = (typeof everyone)[number];

const superOnly: Who[] = ["superAdmin"];
/** What a tech lead may not do, whatever their level. */
const admins: Who[] = ["superAdmin", "managerA"];
const managers: Who[] = [...admins, "leadA"];
const viewers: Who[] = [...managers, "viewerA", "viewLeadA"];
const employee: Who[] = ["employeeA", "leadA", "viewLeadA"];
const pending: Who[] = ["pending"];
/** Their own settings: anyone who can be sent an email. */
const members: Who[] = [...viewers, "managerB", "employeeA"];

/** On project A themselves, or able to see it. */
const onProject: Who[] = [...viewers, "employeeA"];
// Every manager, with or without access to project A.
const allAdmins: Who[] = ["superAdmin", "managerA", "viewerA", "managerB"];

const signedIn = everyone.filter((who) => who !== "signedOut" && who !== "pending").map((who) => `:${who}`).join(", ");
/** A clock that everyone started this minute, or earlier. Other tests may have left one running. */
const running = (kind: "work" | "break", since = "date_trunc('minute', now())") =>
  `delete from public.time_entries where profile_id in (${signedIn}) and id <> :entry;
   insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at)
   select id, gen_random_uuid(), '${kind}', ${kind === "work" ? ":toProject" : "null"}, ${since} from public.profiles where id in (${signedIn})`;

/** SQL with names such as :project for the rows made below. It counts as allowed when it gives a row and `ok`, if there, is true. */
type Check = [allowed: Who[], statement: string, setup?: string];

const tables: Record<string, Partial<Record<"select" | "insert" | "update" | "delete", Check>>> = {
  projects: {
    select: [viewers, "select 1 from projects where id = :project"],
    insert: [superOnly, "insert into projects (name, timezone) values ('New', 'Asia/Kolkata')"],
    update: [managers, "update projects set name = 'Changed' where id = :project"],
  },
  project_access: { select: [["superAdmin", "managerA"], "select 1 from project_access where profile_id = :managerA"] },
  project_schedules: {
    select: [viewers, "select 1 from project_schedules where project_id = :project"],
    insert: [
      managers,
      "insert into project_schedules (project_id, effective_from, weekdays, start_time) values (:project, current_date + 60, '{1}', '10:00')",
    ],
    delete: [managers, "delete from project_schedules where project_id = :project and effective_from > current_date + 1"],
  },
  employees: {
    select: [viewers, "select 1 from employees where id = :other"],
    insert: [managers, "insert into employees (project_id, full_name) values (:project, 'New')"],
    update: [managers, "update employees set full_name = 'Changed' where id = :other"],
    // Only a record with no history can go, so this one is new, in the same undone transaction.
    delete: [
      superOnly,
      "delete from employees where id = '00000000-0000-4000-8000-0000000000aa'",
      "insert into public.employees (id, project_id, full_name) values ('00000000-0000-4000-8000-0000000000aa', :project, 'Mistake')",
    ],
  },
  employee_requests: { select: [[...admins, "pending"], "select 1 from employee_requests where profile_id = :pending"] },
  meetings: {
    select: [viewers, "select 1 from meetings where id = :meeting"],
    insert: [managers, "insert into meetings (project_id, meeting_date, start_time, name) values (:project, '2026-12-03', '09:00', 'New')"],
    update: [managers, "update meetings set name = 'Changed' where id = :meeting"],
    // The tech leads were expected at it, so deleting it would clear their own absence.
    delete: [admins, "delete from meetings where id = :meeting"],
  },
  attendance: {
    select: [viewers, "select 1 from attendance where meeting_id = :meeting"],
    insert: [managers, "insert into attendance (meeting_id, employee_id) values (:meeting, :other)"],
    delete: [managers, "delete from attendance where meeting_id = :meeting"],
  },
  project_files: {
    select: [[...viewers, "employeeA"], "select 1 from project_files where id = :file"],
    insert: [
      [...managers, ...employee],
      "insert into project_files (project_id, title, purpose, kind, url) values (:project, 'x', 'x', 'other', 'https://example.com/x')",
    ],
    update: [managers, "update project_files set title = 'Changed' where id = :file"],
    delete: [managers, "delete from project_files where id = :file"],
  },
  project_repositories: {
    select: [viewers, "select 1 from project_repositories where project_id = :project"],
    insert: [managers, "insert into project_repositories (project_id, full_name) values (:project, 'example/new')"],
    delete: [managers, "delete from project_repositories where project_id = :project"],
  },
  github_accounts: { select: [[...viewers, "employeeA"], "select 1 from github_accounts where employee_id = :employee"] },
  weekly_reports: {
    select: [[...viewers, "employeeA"], "select 1 from weekly_reports where id = :report"],
  },
  report_activity: { select: [[...viewers, "employeeA"], "select 1 from report_activity where report_id = :report"] },
  repository_syncs: { select: [[...viewers, "employeeA"], "select 1 from repository_syncs where repo = 'example/demo'"] },
  pull_requests: { select: [[...viewers, "employeeA"], "select 1 from pull_requests where id = :pull"] },
  pr_reviews: { select: [viewers, "select 1 from pr_reviews where pull_request_id = :pull"] },
  review_requests: { select: [viewers, "select 1 from review_requests where pull_request_id = :pull"] },
  email_conversations: { select: [managers, "select 1 from email_conversations where project_id = :project"] },
  emails: { select: [managers, "select 1 from emails where conversation_id = :conversation"] },
  email_recipients: { select: [managers, "select 1 from email_recipients where employee_id = :employee"] },
  email_log: { select: [viewers, "select 1 from email_log where project_id = :project"] },
  email_settings: {
    select: [members, "select 1 from email_settings where profile_id = auth.uid()"],
    insert: [members, "insert into email_settings (profile_id) values (auth.uid())", "delete from public.email_settings"],
    update: [members, "update email_settings set digests = false where profile_id = auth.uid()"],
  },
  sharing_settings: {
    select: [members, "select 1 from sharing_settings where profile_id = auth.uid()"],
    insert: [members, "insert into sharing_settings (kind) values ('time')", "delete from public.sharing_settings"],
    update: [members, "update sharing_settings set sharing = 'everyone' where profile_id = auth.uid()"],
  },
  time_settings: {
    select: [members, "select 1 from time_settings where profile_id = auth.uid()"],
    insert: [members, "insert into time_settings (daily_minutes) values (60)", "delete from public.time_settings"],
    update: [members, "update time_settings set daily_minutes = 60 where profile_id = auth.uid()"],
  },
  // The owner of the site included, nobody sees another person's label.
  time_labels: {
    select: [["employeeA"], "select 1 from time_labels where id = :label"],
    insert: [members, "insert into time_labels (name) values ('New')"],
    update: [["employeeA"], "update time_labels set name = 'Changed' where id = :label"],
  },
  to_dos: {
    select: [["employeeA"], "select 1 from to_dos where id = :toDo"],
    insert: [members, "insert into to_dos (title) values ('New')"],
    update: [["employeeA"], "update to_dos set done = true where id = :toDo"],
    delete: [["employeeA"], "delete from to_dos where id = :toDo"],
  },
  // A private event: the owner of the site included, nobody else reads it. Changes go through save_event.
  events: {
    select: [["employeeA"], "select 1 from events where id = :event"],
    delete: [["employeeA"], "delete from events where id = :event"],
  },
  time_entries: { select: [onProject, "select 1 from time_entries where id = :entry"] },
  // Why someone left: the owner and managers, never tech leads or the person.
  leaver_notes: { select: [[...admins, "viewerA"], "select 1 from leaver_notes where employee_id = :leaver"] },
  // Changed only through functions, and never deleted.
  work_items: { select: [onProject, "select 1 from work_items where id = :workItem"] },
  work_item_events: { select: [onProject, "select 1 from work_item_events where item_id = :workItem"] },
  blockers: { select: [onProject, "select 1 from blockers where id = :blocker"] },
  blocker_events: { select: [onProject, "select 1 from blocker_events where blocker_id = :blocker"] },
  catch_up_marks: { select: [["employeeA"], "select 1 from catch_up_marks where profile_id = :employeeA"] },
  // Attention: each person reads only their own rows. Changes go through the functions.
  attention_settings: { select: [["employeeA"], "select 1 from attention_settings where profile_id = :employeeA"] },
  read_markers: { select: [["employeeA"], "select 1 from read_markers where profile_id = :employeeA"] },
  dismissed_tips: { select: [["employeeA"], "select 1 from dismissed_tips where profile_id = :employeeA"] },
  hidden_todos: { select: [["employeeA"], "select 1 from hidden_todos where profile_id = :employeeA"] },
  retention_settings: { select: [superOnly, "select 1 from retention_settings"] },
  profiles: { select: [["superAdmin", "pending"], "select 1 from profiles where id = :pending"] },
  audit_log: { select: [superOnly, "select 1 from audit_log where related_id = :project"] },
  // Feedback: its sender and the owner. Changes go through the functions.
  feedback: { select: [["superAdmin", "employeeA"], "select 1 from feedback where id = :feedback"] },
  feedback_events: { select: [["superAdmin", "employeeA"], "select 1 from feedback_events where id = :feedbackEvent"] },
  // Knowledge: sections for everyone here, project A's pages for its people; changes go through the functions.
  knowledge_sections: { select: [members, "select 1 from knowledge_sections where id = :kSection"] },
  manager_invites: { select: [superOnly, "select 1 from manager_invites where id = :invite"] },
  manager_invite_access: { select: [superOnly, "select 1 from manager_invite_access where invite_id = :invite"] },
  knowledge_pages: { select: [onProject, "select 1 from knowledge_pages where id = :kPage"] },
  knowledge_versions: { select: [onProject, "select 1 from knowledge_versions where page_id = :kPage"] },
  knowledge_drafts: { select: [onProject, "select 1 from knowledge_drafts where id = :kDraft"] },
  knowledge_confirmations: { select: [onProject, "select 1 from knowledge_confirmations where page_id = :kPage and profile_id = :employeeA"] },
  knowledge_questions: { select: [onProject, "select 1 from knowledge_questions where id = :kQuestion"] },
  knowledge_answers: { select: [onProject, "select 1 from knowledge_answers where id = :kAnswer"] },
};

const functions: Record<string, Check | Check[]> = {
  answer_forgotten_clock: [
    members,
    "select answer_forgotten_clock((now() - interval '12 hours') at time zone 'Asia/Kolkata')",
    running("work", "date_trunc('minute', now()) - interval '13 hours'"),
  ],
  clock_in: [onProject, "select clock_in(:project)"],
  clock_out: [members, "select clock_out()", running("work")],
  // The entry is 10 days old, so it has to be unlocked first.
  delete_time: [["employeeA"], "select delete_time(:entry)", "update public.time_entries set unlocked_until = now() + interval '1 day' where id = :entry"],
  end_break: [onProject, "select end_break(:project)", running("break")],
  my_clock: [members, "select my_clock() is not null as ok"],
  my_time: [members, "select my_time(current_date, current_date) is not null as ok"],
  people_to_share_with: [members, "select 1 from people_to_share_with()"],
  project_time: [viewers, "select jsonb_array_length(project_time(current_date - 12, current_date, :project) -> 'days') > 0 as ok"],
  project_time_entries: [viewers, "select jsonb_array_length(project_time_entries(current_date - 12, current_date, :project)) > 0 as ok"],
  report_minutes: [onProject, "select report_minutes(:employee, '2026-11-30') is not null as ok"],
  save_time: [
    onProject,
    `select save_time(jsonb_build_array(jsonb_build_object('kind', 'work', 'project_id', :project,
       'start', (now() - interval '2 days') at time zone 'Asia/Kolkata', 'end', (now() - interval '47 hours') at time zone 'Asia/Kolkata')))`,
  ],
  set_clock_note: [members, "select set_clock_note('x')", running("work")],
  share_time: [["employeeA"], "select share_time(:entry, 'everyone')"],
  shared_time: [
    members.filter((who) => who !== "employeeA"),
    "select shared_time(current_date - 12, current_date) @> jsonb_build_array(jsonb_build_object('id', :entry)) as ok",
    "update public.time_entries set sharing = 'everyone' where id = :entry",
  ],
  start_break: [members, "select start_break()", running("work")],
  my_to_dos: [["employeeA"], "select jsonb_array_length(my_to_dos()) > 0 as ok"],
  shared_to_dos: [
    members.filter((who) => who !== "employeeA"),
    "select shared_to_dos() @> jsonb_build_array(jsonb_build_object('id', :toDo)) as ok",
    "update public.to_dos set sharing = 'everyone' where id = :toDo",
  ],
  timeline: [members, "select timeline(current_date, current_date) is not null as ok"],
  access_ended_on: [everyone.filter((who) => who !== "signedOut"), "select 1 from profiles p where p.id = auth.uid() and access_ended_on(p) is null"],
  mark_as_left: [managers.filter((who) => who !== "leadA"), "select mark_as_left(:other, current_date)"],
  restore_leaver: [managers.filter((who) => who !== "leadA"), "select restore_leaver(:leaver)"],
  mark_manager_as_left: [superOnly, "select mark_manager_as_left(:managerB, current_date)", "update public.profiles set created_at = '2026-01-01' where id = :managerB"],
  restore_manager: [superOnly, "select restore_manager(:managerB)", "update public.profiles set left_on = current_date - 1 where id = :managerB"],
  can_delete_employee: [superOnly, "select can_delete_employee(:other) is not null as ok"],
  leaver_summary: [[...admins, "viewerA"], "select leaver_summary(:leaver) is not null as ok"],
  former_employees: [viewers, "select former_employees(:project) @> jsonb_build_array(jsonb_build_object('id', :leaver)) as ok"],
  github_not_connected: [viewers, "select jsonb_typeof(github_not_connected(:project)) = 'array' as ok"],
  github_accounts_linked: [viewers, "select github_accounts_linked(:project, '{1}') is not null as ok"],
  claim_github_reminders: [managers, "select jsonb_typeof(claim_github_reminders(:project)) = 'array' as ok"],
  erase_former_employee: [superOnly, "select erase_former_employee(:leaver, 'Leaver A')"],
  set_retention: [superOnly, "select set_retention(5)"],
  my_work_projects: [members, "select jsonb_array_length(my_work_projects()) > 0 as ok"],
  assignable_people: [onProject, "select jsonb_array_length(assignable_people(:project)) > 0 as ok"],
  set_work_due_days: [managers, "select set_work_due_days(:project, 3)"],
  create_work_item: [onProject, "select create_work_item(:project, 'New', null, :employeeA) is not null as ok"],
  add_work_update: [["viewLeadA", "employeeA"], "select add_work_update(:workItem, 'Halfway')"],
  set_work_state: [["viewLeadA"], "select set_work_state(:workItem, 'in_progress')"],
  reassign_work_item: [[...managers, "employeeA"], "select reassign_work_item(:workItem, :employeeA)"],
  cancel_work_item: [[...managers, "employeeA"], "select cancel_work_item(:workItem)"],
  work_item: [onProject, "select work_item(:workItem) is not null as ok"],
  my_work: [["viewLeadA"], "select jsonb_array_length(my_work() -> 'assigned') > 0 as ok"],
  project_work: [onProject, "select jsonb_typeof(project_work(:project)) = 'object' as ok"],
  work_history: [onProject, "select jsonb_array_length(work_history(:project)) > 0 as ok"],
  work_people: [onProject, "select jsonb_array_length(work_people(:project)) > 0 as ok"],
  raise_blocker: [onProject, "select raise_blocker(:project, 'Wifi', 'Down') is not null as ok"],
  take_blocker: [onProject, "select take_blocker(:blocker) is not null as ok"],
  resolve_blocker: [[...managers, "viewerA", "employeeA"], "select resolve_blocker(:blocker, 'Fixed')"],
  reopen_blocker: [
    [...managers, "viewerA", "employeeA"],
    "select reopen_blocker(:blocker, 'Back again')",
    "update public.blockers set resolved_at = now(), resolved_by = :employeeA, resolution_note = 'Fixed' where id = :blocker",
  ],
  blocker: [onProject, "select blocker(:blocker) is not null as ok"],
  catch_up: [members, "select catch_up() is not null as ok"],
  mark_caught_up: [members, "select mark_caught_up() is not null as ok"],
  my_attention: [members, "select my_attention() is not null as ok"],
  my_waiting_review_requests: [members, "select my_waiting_review_requests() is not null as ok"],
  unread_items: [members, "select unread_items('work_item', array[gen_random_uuid()]) is not null as ok"],
  mark_read: [members, "select mark_read('work_item', array[gen_random_uuid()])"],
  attention_panel_opened: [members, "select attention_panel_opened()"],
  hide_todo: [["viewLeadA"], "select hide_todo('work_item:' || :workItem)"],
  dismiss_tip: [members, "select dismiss_tip('work')"],
  save_attention_settings: [members, "select save_attention_settings(true, false)"],
  leaver_work: [[...admins, "viewerA"], "select leaver_work(:leaver) is not null as ok"],
  save_event: [members, "select save_event('New', false, '2026-12-20 10:00', '2026-12-20 11:00') is not null as ok"],
  calendar_link: [
    members,
    "select calendar_link() is not null as ok",
    `insert into public.calendar_links (profile_id, token_hash) select id, sha256(convert_to(id::text, 'UTF8')) from public.profiles where id in (${signedIn}, :pending)`,
  ],
  new_calendar_link: [members, "select new_calendar_link() is not null as ok"],
  stop_calendar_link: [members, "select stop_calendar_link()"],
  switch_work: [onProject, "select switch_work(:project)", running("work")],
  unlock_time: [managers, "select unlock_time(:entry)"],
  app_emails: [managers, "select jsonb_array_length(app_emails(:project)) > 0 as ok"],
  approve_employee_request: [admins, "select approve_employee_request(:pending, 'Joiner', :project)"],
  attendance_report: [viewers, "select attendance_report(:project) is not null as ok"],
  claim_request_notification: [pending, "select * from claim_request_notification()"],
  decide_access: [superOnly, "select decide_access(:pending, 'approve')"],
  disconnect_github: [[...managers, "employeeA"], "select disconnect_github(:employee)"],
  email_list: [managers, "select jsonb_array_length(email_list(:conversation)) > 0 as ok"],
  emails_left_today: [members, "select emails_left_today() is not null as ok"],
  employee_github: [viewers, "select employee_github(:employee) is not null as ok"],
  employee_sign_in: [viewers, "select employee_sign_in(:other)"],
  make_admin: [superOnly, "select make_admin(:employee)"],
  make_employee: [superOnly, "select make_employee(:viewerA, :project, 'New')"],
  manage_all_projects: [superOnly, "select manage_all_projects(:viewerA)"],
  mark_everyone_attended: [managers, "select mark_everyone_attended(:meeting)"],
  meeting_checklist: [viewers, "select meeting_checklist(:meeting) is not null as ok"],
  // To a third project, which managerA can change.
  move_employee: [admins, "select move_employee(:other, :toProject)"],
  my_account: [employee, "select my_account() is not null as ok"],
  my_attendance: [employee, "select my_attendance('all') is not null as ok"],
  my_github: [employee, "select my_github() is not null as ok"],
  my_project: [employee, "select my_project() is not null as ok"],
  my_records: [employee, "select 1 from my_records()"],
  own_project: [[...superOnly, ...employee], "select 1 from profiles p where own_project(p) is not null"],
  my_register: [employee, "select my_register() is not null as ok"],
  my_review_options: [employee, "select my_review_options() is not null as ok"],
  my_reviews: [employee, "select my_reviews() is not null as ok"],
  invite_manager: [superOnly, "select invite_manager('matrix-' || gen_random_uuid() || '@example.com', 'New', '[]') ? 'status' as ok"],
  change_manager_invite: [superOnly, "select change_manager_invite(:invite, '[]')"],
  revoke_manager_invite: [superOnly, "select revoke_manager_invite(:invite)"],
  renew_manager_invite: [superOnly, "select renew_manager_invite(:invite) is not null as ok"],
  claim_sign_in_email: [managers, "select claim_sign_in_email(:invitee) is not null as ok"],
  signed_in: [viewers, "select signed_in(e) is not null as ok from employees e where e.id = :other"],
  // Each employee asks about their own open pull request. Nobody else has one to ask about.
  request_review: [
    employee,
    "select request_review((select id from pull_requests where repo = 'example/demo' and author_id = private.github_id_of(private.my_employee_id())), array[:other]) ? 'ids' as ok",
    `insert into public.github_accounts (employee_id, github_user_id, login)
     select e.id, 900000 + row_number() over (order by e.id), 'octo-' || e.id from public.employees e
     where e.profile_id in (:leadA, :viewLeadA) and not exists (select 1 from public.github_accounts g where g.employee_id = e.id);
     insert into public.pull_requests (repo, number, title, url, author_id, author_login, state, draft, created_at, files_changed, additions, deletions, updated_at)
     select 'example/demo', 100 + row_number() over (order by e.id), 'Mine', 'https://github.com/example/demo/pull/100', g.github_user_id, 'me', 'open', false, now(), 1, 1, 1, now()
     from public.github_accounts g join public.employees e on e.id = g.employee_id where e.profile_id in (:employeeA, :leadA, :viewLeadA)`,
  ],
  my_report_weeks: [employee, "select jsonb_array_length(to_jsonb(array(select w from my_report_weeks() w))) > 0 as ok"],
  project_conversations: [managers, "select jsonb_array_length(project_conversations(:project)) > 0 as ok"],
  project_file_list: [[...viewers, "employeeA"], "select 1 from project_file_list(:project)"],
  project_meetings: [viewers, "select jsonb_array_length(project_meetings(:project)) > 0 as ok"],
  project_people: [viewers, "select 1 from project_people(:project)"],
  project_pull_requests: [viewers, "select jsonb_array_length(project_pull_requests(:project, '30-days') -> 'pulls') > 0 as ok"],
  project_register: [viewers, "select project_register(:project) is not null as ok"],
  project_reviews: [viewers, "select project_reviews(:project, '30-days') is not null as ok"],
  projects_overview: [viewers, "select jsonb_array_length(projects_overview(false, :project) -> 'projects') > 0 as ok"],
  projects_to_join: [pending, "select 1 from projects_to_join()"],
  reject_employee_request: [admins, "select reject_employee_request(:pending)"],
  reopen_report: [managers, "select reopen_report(:report)"],
  save_meeting_notes: [managers, "select save_meeting_notes(:meeting, 'x', 0)"],
  save_my_report: [employee, "select save_my_report(date_trunc('week', now())::date, 'x', '', '', false)"],
  save_project: [
    [managers, "select ok from (select save_project('Changed', 'Asia/Kolkata', 75, '{}', p_id => :project) is not null as ok) x"],
    [superOnly, "select ok from (select save_project('New', 'Asia/Kolkata', 75, '{}') is not null as ok) x"],
  ],
  save_scheduled_meeting: [managers, "select save_scheduled_meeting(:project, private.project_today(:project))"],
  set_attended: [managers, "select set_attended(:meeting, :other, true)"],
  set_my_name: [employee, "select set_my_name('New name')"],
  set_project_access: [superOnly, "select set_project_access(:viewerA, :project, 'manage')"],
  submit_access_request: [pending, "select submit_access_request('x', 'x', 'x')", "delete from public.employee_requests"],
  submit_employee_request: [pending, "select submit_employee_request('x', :project)", "delete from public.employee_requests"],
  team_report_author: [employee, "select team_report_author(:otherReport) is not null as ok"],
  team_reports: [employee, "select 1 from team_reports()"],
  today_meetings: [viewers, "select today_meetings() @> jsonb_build_array(jsonb_build_object('project_id', :project)) as ok"],
  feedback_owner_name: [members, "select feedback_owner_name() is not null as ok"],
  send_feedback: [members, "select send_feedback('bug', 'Broken', null, 'nice', '/', null, null, null)"],
  reply_feedback: [["superAdmin", "employeeA"], "select reply_feedback(:feedback, 'More')"],
  set_feedback_status: [superOnly, "select set_feedback_status(:feedback, 'planned')"],
  open_feedback: [["superAdmin", "employeeA"], "select open_feedback(:feedback) is not null as ok"],
  my_feedback: [["employeeA"], "select jsonb_array_length(my_feedback()) > 0 as ok"],
  feedback_badges: [superOnly, "select (feedback_badges() ->> 'new')::int > 0 as ok"],
  feedback_inbox: [superOnly, "select jsonb_array_length(feedback_inbox()) > 0 as ok"],
  feedback_senders: [superOnly, "select jsonb_array_length(feedback_senders()) > 0 as ok"],
  claim_feedback_email: [superOnly, "select claim_feedback_email(:feedback) is not null as ok"],
  knowledge_home: [members, "select knowledge_home() is not null as ok"],
  knowledge_scopes: [members, "select jsonb_array_length(knowledge_scopes() -> 'sections') > 0 as ok"],
  knowledge_page: [onProject, "select knowledge_page(:kPage) is not null as ok"],
  knowledge_history: [onProject, "select knowledge_history(:kPage) is not null as ok"],
  knowledge_version: [onProject, "select knowledge_version(:kPage, 1) is not null as ok"],
  save_knowledge_section: [allAdmins, "select save_knowledge_section(null, 'Rules')"],
  set_knowledge_section_archived: [allAdmins, "select set_knowledge_section_archived(:kSection, false)"],
  move_knowledge_section: [allAdmins, "select move_knowledge_section(:kSection, 1)"],
  move_knowledge_page: [viewers, "select move_knowledge_page(:kPage, 1)"],
  create_knowledge_page: [viewers, "select create_knowledge_page(:kSection, :project, 'How-to', 'Text')"],
  edit_knowledge_page: [viewers, "select edit_knowledge_page(:kPage, 'Rules', 'New text', 'small_fix')"],
  restore_knowledge_version: [viewers, "select restore_knowledge_version(:kPage, 1, 'small_fix')"],
  set_knowledge_page_archived: [viewers, "select set_knowledge_page_archived(:kPage, false)"],
  set_knowledge_required: [viewers, "select set_knowledge_required(:kPage, 'project')"],
  confirm_knowledge_page: [onProject, "select confirm_knowledge_page(:kPage)"],
  knowledge_readers: [viewers, "select knowledge_readers(:kPage) is not null as ok"],
  save_knowledge_draft: [onProject, "select save_knowledge_draft(null, :kPage, null, null, 'Rules', 'Better text', null)"],
  submit_knowledge_draft: [["employeeA"], "select submit_knowledge_draft(:kOwnDraft)"],
  review_knowledge_draft: [viewers, "select review_knowledge_draft(:kDraft, 'changes', 'Shorter')"],
  knowledge_draft: [onProject, "select knowledge_draft(:kDraft) is not null as ok"],
  my_knowledge_drafts: [["employeeA"], "select jsonb_array_length(my_knowledge_drafts()) > 0 as ok"],
  knowledge_to_review: [viewers, "select jsonb_array_length(knowledge_to_review()) > 0 as ok"],
  ask_knowledge_question: [onProject, "select ask_knowledge_question(:kPage, 'Why?')"],
  answer_knowledge_question: [onProject, "select answer_knowledge_question(:kQuestion, 'Because')"],
  accept_knowledge_answer: [viewers, "select accept_knowledge_answer(:kAnswer)"],
  claim_knowledge_emails: [viewers, "select claim_knowledge_emails(:kPage) is not null as ok"],
  weekly_report_grid: [viewers, "select jsonb_array_length(weekly_report_grid(:project) -> 'projects') > 0 as ok"],
};

const ids: Record<string, string> = {};
let otherProject: string;

beforeAll(async () => {
  ids.superAdmin = await ensureSuperAdmin();
  for (const who of ["managerA", "viewerA", "managerB"]) ids[who] = await createUserWithRole("admin");
  ids.pending = await createUserWithRole("pending");

  ids.project = await addProjectRow("Project A");
  otherProject = await addProjectRow("Project B");
  await giveAccess(ids.managerA, ids.project);
  await giveAccess(ids.viewerA, ids.project, "view");
  await giveAccess(ids.managerB, otherProject);
  ids.toProject = await addProjectRow("Project C");
  await giveAccess(ids.managerA, ids.toProject);
  await giveAccess(ids.viewerA, ids.toProject, "view");
  await sql("update public.projects set share_reports = true, reports_from = '2026-11-01' where id = $1", [ids.project]);
  await addScheduleRow(ids.project, "2026-12-01", [1, 2, 3, 4, 5, 6, 7], "09:00");
  await sql("insert into public.project_schedules (project_id, effective_from, weekdays, start_time) values ($1, current_date + 30, '{1}', '09:00')", [ids.project]);

  const address = uniqueEmail("employee-a");
  ids.employee = await addEmployeeRow(ids.project, "Employee A", { email: address });
  for (const [who, level] of [["leadA", "manage"], ["viewLeadA", "view"]] as const) {
    const email = uniqueEmail("lead");
    await addEmployeeRow(ids.project, who, { email });
    ids[who] = await createAuthUser(email);
    await giveAccess(ids[who], ids.project, level);
  }
  ids.other = await addEmployeeRow(ids.project, "Other A", { code: uniqueCode() });
  ids.employeeA = await createAuthUser(address);
  ids.meeting = await addMeetingRow(ids.project, "2026-12-01", { time: "09:00" });
  await tick(ids.meeting, ids.employee);

  const one = async (statement: string, values: unknown[]) => (await sql<{ id: string }>(`${statement} returning id`, values))[0].id;
  ids.file = await one(
    "insert into public.project_files (project_id, title, purpose, kind, url) values ($1, 'File', 'x', 'other', 'https://example.com')",
    [ids.project],
  );
  const addReport = (employeeId: string) =>
    one(
      `insert into public.weekly_reports (employee_id, week_start, done, status, submitted_at, due_on, late)
       values ($1, '2026-11-30', 'Work', 'submitted', now(), '2026-12-07', false)`,
      [employeeId],
    );
  ids.report = await addReport(ids.employee);
  ids.otherReport = await addReport(ids.other);
  await sql("insert into public.project_repositories (project_id, full_name) values ($1, 'example/demo')", [ids.project]);
  // Between two people who are not the employee, so the employee must not see the review or the request.
  await sql("insert into public.repository_syncs (repo) values ('example/demo') on conflict do nothing");
  await sql("delete from public.pull_requests where repo = 'example/demo'");
  ids.pull = await one(
    `insert into public.pull_requests (repo, number, title, url, author_id, author_login, state, draft, created_at, files_changed, additions, deletions, updated_at)
     values ('example/demo', 1, 'Change', 'https://github.com/example/demo/pull/1', $1, 'octo-other', 'open', false, now(), 1, 1, 1, now())`,
    [1],
  );
  await sql("insert into public.pr_reviews (pull_request_id, github_review_id, reviewer_id, reviewer_login, state, submitted_at) values ($1, $2, 2, 'x', 'approved', now())", [ids.pull, Date.now()]);
  const third = await addEmployeeRow(ids.project, "Third A");
  await sql("insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id) values ($1, $2, $3, $4)", [ids.project, ids.pull, ids.other, third]);
  await sql("insert into public.github_accounts (employee_id, github_user_id, login) values ($1, $2, 'octo-a')", [ids.employee, Date.now()]);
  await sql("insert into public.report_activity (report_id, status) values ($1, 'failed')", [ids.report]);
  await sql("insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id) values ($1, 'digest', $2, '2026-11-30', 'x@example.com', $3)", [
    `matrix ${ids.project}`, ids.project, ids.managerA,
  ]);
  ids.conversation = await one("insert into public.email_conversations (project_id, subject) values ($1, 'Hello')", [ids.project]);
  const email = await one("insert into public.emails (conversation_id, direction, from_address, subject) values ($1, 'sent', 'x@example.com', 'Hello')", [ids.conversation]);
  await sql("insert into public.email_recipients (email_id, address, employee_id) values ($1, 'x@example.com', $2)", [email, ids.employee]);
  for (const who of new Set(members)) await sql("insert into public.email_settings (profile_id) values ($1) on conflict do nothing", [ids[who]]);
  for (const who of new Set(members)) {
    await sql("insert into public.sharing_settings (profile_id, kind) values ($1, 'time') on conflict do nothing", [ids[who]]);
    await sql("insert into public.time_settings (profile_id) values ($1) on conflict do nothing", [ids[who]]);
  }
  ids.label = await one("insert into public.time_labels (profile_id, name) values ($1, 'Planning')", [ids.employeeA]);
  ids.entry = await one(
    `insert into public.time_entries (profile_id, shift_id, kind, project_id, started_at, ended_at)
     values ($1, gen_random_uuid(), 'work', $2, now() - interval '10 days 1 hour', now() - interval '10 days')`,
    [ids.employeeA, ids.project],
  );
  ids.invite = await one("insert into public.manager_invites (email, full_name) values ($1, 'Matrix Invite')", [uniqueEmail("matrix-invite")]);
  await sql("insert into public.manager_invite_access (invite_id, project_id, level) values ($1, $2, 'view')", [ids.invite, ids.project]);
  ids.invitee = await addEmployeeRow(ids.project, "Invitee A", { email: uniqueEmail("invitee") });
  ids.leaver = await addEmployeeRow(ids.project, "Leaver A", { code: uniqueCode(), start: "2026-01-01" });
  await sql("update public.employees set left_on = current_date - 1 where id = $1", [ids.leaver]);
  await sql("update public.employees set status = 'archived' where id = $1", [ids.leaver]);
  await sql("insert into public.leaver_notes (employee_id, note) values ($1, 'Moved away')", [ids.leaver]);
  ids.feedback = await one(
    "insert into public.feedback (sender_id, sender_role, kind, title, impact) values ($1, 'employee', 'bug', 'Map is blank', 'slows')",
    [ids.employeeA],
  );
  ids.feedbackEvent = await one("insert into public.feedback_events (feedback_id, actor_id, kind, note) values ($1, $2, 'reply', 'Looking')", [ids.feedback, ids.superAdmin]);
  ids.kSection = await one("insert into public.knowledge_sections (title) values ('Rules')", []);
  ids.kPage = await one("insert into public.knowledge_pages (section_id, project_id, title, body, created_by) values ($1, $2, 'Standups', 'At ten', $3)", [ids.kSection, ids.project, ids.managerA]);
  await sql("insert into public.knowledge_versions (page_id, number, title, body, change, author_id) values ($1, 1, 'Standups', 'At ten', 'created', $2)", [ids.kPage, ids.managerA]);
  await sql("insert into public.knowledge_confirmations (page_id, profile_id, version) values ($1, $2, 1)", [ids.kPage, ids.employeeA]);
  ids.kDraft = await one("insert into public.knowledge_drafts (page_id, base_version, section_id, project_id, title, body, writer_id, status) values ($1, 1, $2, $3, 'Standups', 'At half ten', $4, 'submitted')", [ids.kPage, ids.kSection, ids.project, ids.employeeA]);
  ids.kOwnDraft = await one("insert into public.knowledge_drafts (section_id, project_id, title, body, writer_id) values ($1, $2, 'Retros', 'Fortnightly', $3)", [ids.kSection, ids.project, ids.employeeA]);
  ids.kQuestion = await one("insert into public.knowledge_questions (page_id, asker_id, body) values ($1, $2, 'Online too?')", [ids.kPage, ids.employeeA]);
  ids.kAnswer = await one("insert into public.knowledge_answers (question_id, author_id, body) values ($1, $2, 'Yes')", [ids.kQuestion, ids.managerA]);
  ids.toDo = await one("insert into public.to_dos (profile_id, title) values ($1, 'Print maps')", [ids.employeeA]);
  ids.workItem = await one(
    "insert into public.work_items (project_id, title, created_by, assignee_id, due_on) values ($1, 'Book the bus', $2, $3, current_date + 2)",
    [ids.project, ids.employeeA, ids.viewLeadA],
  );
  await sql("insert into public.work_item_events (item_id, actor_id, kind, state, assignee_id) values ($1, $2, 'created', 'open', $3)", [ids.workItem, ids.employeeA, ids.viewLeadA]);
  ids.blocker = await one("insert into public.blockers (project_id, raised_by, what, why) values ($1, $2, 'Projector', 'Broken')", [ids.project, ids.employeeA]);
  await sql("insert into public.blocker_events (blocker_id, actor_id, kind) values ($1, $2, 'raised')", [ids.blocker, ids.employeeA]);
  await sql("insert into public.catch_up_marks (profile_id) values ($1)", [ids.employeeA]);
  await sql("insert into public.attention_settings (profile_id) values ($1)", [ids.employeeA]);
  await sql("insert into public.read_markers (profile_id, kind, item_id) values ($1, 'work_item', $2)", [ids.employeeA, ids.workItem]);
  await sql("insert into public.dismissed_tips (profile_id, tip) values ($1, 'work')", [ids.employeeA]);
  await sql("insert into public.hidden_todos (profile_id, key, until) values ($1, 'blocker:' || $2, current_date + 1)", [ids.employeeA, ids.blocker]);
  ids.event = await one(
    "insert into public.events (profile_id, title, start_at, end_at) values ($1, 'Site visit', now() + interval '1 day', now() + interval '25 hours')",
    [ids.employeeA],
  );
  const asked = await apiClient(ids.pending).rpc("submit_employee_request", { p_full_name: "Joiner", p_project_id: ids.project });
  if (asked.error) throw asked.error;
  await sql("update public.profiles set request_notified_at = null where id = $1", [ids.pending]);
});
afterAll(() => db.end());

/** Runs one statement as the API would for this person, then undoes it. */
async function isAllowed(who: Who, [, statement, setup]: Check) {
  const client = await db.connect();
  const fill = (text: string) => text.replace(/(?<!:):([a-zA-Z]+)\b/g, (_, name: string) => `'${ids[name]}'::uuid`);
  try {
    await client.query("begin");
    if (setup) await client.query(fill(setup));
    await client.query("set local search_path = public");
    const claims = who === "signedOut" ? { role: "anon" } : { sub: ids[who], role: "authenticated" };
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await client.query(`set local role ${claims.role}`);
    const { rowCount, rows } = await client.query(fill(statement));
    return Boolean(rowCount) && rows[0]?.ok !== false && rows[0]?.ok !== null;
  } catch (error) {
    const code = (error as { code: string }).code;
    // 42501 is "not allowed". The others are the functions' own refusals, for someone or something not there.
    if (["42501", "P0002", "22023", "23503"].includes(code)) return false;
    throw error;
  } finally {
    await client.query("rollback");
    client.release();
  }
}

const who = async (check: Check) => {
  const allowed: Who[] = [];
  for (const person of everyone) if (await isAllowed(person, check)) allowed.push(person);
  return allowed;
};
const sorted = (list: Who[]) => everyone.filter((person) => list.includes(person));

describe("tables in project A", () => {
  it.each(Object.entries(tables).flatMap(([table, checks]) => Object.entries(checks).map(([action, check]) => ({ table, action, check }))))(
    "$action $table",
    async ({ check }) => expect(await who(check)).toEqual(sorted(check[0])),
  );
});

describe("functions on project A", () => {
  const checks = Object.entries(functions).flatMap(([name, list]) =>
    (Array.isArray(list[0]) && Array.isArray(list[0][0]) ? (list as Check[]) : [list as Check]).map((check) => ({ name, check })),
  );
  it.each(checks)("$name", async ({ check }) => expect(await who(check)).toEqual(sorted(check[0])));
});

describe("the lists above are complete", () => {
  it("every table, and every way to change one, is listed", async () => {
    const granted = await sql<{ name: string; action: string }>(
      `select c.relname as name, action from pg_class c cross join unnest(array['select', 'insert', 'update', 'delete']) as action
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
         and case when action = 'delete' then has_table_privilege('authenticated', c.oid, action)
           else has_any_column_privilege('authenticated', c.oid, action) end
       order by 1, 2`,
    );
    const listed = Object.entries(tables).flatMap(([name, checks]) => Object.keys(checks).map((action) => ({ name, action })));
    const order = (rows: { name: string; action: string }[]) => rows.map(({ name, action }) => `${name} ${action}`).toSorted();
    expect(order(granted)).toEqual(order(listed));
  });

  it("every function a person can call is listed", async () => {
    const callable = await sql<{ name: string }>(
      `select proname as name from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', oid, 'execute')`,
    );
    expect(callable.map(({ name }) => name).toSorted()).toEqual(Object.keys(functions).toSorted());
  });

  it("only questions about the person, or about what tech leads may not do, ask whether someone is an admin at all", async () => {
    const uses = await sql<{ name: string }>(
      `select policyname as name from pg_policies where coalesce(qual, '') || coalesce(with_check, '') like '%is_admin()%'
       union all
       select proname from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosrc like '%is_admin()%'`,
    );
    expect(uses.map(({ name }) => name).toSorted()).toEqual([
      "attention_counts", "attention_todo", "blocker", "can_decide_requests", "can_see_work_item", "is_member", "leaver_summary", "leaver_work",
      "managers read notes about people who left", "mark_as_left", "people manage their own email settings", "publishes_knowledge", "reopen_blocker",
      "resolve_blocker", "restore_leaver", "sees_projects", "send_feedback", "unlock_time",
    ]);
  });
});

describe("project access", () => {
  const superAdmin = () => apiClient(ids.superAdmin);
  const levelsOf = (id: string) => sql("select project_id, level::text from public.project_access where profile_id = $1", [id]);

  it("limits lists across projects to the allowed ones", async () => {
    const api = apiClient(ids.managerB);
    const overview = (await api.rpc("projects_overview")).data as { projects: { id: string }[]; employee_requests: number };
    expect(overview.projects.map(({ id }) => id)).toEqual([otherProject]);
    expect(overview.employee_requests).toBe(0);
    const grid = (await apiClient(ids.viewerA).rpc("weekly_report_grid")).data as { projects: { id: string }[] };
    expect(grid.projects.map(({ id }) => id)).toEqual([ids.project]);
    const report = (await api.rpc("attendance_report")).data as { projects: unknown[]; employees: unknown[] };
    expect(report).toMatchObject({ projects: [], employees: [] });
    expect((await api.from("projects").select("id")).data).toEqual([{ id: otherProject }]);
  });

  it("is written to the audit log when given, changed and removed", async () => {
    const admin = await createUserWithRole("admin");
    for (const p_level of ["view", "view", "manage", undefined] as const) {
      const { error } = await superAdmin().rpc("set_project_access", { p_profile_id: admin, p_project_id: ids.project, p_level });
      expect(error).toBeNull();
    }
    expect(await sql("select action, actor_id, related_id, before, after from public.audit_log where entity_id = $1 and action like 'access.%' order by id", [admin])).toMatchObject([
      { action: "access.granted", before: null, after: { level: "view" } },
      { action: "access.changed", before: { level: "view" }, after: { level: "manage" } },
      { action: "access.removed", before: { level: "manage" }, after: null },
    ].map((entry) => ({ ...entry, actor_id: ids.superAdmin, related_id: ids.project })));
  });

  it("goes when someone stops being an admin, and does not come back by itself", async () => {
    const admin = await createUserWithRole("admin");
    await giveAccess(admin, ids.project);
    await superAdmin().rpc("decide_access", { p_profile_id: admin, p_decision: "revoke" });
    expect(await levelsOf(admin)).toEqual([]);
    await superAdmin().rpc("decide_access", { p_profile_id: admin, p_decision: "restore" });
    expect(await roleOf(admin)).toBe("admin");
    expect((await apiClient(admin).from("projects").select("id")).data).toEqual([]);
  });

  it("cannot be given to anyone who is not an admin or on the project", async () => {
    for (const [id, projectId] of [[ids.pending, ids.project], [ids.employeeA, otherProject], [ids.superAdmin, ids.project]]) {
      const { error } = await superAdmin().rpc("set_project_access", { p_profile_id: id, p_project_id: projectId, p_level: "view" });
      expect(error?.code).toBe("22023");
    }
  });

  it("covers every active project at once, and not archived or later ones", async () => {
    const admin = await createUserWithRole("admin");
    const archived = await addProjectRow("Archived");
    await sql("update public.projects set archived = true where id = $1", [archived]);
    expect((await superAdmin().rpc("manage_all_projects", { p_profile_id: admin })).error).toBeNull();
    const later = await addProjectRow("Later");
    const given = (await levelsOf(admin)).map(({ project_id }) => project_id);
    expect(given).toContain(ids.project);
    expect(given).not.toContain(archived);
    expect(given).not.toContain(later);
  });

  it("keeps archiving with the super admin, even in a project someone manages", async () => {
    const archive = (id: string, archived: boolean) => apiClient(id).from("projects").update({ archived }).eq("id", ids.project).select("id");
    expect((await archive(ids.managerA, true)).error?.code).toBe("42501");
    expect((await archive(ids.superAdmin, true)).data).toHaveLength(1);
    expect((await archive(ids.managerA, false)).error?.code).toBe("42501");
    expect((await archive(ids.superAdmin, false)).data).toHaveLength(1);
  });

  it("approves people only between projects the admin manages", async () => {
    const approve = (id: string, projectId: string) =>
      apiClient(id).rpc("approve_employee_request", { p_profile_id: ids.pending, p_full_name: "Joiner", p_project_id: projectId });
    // Asked for A: A's manager cannot put them in B, and B's manager cannot take them.
    expect((await approve(ids.managerA, otherProject)).error?.code).toBe("42501");
    expect((await approve(ids.managerB, otherProject)).error?.code).toBe("42501");
    expect((await approve(ids.managerA, ids.project)).error).toBeNull();
  });
});
