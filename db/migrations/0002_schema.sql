-- The app's schema as supabase/migrations left it on 20270113090000_private_time.sql, from pg_dump.
-- Supabase's own default grants are left out: they gave signed-out visitors access to new tables.
set check_function_bodies = false;


CREATE SCHEMA private;

CREATE TYPE public.access_decision AS ENUM (
    'approve',
    'reject',
    'revoke',
    'restore'
);

CREATE TYPE public.access_level AS ENUM (
    'view',
    'manage'
);

CREATE TYPE public.activity_status AS ENUM (
    'collecting',
    'collected',
    'failed'
);

CREATE TYPE public.email_kind AS ENUM (
    'digest',
    'reminder',
    'submission'
);

CREATE TYPE public.email_status AS ENUM (
    'queued',
    'sending',
    'sent',
    'failed',
    'skipped'
);

CREATE TYPE public.employee_request_status AS ENUM (
    'open',
    'rejected'
);

CREATE TYPE public.employee_status AS ENUM (
    'active',
    'archived'
);

CREATE TYPE public.file_kind AS ENUM (
    'spec',
    'design',
    'meeting_notes',
    'data',
    'contract',
    'other'
);

CREATE TYPE public.meeting_status AS ENUM (
    'held',
    'cancelled'
);

CREATE TYPE public.report_status AS ENUM (
    'draft',
    'submitted',
    'reopened'
);

CREATE TYPE public.sharing_level AS ENUM (
    'private',
    'team',
    'people',
    'everyone'
);

CREATE TYPE public.user_role AS ENUM (
    'super_admin',
    'admin',
    'pending',
    'rejected',
    'revoked',
    'employee'
);

CREATE TABLE public.manager_invites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    full_name text NOT NULL,
    invited_by uuid,
    invited_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
    used_at timestamp with time zone,
    used_by uuid,
    revoked_at timestamp with time zone,
    CONSTRAINT manager_invites_check CHECK (((used_at IS NULL) OR (revoked_at IS NULL))),
    CONSTRAINT manager_invites_email_check CHECK (((email = lower(btrim(email))) AND (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text) AND (char_length(email) <= 254))),
    CONSTRAINT manager_invites_full_name_check CHECK ((((char_length(full_name) >= 1) AND (char_length(full_name) <= 120)) AND (full_name = btrim(full_name))))
);

CREATE FUNCTION private.accept_manager_invite(p_invite public.manager_invites, p_profile_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.profiles set role = 'admin', decided_by = p_invite.invited_by, decided_at = now(),
    full_name = coalesce(full_name, p_invite.full_name)
  where id = p_profile_id;
  insert into public.project_access (profile_id, project_id, level, granted_by)
  select p_profile_id, a.project_id, a.level, p_invite.invited_by
  from public.manager_invite_access a join public.projects p on p.id = a.project_id and not p.archived
  where a.invite_id = p_invite.id
  on conflict (profile_id, project_id) do update set level = excluded.level, granted_by = excluded.granted_by, granted_at = now();
  update public.manager_invites set used_at = now(), used_by = p_profile_id where id = p_invite.id;
  perform private.write_audit('manager_invite.used', 'manager_invite', p_invite.id, p_profile_id, null,
    jsonb_build_object('email', p_invite.email, 'access', private.invite_access(p_invite.id)));
end
$$;

CREATE TABLE public.knowledge_pages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    section_id uuid NOT NULL,
    project_id uuid,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    rules_version integer DEFAULT 1 NOT NULL,
    emailed_rules_version integer DEFAULT 0 NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    required text,
    required_project_id uuid,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT knowledge_pages_body_check CHECK ((char_length(body) <= 100000)),
    CONSTRAINT knowledge_pages_check CHECK (((required = 'project'::text) = (required_project_id IS NOT NULL))),
    CONSTRAINT knowledge_pages_check1 CHECK (((project_id IS NULL) OR (required_project_id IS NULL) OR (required_project_id = project_id))),
    CONSTRAINT knowledge_pages_required_check CHECK ((required = ANY (ARRAY['everyone'::text, 'project'::text]))),
    CONSTRAINT knowledge_pages_title_check CHECK (((btrim(title) <> ''::text) AND (char_length(title) <= 150)))
);

CREATE FUNCTION private.add_knowledge_version(p public.knowledge_pages, p_title text, p_body text, p_change text, p_note text, p_author uuid, p_restored_from integer DEFAULT NULL::integer, p_suggestion uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  new_number integer := p.version + 1;
begin
  if p_change not in ('small_fix', 'rules_changed') then
    raise exception 'Choose small fix or changed the rules' using errcode = '22023';
  end if;
  insert into public.knowledge_versions (page_id, number, title, body, change, note, restored_from, suggestion_id, author_id, published_by)
  values (p.id, new_number, btrim(p_title), p_body, p_change, nullif(btrim(p_note), ''), p_restored_from, p_suggestion, p_author, auth.uid());
  update public.knowledge_pages set title = btrim(p_title), body = p_body, version = new_number,
    rules_version = case when p_change = 'rules_changed' then new_number else rules_version end,
    updated_by = p_author, updated_at = now()
  where id = p.id;
  return new_number;
end
$$;

CREATE FUNCTION private.add_working_days(p_from date, p_days integer) RETURNS date
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  day date := p_from;
  left_to_add integer := p_days;
begin
  while left_to_add > 0 loop
    day := day + 1;
    if extract(isodow from day) < 6 then
      left_to_add := left_to_add - 1;
    end if;
  end loop;
  return day;
end
$$;

CREATE TABLE public.work_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title text NOT NULL,
    details text,
    created_by uuid NOT NULL,
    assignee_id uuid NOT NULL,
    due_on date NOT NULL,
    state text DEFAULT 'open'::text NOT NULL,
    decline_reason text,
    blocker_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT work_items_closed_check CHECK (((state = ANY (ARRAY['done'::text, 'declined'::text, 'cancelled'::text])) = (closed_at IS NOT NULL))),
    CONSTRAINT work_items_decline_reason_check CHECK (((char_length(decline_reason) >= 1) AND (char_length(decline_reason) <= 2000))),
    CONSTRAINT work_items_declined_check CHECK (((state = 'declined'::text) = (decline_reason IS NOT NULL))),
    CONSTRAINT work_items_details_check CHECK (((char_length(details) >= 1) AND (char_length(details) <= 4000))),
    CONSTRAINT work_items_state_check CHECK ((state = ANY (ARRAY['open'::text, 'in_progress'::text, 'done'::text, 'declined'::text, 'cancelled'::text]))),
    CONSTRAINT work_items_title_check CHECK (((title = btrim(title)) AND ((char_length(title) >= 1) AND (char_length(title) <= 200))))
);

CREATE FUNCTION private.after_work_state(p_item public.work_items, p_state text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_item.blocker_id is null then
    return;
  end if;
  if p_state = 'done' then
    update public.blockers set resolved_at = now(), resolved_by = auth.uid(), resolution_note = 'Resolved by finishing ' || p_item.title
    where id = p_item.blocker_id and resolved_at is null;
    if found then
      perform private.blocker_event(p_item.blocker_id, 'resolved', 'Resolved by finishing the linked work item', p_item.id);
    end if;
  elsif p_state in ('declined', 'cancelled') then
    update public.blockers set taken_by = null, taken_at = null
    where id = p_item.blocker_id and resolved_at is null and taken_by = p_item.assignee_id;
    if found then
      perform private.blocker_event(p_item.blocker_id, 'released', null, p_item.id);
    end if;
  end if;
end
$$;

CREATE FUNCTION private.answer_problem(p_profile_id uuid, p_employee_id uuid, p_project_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when private.project_level(p_profile_id, p_project_id) is distinct from 'manage' then 'access'
    when not exists (select 1 from public.employees e where e.id = p_employee_id and e.project_id = p_project_id
      and e.status = 'active' and e.email is not null) then 'person' end
$$;

CREATE FUNCTION private.attendance_percent(p_attended bigint, p_expected bigint) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select round(100.0 * p_attended / nullif(p_expected, 0), 1) $$;

CREATE FUNCTION private.attendance_report(p_project_id uuid DEFAULT NULL::uuid, p_period text DEFAULT 'all'::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_employee_id uuid DEFAULT NULL::uuid, p_include_notes boolean DEFAULT false, p_viewer_only boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with scope as (
    select p.id, p.name, p.timezone, p.archived, p.low_attendance_threshold as threshold, today, period.*
    from public.projects p
    cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
    cross join lateral private.report_period(p_period, p_from, p_to, today, p.start_date) as period
    where (p_project_id is null or p.id = p_project_id) and (not p_viewer_only or private.can_view_project(p.id))
      -- For one person and no project: every project they have been on.
      and (p_project_id is not null or p_employee_id is null or p.id in (
        select e.project_id from public.employees e where e.id in (select private.records_of(p_employee_id))))
  ),
  held as (
    select m.id, m.project_id, m.meeting_date, m.start_time, m.name, m.notes, s.name as project_name, s.timezone,
      row_number() over (order by m.meeting_date, m.start_time, s.name, m.id) as position
    from scope s
    join public.meetings m on m.project_id = s.id
    where m.status = 'held' and m.meeting_date <= s.today
      and (s.from_date is null or m.meeting_date >= s.from_date)
      and (s.to_date is null or m.meeting_date <= s.to_date)
  ),
  -- One row for each employee expected at each meeting.
  expected as (
    select h.position, h.meeting_date, e.id as employee, a.employee_id is not null as attended
    from held h
    join public.employees e on e.project_id = h.project_id and (p_employee_id is null or e.id = p_employee_id
      or (p_project_id is null and e.id in (select private.records_of(p_employee_id))))
    left join public.attendance a on a.meeting_id = h.id and a.employee_id = e.id
    where a.employee_id is not null
      or private.was_active_on(e.start_date, e.archived_at, h.meeting_date, h.timezone)
  ),
  meeting_totals as (
    select h.*, count(x.employee) as expected, count(*) filter (where x.attended) as attended
    from held h left join expected x on x.position = h.position
    group by h.id, h.project_id, h.meeting_date, h.start_time, h.name, h.notes, h.project_name, h.timezone, h.position
  ),
  -- Scheduled dates up to today. Today counts once its meeting is started or cancelled.
  slots as (
    select s.id as project_id, s.name as project_name, s.timezone, d.day, d.start_time, d.status, m.cancel_reason
    from scope s
    cross join lateral private.schedule_days(s.id, s.from_date, least(s.to_date, s.today), s.today) as d
    left join public.meetings m on m.id = d.meeting_id
    where d.status <> 'not_started' and p_employee_id is null
  ),
  facts as (
    select project_id, project_name, meeting_date as day, 'meeting' as kind, expected, attended from meeting_totals
    union all
    select project_id, project_name, day, status, null, null from slots
  ),
  -- The same figures for each week, month and project, and for everything.
  tallies as (
    select unit, key, count(*) filter (where kind <> 'meeting') as scheduled,
      count(*) filter (where kind = 'meeting') as held,
      count(*) filter (where kind = 'cancelled') as cancelled,
      count(*) filter (where kind = 'not_recorded') as not_recorded,
      coalesce(sum(expected), 0)::bigint as expected, coalesce(sum(attended), 0)::bigint as attended,
      round(avg(attended), 1) as average_attended
    from facts cross join lateral (values
      ('week', date_trunc('week', day::timestamp)::date::text),
      ('month', date_trunc('month', day::timestamp)::date::text),
      ('project', project_id::text),
      ('all', '')) as units (unit, key)
    group by unit, key
  ),
  tally_lists as (
    select unit, jsonb_agg(jsonb_build_object(
      'key', key, 'project_name', s.name, 'scheduled', scheduled, 'held', held, 'cancelled', cancelled,
      'not_recorded', not_recorded, 'expected', expected, 'attended', attended,
      'average_attended', average_attended, 'percent', private.attendance_percent(attended, expected)
    ) order by s.name, key) as list
    from tallies left join scope s on unit = 'project' and s.id::text = key
    group by unit
  ),
  employee_totals as (
    select employee, count(*) as expected, count(*) filter (where attended) as attended,
      -- Positions in the list of meetings, for the register.
      coalesce(jsonb_agg(position order by position) filter (where attended), '[]'::jsonb) as attended_at,
      coalesce(jsonb_agg(position order by position) filter (where not attended), '[]'::jsonb) as missed_at
    from expected group by employee
  ),
  employee_rows as (
    select e.id, e.full_name, case when private.is_guest_project(s.id) then null else e.employee_id end as employee_id, e.status, e.moved_to, s.name as project_name, s.threshold,
      coalesce(t.expected, 0) as expected, coalesce(t.attended, 0) as attended,
      private.attendance_percent(t.attended, t.expected) as percent,
      coalesce(t.attended_at, '[]'::jsonb) as attended_at, coalesce(t.missed_at, '[]'::jsonb) as missed_at
    from scope s
    join public.employees e on e.project_id = s.id and (p_employee_id is null or e.id = p_employee_id
      or (p_project_id is null and e.id in (select private.records_of(p_employee_id))))
    left join employee_totals t on t.employee = e.id
    -- Archived people and projects appear only in periods that count for them.
    where t.expected > 0 or p_employee_id is not null
      or (e.status = 'active' and (not s.archived or p_project_id is not null))
  )
  select jsonb_build_object(
    'project', (select jsonb_build_object('id', id, 'name', name, 'timezone', timezone, 'threshold', threshold)
      from scope where p_project_id is not null),
    'from', (select min(from_date) from scope where p_project_id is not null or p_period <> 'project-start'),
    'to', (select max(to_date) from scope),
    'figures', coalesce((select list -> 0 from tally_lists where unit = 'all'), jsonb_build_object(
        'scheduled', 0, 'held', 0, 'cancelled', 0, 'not_recorded', 0, 'expected', 0, 'attended', 0,
        'average_attended', null, 'percent', null))
      || jsonb_build_object('low', (select count(*) from employee_rows where percent < threshold)),
    'meetings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'project_name', project_name, 'timezone', timezone, 'meeting_date', meeting_date,
        'start_time', to_char(start_time, 'HH24:MI'), 'name', name, 'expected', expected, 'attended', attended,
        'percent', private.attendance_percent(attended, expected),
        'notes', case when p_include_notes then notes end) order by position)
      from meeting_totals), '[]'::jsonb),
    'gaps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'project_name', project_name, 'timezone', timezone, 'meeting_date', day, 'start_time', to_char(start_time, 'HH24:MI'),
        'status', status, 'cancel_reason', cancel_reason) order by day, start_time, project_name)
      from slots where status <> 'held'), '[]'::jsonb),
    'weeks', coalesce((select list from tally_lists where unit = 'week'), '[]'::jsonb),
    'months', coalesce((select list from tally_lists where unit = 'month'), '[]'::jsonb),
    'projects', coalesce((select list from tally_lists where unit = 'project'), '[]'::jsonb),
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'full_name', full_name, 'employee_id', employee_id, 'project_name', project_name,
        'archived', status = 'archived', 'moved', moved_to is not null, 'expected', expected, 'attended', attended, 'missed', expected - attended,
        'percent', percent, 'low', coalesce(percent < threshold, false), 'threshold', threshold,
        'attended_at', attended_at, 'missed_at', missed_at))
      from employee_rows), '[]'::jsonb))
  where (p_project_id is null or exists (select 1 from scope))
$$;

CREATE FUNCTION private.attention_counts(p_since timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := auth.uid();
  my_employee uuid := private.my_employee_id();
begin
  return jsonb_build_object(
    'reviews', (
      select count(*) from public.review_requests r
      where my_employee is not null and r.reviewer_id = my_employee and r.cancelled_at is null and r.requested_at > p_since
        and private.is_unread('review_request', r.id, p_since)),
    'work', (
      select count(*) from public.work_items w
      where (w.assignee_id = me or w.created_by = me or w.id in (select x.id from private.escalated_to_me() x))
        and w.updated_at > p_since and private.can_see_work_item(w) and private.is_unread('work_item', w.id, p_since))
      + (
      select count(*) from public.blockers b
      where private.works_on(b.project_id) and coalesce(b.resolved_at, b.taken_at, b.created_at) > p_since
        and private.is_unread('blocker', b.id, p_since)),
    'feedback', (
      select count(*) from public.feedback f
      where f.sender_id = me and f.updated_at > p_since and private.is_unread('feedback', f.id, p_since)),
    'inbox', case when private.is_super_admin() then (
      select count(*) from public.feedback f
      where f.sender_id is distinct from me and f.updated_at > p_since and private.is_unread('feedback', f.id, p_since)) else 0 end,
    'knowledge', (
      select count(*) from public.knowledge_pages p
      where not p.archived and p.updated_at > p_since and private.sees_knowledge_page(p.id)
        and private.is_unread('knowledge_page', p.id, p_since))
      + (
      select count(*) from public.knowledge_drafts d
      where d.updated_at > p_since and (d.writer_id = me or (d.status = 'submitted' and private.publishes_knowledge(d.project_id)))
        and private.is_unread('knowledge_draft', d.id, p_since)),
    'reports', (
      select count(*) from public.weekly_reports r
      where r.status = 'submitted' and r.submitted_at > p_since and private.is_shared_with_me(r.employee_id)
        and private.is_unread('weekly_report', r.id, p_since)),
    'email', case when private.is_admin() then (
      select count(*) from public.email_conversations c
      where c.last_activity_at > p_since and private.can_manage_project(c.project_id)
        and private.is_unread('email_conversation', c.id, p_since)) else 0 end);
end
$$;

CREATE FUNCTION private.attention_news(p_since timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := auth.uid();
  my_employee uuid := private.my_employee_id();
begin
  return coalesce((
    select jsonb_agg(n order by (n ->> 'at') desc) from (
      -- Asked for a review.
      select jsonb_build_object('key', 'review_request:' || r.id, 'kind', 'review_request', 'id', r.id, 'title', pr.title,
        'detail', 'asked you to review a pull request', 'by', e.full_name, 'href', '/my/reviews', 'at', r.requested_at) n
      from public.review_requests r
      join public.pull_requests pr on pr.id = r.pull_request_id
      left join public.employees e on e.id = r.requester_id
      where my_employee is not null and r.reviewer_id = my_employee and r.cancelled_at is null
        and r.requested_at > p_since and private.is_unread('review_request', r.id, p_since)
      union all
      -- Work items: assigned to the viewer, a reply or a state change, or escalated (for the person who asked).
      select jsonb_build_object('key', 'work_item:' || w.id, 'kind', 'work_item', 'id', w.id, 'title', w.title,
        'detail', case ev.kind
          when 'created' then 'asked you for something'
          when 'reassigned' then case when w.assignee_id = me then 'assigned it to you' else 'reassigned it' end
          when 'update' then 'added an update'
          when 'state' then 'changed it to ' || replace(ev.state, '_', ' ')
          when 'cancelled' then 'cancelled it'
          when 'escalated' then 'It is overdue and was escalated to managers'
          when 'returned' then 'It came back to you because the person asked has left'
          else 'changed it' end,
        'by', case when ev.actor_id is null then null else private.person_name(ev.actor_id) end,
        'href', '/work/' || w.id, 'at', ev.created_at) n
      from public.work_items w
      cross join lateral (
        select e.kind, e.state, e.actor_id, e.created_at from public.work_item_events e
        where e.item_id = w.id and e.actor_id is distinct from me
          and (e.kind <> 'escalated' or w.created_by = me)
        order by e.created_at desc limit 1) ev
      where (w.assignee_id = me or w.created_by = me) and ev.created_at > p_since
        and private.can_see_work_item(w) and private.is_unread('work_item', w.id, p_since)
      union all
      -- The viewer's blocker resolved by someone else.
      select jsonb_build_object('key', 'blocker:' || b.id, 'kind', 'blocker', 'id', b.id, 'title', b.what,
        'detail', 'resolved your blocker', 'by', private.person_name(b.resolved_by), 'href', '/work/blockers/' || b.id,
        'at', b.resolved_at) n
      from public.blockers b
      where b.raised_by = me and b.resolved_at > p_since and b.resolved_by is distinct from me
        and private.is_unread('blocker', b.id, p_since)
      union all
      -- A reply or status change on the viewer's feedback.
      select jsonb_build_object('key', 'feedback:' || f.id, 'kind', 'feedback', 'id', f.id, 'title', f.title,
        'detail', case ev.kind when 'reply' then 'replied to your feedback' else 'set your feedback to ' || replace(ev.status, '_', ' ') end,
        'by', private.person_name(ev.actor_id), 'href', '/feedback/' || f.id, 'at', ev.created_at) n
      from public.feedback f
      cross join lateral (
        select e.kind, e.status, e.actor_id, e.created_at from public.feedback_events e
        where e.feedback_id = f.id and e.actor_id is distinct from me order by e.created_at desc limit 1) ev
      where f.sender_id = me and ev.created_at > p_since and private.is_unread('feedback', f.id, p_since)
      union all
      -- The viewer's Knowledge suggestion published, sent back or declined.
      select jsonb_build_object('key', 'knowledge_draft:' || d.id, 'kind', 'knowledge_draft', 'id', d.id, 'title', d.title,
        'detail', case d.status when 'published' then 'published your draft' when 'declined' then 'declined your draft'
          else 'asked for changes to your draft' end,
        'by', private.person_name(d.reviewed_by), 'href', '/knowledge/drafts/' || d.id, 'at', d.reviewed_at) n
      from public.knowledge_drafts d
      where d.writer_id = me and d.status in ('published', 'declined', 'changes_requested') and d.reviewed_at > p_since
        and private.is_unread('knowledge_draft', d.id, p_since)
      union all
      -- A new or changed required page for the viewer.
      select jsonb_build_object('key', 'knowledge_page:' || p.id, 'kind', 'knowledge_page', 'id', p.id, 'title', p.title,
        'detail', case when v.change = 'rules_changed' then 'changed the rules on a required page' else 'published a required page' end,
        'by', private.person_name(coalesce(v.published_by, v.author_id)), 'href', '/knowledge/' || p.id, 'at', v.created_at) n
      from public.knowledge_pages p
      cross join lateral (
        select x.change, x.published_by, x.author_id, x.created_at from public.knowledge_versions x
        where x.page_id = p.id and x.change in ('created', 'rules_changed') order by x.number desc limit 1) v
      where p.required is not null and not p.archived and v.created_at > p_since
        and coalesce(v.published_by, v.author_id) is distinct from me
        and private.sees_knowledge_page(p.id)
        and exists (select 1 from private.knowledge_audience(p) a where a.profile_id = me)
        and private.is_unread('knowledge_page', p.id, p_since)
      limit 50
    ) news), '[]');
end
$$;

CREATE FUNCTION private.attention_todo(p_github boolean) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := auth.uid();
  my_employee uuid := private.my_employee_id();
  my_project uuid := private.my_project_id();
  today date := (now() at time zone private.zone_of(auth.uid()))::date;
  entries jsonb := '[]';
begin
  -- Pull requests waiting for the viewer's review.
  if my_project is not null then
    entries := entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', 'review_request:' || r.id, 'kind', 'review', 'title', pr.title,
        'detail', 'Waiting for your review since ' || to_char(w.since at time zone private.zone_of(me), 'FMDD Mon'),
        'href', '/my/reviews', 'at', w.since, 'overdue', false, 'hideable', true) order by w.since)
      from private.waiting_requests(my_project) w
      join public.pull_requests pr on pr.id = w.pull_request_id
      join lateral (
        select q.id from public.review_requests q
        where q.pull_request_id = w.pull_request_id and q.reviewer_id = w.reviewer_id and q.cancelled_at is null
        order by q.requested_at desc limit 1) r on true
      where w.reviewer_id = my_employee), '[]');
  end if;

  -- Open work items assigned to the viewer, overdue ones first.
  entries := entries || coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', 'work_item:' || w.id, 'kind', 'work_item', 'title', w.title,
      'detail', case when w.due_on < private.project_today(w.project_id)
        then 'Overdue by ' || (private.project_today(w.project_id) - w.due_on) || case when private.project_today(w.project_id) - w.due_on = 1 then ' day' else ' days' end
        else 'Due ' || to_char(w.due_on, 'FMDD Mon') end,
      'href', '/work/' || w.id, 'at', w.created_at,
      'overdue', w.due_on < private.project_today(w.project_id),
      'days', greatest(private.project_today(w.project_id) - w.due_on, 0),
      'hideable', w.due_on >= private.project_today(w.project_id))
      order by w.due_on < private.project_today(w.project_id) desc, w.due_on, w.created_at)
    from public.work_items w
    where w.assignee_id = me and w.state in ('open', 'in_progress') and private.can_see_work_item(w)), '[]');

  -- The viewer's weekly report, when due or overdue.
  if my_employee is not null then
    entries := entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', 'weekly_report:' || coalesce(k.report_id, gen_random_uuid()) , 'kind', 'weekly_report',
        'title', 'Weekly report for the week of ' || to_char(k.week_start, 'FMDD Mon'),
        'detail', case when k.status = 'missing' then 'Overdue since ' || to_char(k.due_on, 'FMDD Mon') else 'Due ' || to_char(k.due_on, 'FMDD Mon') end,
        'href', '/my/reports/' || k.week_start, 'at', k.due_on,
        'overdue', k.status = 'missing', 'days', greatest(today - k.due_on, 0), 'hideable', k.status <> 'missing')
        order by k.week_start)
      from private.my_weeks() k
      where k.status in ('due', 'draft', 'missing') and k.week_start <= today), '[]');
  end if;

  -- Required pages the viewer hasn't confirmed. These can't be hidden.
  entries := entries || coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', 'knowledge_page:' || p.id, 'kind', 'knowledge_page', 'title', p.title, 'detail', 'Required reading',
      'href', '/knowledge/' || p.id, 'at', p.updated_at, 'overdue', false, 'hideable', false) order by p.updated_at)
    from public.knowledge_pages p
    where p.required is not null and not p.archived and private.sees_knowledge_page(p.id)
      and exists (select 1 from private.knowledge_audience(p) a where a.profile_id = me)
      and private.knowledge_confirmed(p, me) is null), '[]');

  -- GitHub not connected, when the viewer's project has repositories.
  if p_github and my_employee is not null and private.github_id_of(my_employee) is null
     and exists (select 1 from public.project_repositories r where r.project_id = my_project) then
    entries := entries || jsonb_build_array(jsonb_build_object(
      'key', 'github:' || my_employee, 'kind', 'github', 'title', 'Connect your GitHub account',
      'detail', 'Until then, your work doesn''t show in reviews or weekly reports.',
      'href', '/my/reviews', 'at', null, 'overdue', false, 'hideable', true));
  end if;

  -- Blockers the viewer is on that are still open.
  entries := entries || coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', 'blocker:' || b.id, 'kind', 'blocker', 'title', b.what, 'detail', 'You''re on it',
      'href', '/work/blockers/' || b.id, 'at', b.taken_at, 'overdue', false, 'hideable', true) order by b.taken_at)
    from public.blockers b
    where b.taken_by = me and b.resolved_at is null and private.works_on(b.project_id)), '[]');

  if private.is_admin() then
    -- People waiting for approval.
    entries := entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', 'approval:' || r.profile_id, 'kind', 'approval', 'title', r.full_name, 'detail', 'Waiting for approval',
        'href', '/managers/requests', 'at', r.created_at, 'overdue', false, 'hideable', true) order by r.created_at)
      from public.employee_requests r
      where r.status = 'open' and private.can_decide_requests(r.project_id)), '[]');
    if private.is_super_admin() then
      entries := entries || coalesce((
        select jsonb_agg(jsonb_build_object(
          'key', 'approval:' || p.id, 'kind', 'approval', 'title', coalesce(p.full_name, 'Someone'),
          'detail', 'Asked for manager access', 'href', '/managers', 'at', p.created_at, 'overdue', false, 'hideable', true)
          order by p.created_at)
        from public.profiles p
        where p.role = 'pending' and p.full_name is not null
          and not exists (select 1 from public.employee_requests r where r.profile_id = p.id and r.status = 'open')), '[]');
    end if;

    -- Escalated items in the viewer's projects. Overdue, so never hidden.
    entries := entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', 'escalated:' || w.id, 'kind', 'escalated', 'title', w.title,
        'detail', 'Escalated: overdue by ' || (private.project_today(w.project_id) - w.due_on)
          || case when private.project_today(w.project_id) - w.due_on = 1 then ' day' else ' days' end,
        'href', '/work/' || w.id, 'at', w.due_on, 'overdue', true,
        'days', private.project_today(w.project_id) - w.due_on, 'hideable', false) order by w.due_on)
      from private.escalated_to_me() w
      where w.assignee_id is distinct from me), '[]');

    -- People on the viewer's projects who haven't connected GitHub.
    if p_github then
      entries := entries || coalesce((
        select jsonb_agg(jsonb_build_object(
          'key', 'github_team:' || p.id, 'kind', 'github_team', 'title', p.name,
          'detail', n || case when n = 1 then ' person hasn''t connected GitHub' else ' people haven''t connected GitHub' end,
          'href', '/projects/' || p.id || '/reviews', 'at', null, 'overdue', false, 'hideable', true) order by p.name)
        from public.projects p
        cross join lateral (
          select count(*)::int n from public.employees e
          where e.project_id = p.id and private.is_on_project_today(e) and private.github_id_of(e.id) is null) c
        where not p.archived and private.can_view_project(p.id) and c.n > 0
          and exists (select 1 from public.project_repositories r where r.project_id = p.id)), '[]');
    end if;
  end if;

  -- Knowledge suggestions waiting for the viewer's review.
  entries := entries || coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', 'knowledge_draft:' || d.id, 'kind', 'knowledge_draft', 'title', d.title,
      'detail', case when d.page_id is null then 'New page to review' else 'Suggested edit to review' end,
      'href', '/knowledge/drafts/' || d.id, 'at', d.updated_at, 'overdue', false, 'hideable', true) order by d.updated_at)
    from public.knowledge_drafts d
    where d.status = 'submitted' and d.writer_id is distinct from me and private.publishes_knowledge(d.project_id)), '[]');

  -- New feedback, for the Owner.
  if private.is_super_admin() then
    entries := entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', 'feedback:' || f.id, 'kind', 'feedback', 'title', f.title, 'detail', 'New feedback',
        'href', '/feedback/' || f.id, 'at', f.created_at, 'overdue', false, 'hideable', true) order by f.created_at)
      from public.feedback f where f.status = 'new'), '[]');
  end if;

  -- Leave out what the viewer hid until a later day. Overdue entries and required reading are never hidden.
  return coalesce((
    select jsonb_agg(e)
    from jsonb_array_elements(entries) e
    where not ((e ->> 'hideable')::boolean and exists (
      select 1 from public.hidden_todos h where h.profile_id = me and h.key = e ->> 'key' and h.until > today))), '[]');
end
$$;

CREATE FUNCTION private.audit_access() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.write_audit(
    case tg_op when 'INSERT' then 'access.granted' when 'UPDATE' then 'access.changed' else 'access.removed' end,
    'profile', coalesce(new.profile_id, old.profile_id), coalesce(new.project_id, old.project_id),
    case when tg_op <> 'INSERT' then jsonb_build_object('level', old.level) end,
    case when tg_op <> 'DELETE' then jsonb_build_object('level', new.level) end);
  return null;
end
$$;

CREATE FUNCTION private.audit_attendance() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('attendance.marked', 'attendance', new.employee_id, new.meeting_id, null, null);
  elsif exists (select 1 from public.employees where id = old.employee_id)
    and exists (select 1 from public.meetings where id = old.meeting_id) then
    -- Attendance removed along with its employee or meeting is covered by that
    -- deletion's own entry.
    perform private.write_audit('attendance.cleared', 'attendance', old.employee_id, old.meeting_id, null, null);
  end if;
  return null;
end
$$;

CREATE FUNCTION private.audit_employee() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- A move has an entry of its own.
  if tg_op <> 'DELETE' and (new.moved_to is not null or (tg_op = 'INSERT'
    and exists (select 1 from public.employees where moved_to = new.id))) then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.write_audit('employee.created', 'employee', new.id, new.project_id, null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    perform private.write_audit(
      case
        when old.status = 'active' and new.status = 'archived' then 'employee.archived'
        when old.status = 'archived' and new.status = 'active' then 'employee.restored'
        else 'employee.edited'
      end,
      'employee', new.id, new.project_id, to_jsonb(old), to_jsonb(new));
  else
    -- Permanent deletion also removes the employee's details from older
    -- entries. The action, ids, actor and time stay.
    update public.audit_log set before = null, after = null
      where entity in ('employee', 'attendance') and entity_id = old.id;
    perform private.write_audit('employee.deleted', 'employee', old.id, old.project_id, null, null);
  end if;
  return null;
end
$$;

CREATE FUNCTION private.audit_meeting_delete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.write_audit('meeting.deleted', 'meeting', old.id, old.project_id,
    private.meeting_details(old) || jsonb_build_object('attended',
      (select count(*) from public.attendance a where a.meeting_id = old.id)),
    null);
  return old;
end
$$;

CREATE FUNCTION private.audit_meeting_edit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('meeting.cancelled', 'meeting', new.id, new.project_id, null, private.meeting_details(new));
    return null;
  end if;
  if (old.name, old.meeting_date, old.start_time, old.status)
    is distinct from (new.name, new.meeting_date, new.start_time, new.status) then
    perform private.write_audit('meeting.edited', 'meeting', new.id, new.project_id,
      private.meeting_details(old), private.meeting_details(new));
  end if;
  -- Notes save themselves while someone types. One entry for each admin every
  -- ten minutes says who and when without flooding the log.
  if old.notes is distinct from new.notes and not exists (
    select 1 from public.audit_log l
    where l.entity = 'meeting' and l.entity_id = new.id and l.action = 'meeting.notes_edited'
      and l.actor_id is not distinct from auth.uid() and l.created_at > now() - interval '10 minutes'
  ) then
    perform private.write_audit('meeting.notes_edited', 'meeting', new.id, new.project_id, null, null);
  end if;
  return null;
end
$$;

CREATE FUNCTION private.audit_profile_role() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.write_audit(
    case
      when new.role = 'rejected' then 'admin.rejected'
      when new.role = 'revoked' then 'admin.revoked'
      when new.role = 'admin' and old.role = 'revoked' then 'admin.restored'
      when new.role = 'admin' then 'admin.approved'
      else 'admin.role_changed'
    end,
    'profile', new.id, null,
    jsonb_build_object('role', old.role), jsonb_build_object('role', new.role));
  return null;
end
$$;

CREATE FUNCTION private.audit_repository() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('repository.added', 'project', new.project_id, new.project_id, null,
      jsonb_build_object('full_name', new.full_name));
  else
    perform private.write_audit('repository.removed', 'project', old.project_id, old.project_id,
      jsonb_build_object('full_name', old.full_name), null);
  end if;
  return null;
end
$$;

CREATE TABLE public.time_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    shift_id uuid NOT NULL,
    kind text NOT NULL,
    project_id uuid,
    label_id uuid,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    note text,
    manual boolean DEFAULT false NOT NULL,
    edited_at timestamp with time zone,
    unlocked_until timestamp with time zone,
    sharing public.sharing_level,
    shared_with uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT time_entries_check CHECK ((ended_at > started_at)),
    CONSTRAINT time_entries_kind_check CHECK ((kind = ANY (ARRAY['work'::text, 'break'::text]))),
    CONSTRAINT time_entries_note_check CHECK (((char_length(note) >= 1) AND (char_length(note) <= 500))),
    CONSTRAINT time_entries_people_check CHECK (((cardinality(shared_with) <= 50) AND ((NOT (sharing IS DISTINCT FROM 'people'::public.sharing_level)) = (cardinality(shared_with) > 0)))),
    CONSTRAINT time_entries_target_check CHECK ((num_nonnulls(project_id, label_id) =
CASE kind
    WHEN 'work'::text THEN 1
    ELSE 0
END))
);

CREATE FUNCTION private.audit_time(p_action text, p_before public.time_entries, p_after public.time_entries) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  -- That someone changed their own time is kept; when, and on which project, is theirs alone.
  select private.write_audit(p_action, 'time', coalesce(p_after.id, p_before.id), null, null, null)
$$;

CREATE FUNCTION private.blocker_event(p_blocker_id uuid, p_kind text, p_note text, p_item_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.blocker_events (blocker_id, actor_id, kind, note, item_id)
  values (p_blocker_id, auth.uid(), p_kind, nullif(btrim(p_note), ''), p_item_id)
$$;

CREATE TABLE public.blockers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    raised_by uuid NOT NULL,
    what text NOT NULL,
    why text NOT NULL,
    unblocker_id uuid,
    blocked_item_id uuid,
    taken_by uuid,
    taken_at timestamp with time zone,
    resolved_at timestamp with time zone,
    resolved_by uuid,
    resolution_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT blockers_resolution_note_check CHECK (((char_length(resolution_note) >= 1) AND (char_length(resolution_note) <= 2000))),
    CONSTRAINT blockers_resolved_check CHECK (((resolved_at IS NULL) = (resolved_by IS NULL))),
    CONSTRAINT blockers_taken_check CHECK (((taken_by IS NULL) = (taken_at IS NULL))),
    CONSTRAINT blockers_what_check CHECK (((what = btrim(what)) AND ((char_length(what) >= 1) AND (char_length(what) <= 200)))),
    CONSTRAINT blockers_why_check CHECK (((why = btrim(why)) AND ((char_length(why) >= 1) AND (char_length(why) <= 2000))))
);

CREATE FUNCTION private.blocker_json(p_blocker public.blockers) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'id', p_blocker.id,
    'project_id', p_blocker.project_id,
    'project', p.name,
    'what', p_blocker.what,
    'why', p_blocker.why,
    'raised_by', p_blocker.raised_by,
    'raiser', private.person_name(p_blocker.raised_by),
    'unblocker_id', p_blocker.unblocker_id,
    'unblocker', private.person_name(p_blocker.unblocker_id),
    'blocked_item_id', p_blocker.blocked_item_id,
    'blocked_item', (select i.title from public.work_items i where i.id = p_blocker.blocked_item_id and private.can_see_work_item(i)),
    'taken_by', p_blocker.taken_by,
    'taker', private.person_name(p_blocker.taken_by),
    'taken_at', p_blocker.taken_at,
    'resolved_at', p_blocker.resolved_at,
    'resolver', private.person_name(p_blocker.resolved_by),
    'resolution_note', p_blocker.resolution_note,
    'created_at', p_blocker.created_at)
  from public.projects p where p.id = p_blocker.project_id
$$;

CREATE FUNCTION private.can_decide_requests(p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.is_admin() and private.can_manage_project(p_project_id) $$;

CREATE FUNCTION private.can_manage_employee(p_employee_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.can_manage_project((select project_id from public.employees where id = p_employee_id)) $$;

CREATE FUNCTION private.can_manage_project(p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select coalesce(private.project_level(auth.uid(), p_project_id) = 'manage', false) $$;

CREATE FUNCTION private.can_read_feedback(p_feedback_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.is_super_admin() or exists (
    select 1 from public.feedback f where f.id = p_feedback_id and f.sender_id = auth.uid() and private.is_member()
  )
$$;

CREATE FUNCTION private.can_see_item(p_kind text, p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.is_member() and case p_kind
    when 'work_item' then exists (select 1 from public.work_items w where w.id = p_id and private.can_see_work_item(w))
    when 'blocker' then exists (select 1 from public.blockers b where b.id = p_id and private.works_on(b.project_id))
    when 'review_request' then exists (
      select 1 from public.review_requests r where r.id = p_id
        and (r.reviewer_id = private.my_employee_id() or r.requester_id = private.my_employee_id() or private.can_view_project(r.project_id)))
    when 'feedback' then private.can_read_feedback(p_id)
    when 'knowledge_page' then private.sees_knowledge_page(p_id)
    when 'knowledge_draft' then exists (
      select 1 from public.knowledge_drafts d where d.id = p_id
        and (d.writer_id = auth.uid() or (d.status <> 'draft' and private.publishes_knowledge(d.project_id))))
    when 'weekly_report' then exists (
      select 1 from public.weekly_reports r where r.id = p_id
        and (private.is_shared_with_me(r.employee_id) or private.can_view_employee(r.employee_id)))
    when 'email_conversation' then exists (
      select 1 from public.email_conversations c where c.id = p_id and private.can_manage_project(c.project_id))
    else false
  end
$$;

CREATE FUNCTION private.can_see_work_item(p_item public.work_items) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.works_on(p_item.project_id) and (
    p_item.created_by = auth.uid() or p_item.assignee_id = auth.uid()
    or private.can_manage_project(p_item.project_id)
    or private.is_admin() and private.can_view_project(p_item.project_id))
$$;

CREATE FUNCTION private.can_send_on() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.emails_used_today() < 100 $$;

CREATE FUNCTION private.can_view_employee(p_employee_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.can_view_project((select project_id from public.employees where id = p_employee_id)) $$;

CREATE FUNCTION private.can_view_project(p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.project_level(auth.uid(), p_project_id) is not null $$;

CREATE FUNCTION private.check_project_timezone() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'unknown timezone' using errcode = '22023';
  end if;
  return new;
end
$$;

CREATE FUNCTION private.check_time_range(p_from date, p_to date) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'choose a shorter range' using errcode = '22023';
  end if;
  return true;
end
$$;

CREATE FUNCTION private.check_time_target(p_project_id uuid, p_label_id uuid) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if num_nonnulls(p_project_id, p_label_id) <> 1 then
    raise exception 'choose a project or a label' using errcode = '22023';
  end if;
  if p_label_id is not null and not exists (
      select 1 from public.time_labels where id = p_label_id and profile_id = auth.uid() and not archived)
    or p_project_id is not null and not exists (
      select 1 from public.projects where id = p_project_id and not archived
        and (id = private.my_project_id() or private.member_level(auth.uid(), id) is not null))
  then
    raise exception 'you cannot track time on this' using errcode = '42501';
  end if;
end
$$;

CREATE FUNCTION private.claim_invite_email(p_action text, p_entity text, p_id uuid, p_related uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  if private.emails_left_today() < 1 then
    return false;
  end if;
  perform private.write_audit(p_action, p_entity, p_id, p_related, null, null);
  return true;
end
$$;

CREATE FUNCTION private.clock_limit(p_started_at timestamp with time zone, p_zone text) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select least(p_started_at + interval '12 hours',
    (case when local::time < '03:00' then local::date else local::date + 1 end + time '03:00') at time zone p_zone)
  from (select p_started_at at time zone p_zone as local) as clock
$$;

CREATE FUNCTION private.close_employee_request() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.employee_requests where profile_id = new.id;
  return null;
end
$$;

CREATE FUNCTION private.continue_with(p_kind text, p_project_id uuid, p_label_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  running public.time_entries := private.my_running_entry();
  previous uuid;
begin
  if private.is_forgotten(running) then
    raise exception 'first say when you stopped' using errcode = 'PT409';
  end if;
  if private.this_minute() > running.started_at then
    update public.time_entries set ended_at = private.this_minute() where id = running.id;
    insert into public.time_entries (profile_id, shift_id, kind, project_id, label_id, started_at)
    values (running.profile_id, running.shift_id, p_kind, p_project_id, p_label_id, private.this_minute());
    return;
  end if;
  select id into previous from public.time_entries
  where shift_id = running.shift_id and ended_at = running.started_at and kind = p_kind
    and project_id is not distinct from p_project_id and label_id is not distinct from p_label_id;
  if found then
    delete from public.time_entries where id = running.id;
    update public.time_entries set ended_at = null where id = previous;
  else
    update public.time_entries set kind = p_kind, project_id = p_project_id, label_id = p_label_id, note = null,
      sharing = null, shared_with = '{}' where id = running.id;
  end if;
end
$$;

CREATE FUNCTION private.conversation_admin(p_conversation_id uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when private.project_level(c.started_by, c.project_id) = 'manage' then c.started_by
    else (select id from public.profiles where role = 'super_admin') end
  from public.email_conversations c where c.id = p_conversation_id
$$;

CREATE FUNCTION private.count_notes_version() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.notes_version := old.notes_version + 1;
  return new;
end
$$;

CREATE FUNCTION private.counts_until(p_entry public.time_entries, p_zone text) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when p_entry.ended_at is not null then p_entry.ended_at
    when now() < private.clock_limit((select min(started_at) from public.time_entries where shift_id = p_entry.shift_id), p_zone)
      and private.this_minute() > p_entry.started_at then private.this_minute()
  end
$$;

CREATE FUNCTION private.create_profile_for(target_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.profiles (id, email, full_name, role)
  select
    u.id,
    lower(u.email),
    nullif(left(btrim(i.identity_data ->> 'full_name'), 120), ''),
    case when lower(u.email) = private.super_admin_email()
      then 'super_admin' else 'pending' end::public.user_role
  from auth.users u
  join auth.identities i on i.user_id = u.id and i.provider = 'google'
  where u.id = target_id
    and u.email_confirmed_at is not null
    -- A password means the account was not created by Google sign-in.
    and coalesce(u.encrypted_password, '') = ''
    and i.identity_data ->> 'email_verified' = 'true'
    and lower(i.identity_data ->> 'email') = lower(u.email)
  limit 1
  on conflict do nothing;
end
$$;

CREATE FUNCTION private.email_to_send(p_recipient_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  copy public.email_recipients;
  email public.emails;
  admin public.profiles;
  person public.employees;
  to_admin boolean;
  reply_token text;
  thread text[];
  answered text;
begin
  select * into copy from public.email_recipients where id = p_recipient_id;
  select * into email from public.emails where id = copy.email_id;
  to_admin := email.direction = 'received';
  select * into admin from public.profiles where profiles.email = case when to_admin then copy.address else email.from_address end;
  select * into person from public.employees where id = case when to_admin then email.employee_id else copy.employee_id end;

  if to_admin then
    insert into public.email_reply_addresses as a (conversation_id, profile_id, employee_id)
    values (email.conversation_id, admin.id, person.id)
    on conflict (conversation_id, profile_id, employee_id) do update set token = a.token
    returning a.token into reply_token;
  else
    reply_token := copy.token;
  end if;

  -- The earlier emails between these two, by the ids they have in the mailbox this
  -- one goes to. What that person wrote has its own id there, which is the first of
  -- message_ids. What they got from the app has the id of their own copy. An email
  -- copied to the log address never went through the app, so it has one id everywhere.
  select array_agg(known.id order by known.at, known.id) into thread from (
    select e.happened_at as at, case
      when to_admin and e.direction = 'received' then r.message_id
      when not to_admin and e.direction = 'sent' and r.token is not null then r.message_id
      else e.message_ids[1] end as id
    from public.emails e join public.email_recipients r on r.email_id = e.id
    where e.conversation_id = email.conversation_id and e.id <> email.id and e.happened_at <= email.happened_at
      and r.status not in ('held', 'refused', 'failed')
      and case when e.direction = 'received' then e.employee_id else r.employee_id end = person.id
      -- The first email was sent from the site, so it is in no admin's mailbox.
      and case when not to_admin then true
        when e.direction = 'received' then r.address = admin.email
        else e.received_id is not null and e.from_address = admin.email end
  ) as known where known.id is not null;
  if not to_admin then
    select message_ids[1] into answered from public.emails where id = email.answers;
    if answered is not null then
      thread := array_remove(thread, answered) || answered;
    end if;
  end if;

  return jsonb_build_object('recipient_id', copy.id, 'address', copy.address, 'waiting', copy.status = 'sending',
    'to_admin', to_admin, 'received_id', email.received_id, 'from', email.from_address, 'subject', email.subject,
    'attachment_names', to_jsonb(email.attachment_names), 'person', person.full_name,
    'admin', coalesce(nullif(trim(admin.full_name), ''), admin.email),
    'project_name', (select p.name from public.projects p join public.email_conversations c on c.project_id = p.id
      where c.id = email.conversation_id),
    'reply_token', reply_token,
    -- The last is the one being answered.
    'thread', to_jsonb(coalesce(thread[greatest(1, cardinality(thread) - 19):], '{}')));
end
$$;

CREATE FUNCTION private.emails_left_today(p_now timestamp with time zone DEFAULT now()) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select greatest(0, 90 - private.emails_used_today(p_now)) $$;

CREATE FUNCTION private.emails_used_today(p_now timestamp with time zone DEFAULT now()) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with today as (select date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC' as starts)
  select (
    (select count(*) from public.email_log, today where started_at >= starts)
    + (select count(*) from public.profiles, today where request_notified_at >= starts)
    + (select count(*) from public.email_recipients r join public.emails e on e.id = r.email_id, today
       where coalesce(r.released_at, e.happened_at) >= starts and r.status not in ('failed', 'held', 'refused')
         and (e.direction = 'received' or r.token is not null))
    + (select count(distinct e.received_id) from public.emails e, today where e.happened_at >= starts)
    + (select count(*) from public.review_requests, today where requested_at >= starts and email_status not in ('failed', 'skipped'))
    + (select count(*) from public.audit_log, today
       where (action = 'github.reminded' or action like '%.emailed') and created_at >= starts)
  )::integer
$$;

CREATE FUNCTION private.end_of_day(p_day date, p_project_id uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select ((p_day + 1)::timestamp at time zone p.timezone) - interval '1 second' from public.projects p where p.id = p_project_id $$;

CREATE FUNCTION private.end_shift(p_shift_id uuid, p_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.time_entries where shift_id = p_shift_id and started_at >= p_at;
  update public.time_entries set ended_at = p_at where shift_id = p_shift_id and (ended_at is null or ended_at > p_at);
  delete from public.time_entries e where e.shift_id = p_shift_id and e.kind = 'break'
    and not exists (select 1 from public.time_entries later where later.shift_id = p_shift_id and later.started_at > e.started_at);
end
$$;

CREATE FUNCTION private.erase_person(p_employee_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
  label text;
  records uuid[];
begin
  select * into person from public.employees where id = p_employee_id and moved_to is null for update;
  if not found or person.erased_at is not null then
    return;
  end if;
  label := 'Former employee #' || nextval('private.former_employee_number');
  records := array(select private.records_of(person.id));
  -- Earlier records first: the newest one copies its name to them.
  update public.employees set full_name = label, employee_id = null, email = null, phone = null, notes = null,
    erased_at = now(), left_on = coalesce(left_on, person.left_on)
  where id = any (records) and id <> person.id;
  update public.employees set full_name = label, employee_id = null, email = null, phone = null, notes = null, erased_at = now()
  where id = person.id;
  delete from public.leaver_notes where employee_id = any (records) or profile_id = person.profile_id;
  delete from public.github_accounts where employee_id = any (records);
  delete from public.email_reply_addresses where employee_id = any (records) or profile_id = person.profile_id;
  update public.emails set from_address = label where employee_id = any (records) and direction = 'received';
  update public.email_recipients set address = label, message_id = null where employee_id = any (records);
  update public.email_log set recipient = label, error = null where employee_id = any (records) or profile_id = person.profile_id;
  -- What the log kept of them, as when a record is deleted.
  update public.audit_log set before = null, after = null where entity_id = any (records) or entity_id = person.profile_id;
  if person.profile_id is not null then
    update public.time_entries set note = null where profile_id = person.profile_id;
    update public.time_labels set name = label || ' ' || left(id::text, 8) where profile_id = person.profile_id;
    update public.to_dos set title = label, notes = null where profile_id = person.profile_id;
    update public.events set title = label, notes = null, location = null where profile_id = person.profile_id;
    delete from public.calendar_links where profile_id = person.profile_id;
    delete from public.employee_requests where profile_id = person.profile_id;
    -- An account must have an address. This one is on a domain that can never receive mail (RFC 2606).
    update public.profiles set full_name = label, organisation = null, request_reason = null,
      email = lower(regexp_replace(label, '[^A-Za-z0-9]+', '-', 'g')) || '@erased.invalid'
    where id = person.profile_id;
    -- They can never sign in as this account again.
    update auth.users set email = null, raw_user_meta_data = '{}'::jsonb where id = person.profile_id;
    delete from auth.identities where user_id = person.profile_id;
  end if;
  perform private.write_audit('employee.erased', 'employee', person.id, person.project_id, null, jsonb_build_object('name', label));
end
$$;

CREATE FUNCTION private.escalated_to_me() RETURNS SETOF public.work_items
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select i.* from public.work_items i
  where i.state in ('open', 'in_progress') and i.due_on < private.project_today(i.project_id)
    and private.is_escalation_target(auth.uid(), i.project_id)
$$;

CREATE TABLE public.feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sender_id uuid,
    sender_role text NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    details text,
    impact text NOT NULL,
    page text,
    app_version text,
    time_zone text,
    browser text,
    screenshot text,
    status text DEFAULT 'new'::text NOT NULL,
    status_reason text,
    fixed_in text,
    fixed_on date,
    sender_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feedback_app_version_check CHECK ((app_version ~ '^[0-9a-f]{7}$'::text)),
    CONSTRAINT feedback_browser_check CHECK ((char_length(browser) <= 120)),
    CONSTRAINT feedback_check CHECK (((status <> 'wont_do'::text) OR (btrim(COALESCE(status_reason, ''::text)) <> ''::text))),
    CONSTRAINT feedback_check1 CHECK ((((fixed_in IS NULL) AND (fixed_on IS NULL)) OR (status = 'done'::text))),
    CONSTRAINT feedback_details_check CHECK ((char_length(details) <= 5000)),
    CONSTRAINT feedback_fixed_in_check CHECK (((char_length(fixed_in) <= 300) AND (fixed_in ~ '^https://[^/?#@\\[:space:]]+/[^[:space:]]*$'::text))),
    CONSTRAINT feedback_impact_check CHECK ((impact = ANY (ARRAY['blocks'::text, 'slows'::text, 'nice'::text]))),
    CONSTRAINT feedback_kind_check CHECK ((kind = ANY (ARRAY['bug'::text, 'idea'::text]))),
    CONSTRAINT feedback_page_check CHECK (((char_length(page) <= 200) AND (page ~ '^/([A-Za-z0-9._~!$&''()*+,;=:@%-][A-Za-z0-9._~!$&''()*+,;=:@%/-]*)?$'::text))),
    CONSTRAINT feedback_sender_role_check CHECK ((sender_role = ANY (ARRAY['employee'::text, 'manager'::text]))),
    CONSTRAINT feedback_status_check CHECK ((status = ANY (ARRAY['new'::text, 'planned'::text, 'in_progress'::text, 'done'::text, 'wont_do'::text]))),
    CONSTRAINT feedback_status_reason_check CHECK ((char_length(status_reason) <= 2000)),
    CONSTRAINT feedback_time_zone_check CHECK (((char_length(time_zone) <= 64) AND (time_zone ~ '^[A-Za-z0-9_+/-]+$'::text))),
    CONSTRAINT feedback_title_check CHECK (((btrim(title) <> ''::text) AND (char_length(title) <= 150)))
);

CREATE FUNCTION private.feedback_json(f public.feedback) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'id', f.id, 'kind', f.kind, 'title', f.title, 'details', f.details, 'impact', f.impact, 'page', f.page,
    'app_version', f.app_version, 'time_zone', f.time_zone, 'browser', f.browser, 'has_screenshot', f.screenshot is not null,
    'status', f.status, 'status_reason', f.status_reason, 'fixed_in', f.fixed_in, 'fixed_on', f.fixed_on,
    'sender_role', f.sender_role, 'created_at', f.created_at, 'updated_at', f.updated_at,
    'mine', f.sender_id = auth.uid(),
    'unseen', f.sender_id = auth.uid() and private.feedback_unseen(f),
    -- The owner sees who sent it. Senders know.
    'sender', case when private.is_super_admin() then coalesce(private.person_name(f.sender_id), 'Someone who left') end,
    'sender_id', case when private.is_super_admin() then f.sender_id end,
    'last_reply', (
      select jsonb_build_object('note', e.note, 'at', e.created_at, 'by', private.person_name(e.actor_id), 'mine', e.actor_id = auth.uid())
      from public.feedback_events e where e.feedback_id = f.id and e.kind = 'reply' order by e.created_at desc limit 1
    )
  )
$$;

CREATE FUNCTION private.feedback_unseen(f public.feedback) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.feedback_events e
    where e.feedback_id = f.id and e.actor_id is distinct from f.sender_id and e.created_at > f.sender_seen_at
  )
$$;

CREATE TABLE public.project_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title text NOT NULL,
    purpose text NOT NULL,
    kind public.file_kind NOT NULL,
    url text NOT NULL,
    added_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_files_purpose_check CHECK (((btrim(purpose) <> ''::text) AND (char_length(purpose) <= 500))),
    CONSTRAINT project_files_title_check CHECK (((btrim(title) <> ''::text) AND (char_length(title) <= 150))),
    CONSTRAINT project_files_url_check CHECK (((char_length(url) <= 2000) AND (url ~ '^https://[^/?#@\\[:space:]]+([/?#][^\\[:space:]]*)?$'::text)))
);

CREATE FUNCTION private.file_details(public.project_files) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$ select jsonb_build_object('title', $1.title, 'kind', $1.kind, 'url', $1.url) $_$;

CREATE FUNCTION private.finish_leaving(p_employee_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id for update;
  if person.left_on is null or person.left_on >= private.project_today(person.project_id) then
    return;
  end if;
  if person.status = 'active' then
    update public.employees set status = 'archived' where id = person.id;
  end if;
  update public.review_requests q set cancelled_at = now()
  where q.reviewer_id in (select private.records_of(person.id)) and q.cancelled_at is null
    and exists (select 1 from public.pull_requests p where p.id = q.pull_request_id and p.state = 'open');
  if person.profile_id is not null then
    perform private.return_work_items(person.profile_id, person.left_on);
  end if;
end
$$;

CREATE FUNCTION private.finish_manager_leaving(p_profile_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  last_day date := (select left_on from public.profiles where id = p_profile_id and role = 'admin' and left_on < private.org_today());
begin
  if last_day is null then
    return;
  end if;
  delete from public.project_access where profile_id = p_profile_id;
  perform private.return_work_items(p_profile_id, last_day);
end
$$;

CREATE FUNCTION private.github_id_of(p_employee_id uuid) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select github_user_id from public.github_accounts where employee_id in (select private.records_of(p_employee_id)) $$;

CREATE FUNCTION private.guard_archiving() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if auth.uid() is not null and not private.is_super_admin() then
    raise exception 'only the super admin can archive or restore a project' using errcode = '42501';
  end if;
  return new;
end
$$;

CREATE FUNCTION private.guard_own_meetings() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  zone text := (select timezone from public.projects where id = old.project_id);
begin
  if exists (select 1 from public.attendance where meeting_id = old.id and private.is_own_record(employee_id)) then
    if tg_op = 'DELETE' then
      raise exception 'you cannot delete a meeting you attended' using errcode = '42501';
    end if;
  elsif old.status = 'held' and exists (
    select 1 from public.employees e where e.project_id = old.project_id and private.is_own_record(e.id)
      and private.was_active_on(e.start_date, e.archived_at, old.meeting_date, zone)
      and (tg_op = 'DELETE' or not private.was_active_on(e.start_date, e.archived_at, new.meeting_date, zone)))
  then
    raise exception 'you cannot remove a meeting you were expected at' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;

CREATE FUNCTION private.guard_super_admin() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  locked_email constant text := private.super_admin_email();
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'profiles cannot be truncated' using errcode = '42501';
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.email = locked_email then
    if tg_op = 'DELETE' then
      raise exception 'the super admin cannot be deleted' using errcode = '42501';
    end if;
    if new.role <> 'super_admin' or new.email <> old.email or new.id <> old.id then
      raise exception 'the super admin cannot be changed' using errcode = '42501';
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') and new.role = 'super_admin' and new.email <> locked_email then
    raise exception 'only the configured account can be super admin' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

CREATE FUNCTION private.guard_teammates() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  address text := nullif(lower(btrim(new.email)), '');
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'employee') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'active' and new.status <> 'active' then
      raise exception 'only an admin can archive an employee' using errcode = '42501';
    end if;
    -- The account is linked by its email, so another email would lock them out.
    if old.profile_id is not null and address is distinct from old.email then
      raise exception 'only an admin can change the email of someone who has signed in' using errcode = '42501';
    end if;
    if address is not distinct from old.email and new.status = old.status then
      return new;
    end if;
  end if;
  -- Adding the email of someone who asked to join would let them in.
  if exists (select 1 from public.employee_requests where email = address) then
    raise exception 'this person asked to join, which an admin decides' using errcode = '42501';
  end if;
  return new;
end
$$;

CREATE FUNCTION private.guest_level(p_profile_id uuid, p_project_id uuid) RETURNS public.access_level
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select 'view'::public.access_level from public.project_access g
  where g.profile_id = p_profile_id and g.project_id = p_project_id and g.level = 'view' and private.leads_now(p_profile_id)
$$;

CREATE FUNCTION private.has_history(p_employee_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with records as (select private.records_of(p_employee_id) as id)
  select exists (select 1 from public.attendance where employee_id in (select id from records))
    or exists (select 1 from public.weekly_reports where employee_id in (select id from records))
    or exists (select 1 from public.review_requests where requester_id in (select id from records) or reviewer_id in (select id from records))
    or exists (select 1 from public.emails where employee_id in (select id from records))
    or exists (select 1 from public.email_recipients where employee_id in (select id from records))
    or exists (select 1 from public.time_entries t join public.employees e on e.profile_id = t.profile_id where e.id in (select id from records))
$$;

CREATE FUNCTION private.has_verified_google(p_user_id uuid, p_email text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from auth.users u
    join auth.identities i on i.user_id = u.id and i.provider = 'google'
    where u.id = p_user_id
      and u.email_confirmed_at is not null
      and coalesce(u.encrypted_password, '') = ''
      and i.identity_data ->> 'email_verified' = 'true'
      and lower(i.identity_data ->> 'email') = p_email
      and lower(u.email) = p_email
  )
$$;

CREATE FUNCTION private.invite_access(p_invite_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('project_id', project_id, 'level', level) order by project_id), '[]'::jsonb)
  from public.manager_invite_access where invite_id = p_invite_id
$$;

CREATE FUNCTION private.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('admin', 'super_admin') and (left_on is null or left_on >= private.org_today())
  )
$$;

CREATE FUNCTION private.is_assignable(p_profile_id uuid, p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.profiles p where p.id = p_profile_id and p.role = 'super_admin')
    or private.member_level(p_profile_id, p_project_id) is not null
    or exists (
      select 1 from public.employees e join public.profiles p on p.id = e.profile_id
      where e.profile_id = p_profile_id and e.project_id = p_project_id and p.role = 'employee' and e.status = 'active'
        and e.moved_to is null and (e.left_on is null or e.left_on >= private.project_today(e.project_id)))
$$;

CREATE TABLE public.email_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    kind public.email_kind NOT NULL,
    project_id uuid NOT NULL,
    week_start date NOT NULL,
    report_id uuid,
    recipient text NOT NULL,
    profile_id uuid,
    employee_id uuid,
    status public.email_status DEFAULT 'queued'::public.email_status NOT NULL,
    attempts smallint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    sent_at timestamp with time zone,
    resend_id text,
    error text,
    delivery text,
    CONSTRAINT email_log_check CHECK (((profile_id IS NULL) <> (employee_id IS NULL))),
    CONSTRAINT email_log_delivery_check CHECK ((delivery = ANY (ARRAY['sent'::text, 'delivered'::text, 'bounced'::text, 'complaint'::text, 'failed'::text]))),
    CONSTRAINT email_log_error_check CHECK ((char_length(error) <= 200))
);

CREATE FUNCTION private.is_email_wanted(l public.email_log, p_now timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case
    when l.profile_id is not null then exists (
      select 1 from public.profiles p left join public.email_settings s on s.profile_id = p.id
      where p.id = l.profile_id and p.email = l.recipient
        and private.project_level(p.id, l.project_id) is not null
        and case l.kind
          when 'digest' then coalesce(s.digests, true)
          when 'submission' then coalesce(s.submissions, false)
            and exists (select 1 from public.weekly_reports r where r.id = l.report_id and r.status = 'submitted')
          else false end)
    else exists (
      select 1 from public.employees e
      join public.projects p on p.id = e.project_id
      left join public.email_settings s on s.profile_id = e.profile_id
      where e.id = l.employee_id and e.email = l.recipient and e.status = 'active' and e.project_id = l.project_id
        -- For someone who is also an admin, admin access wins: they get the admins' email only.
        and not exists (select 1 from public.profiles a where a.role in ('admin', 'super_admin') and lower(a.email) = lower(e.email))
        and case l.kind
          when 'digest' then p.share_reports and coalesce(s.digests, true)
          when 'reminder' then p.remind_day_before and exists (
            select 1 from private.report_weeks(p.id, e.id, p_now) w
            where w.week_start = l.week_start and w.status in ('due', 'draft', 'reopened')
              and w.due_on >= (p_now at time zone p.timezone)::date)
          else false end)
  end
$$;

CREATE FUNCTION private.is_escalation_target(p_profile_id uuid, p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_profile_id and (p.left_on is null or p.left_on >= private.org_today())
      and (p.role = 'super_admin'
        or p.role = 'admin' and exists (select 1 from public.project_access a where a.profile_id = p.id and a.project_id = p_project_id)))
$$;

CREATE FUNCTION private.is_forgotten(p_entry public.time_entries) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select now() >= private.clock_limit(min(started_at), private.my_zone()) from public.time_entries where shift_id = p_entry.shift_id
$$;

CREATE FUNCTION private.is_guest_project(p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.member_level(auth.uid(), p_project_id) is null and private.project_level(auth.uid(), p_project_id) is not null
$$;

CREATE FUNCTION private.is_in_team_of(p_profile_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.employees e
    where e.profile_id = p_profile_id and e.status = 'active'
      and (e.project_id = private.my_project_id() or private.member_level(auth.uid(), e.project_id) is not null))
$$;

CREATE FUNCTION private.is_member() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.is_admin() or private.my_employee_id() is not null $$;

CREATE TABLE public.employees (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    full_name text NOT NULL,
    employee_id text,
    email text,
    phone text,
    notes text,
    status public.employee_status DEFAULT 'active'::public.employee_status NOT NULL,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    start_date date NOT NULL,
    profile_id uuid,
    person_id uuid DEFAULT gen_random_uuid() NOT NULL,
    moved_to uuid,
    moved_on date,
    left_on date,
    erased_at timestamp with time zone,
    CONSTRAINT employees_check CHECK (
CASE
    WHEN (status = 'archived'::public.employee_status) THEN (archived_at IS NOT NULL)
    ELSE ((archived_at IS NULL) OR (left_on IS NOT NULL))
END),
    CONSTRAINT employees_email_check CHECK (((char_length(email) >= 3) AND (char_length(email) <= 254))),
    CONSTRAINT employees_email_lower_check CHECK ((email = lower(btrim(email)))),
    CONSTRAINT employees_employee_id_check CHECK (((char_length(btrim(employee_id)) >= 1) AND (char_length(btrim(employee_id)) <= 40))),
    CONSTRAINT employees_erased_check CHECK (((erased_at IS NULL) OR (left_on IS NOT NULL))),
    CONSTRAINT employees_full_name_check CHECK (((char_length(btrim(full_name)) >= 1) AND (char_length(btrim(full_name)) <= 120))),
    CONSTRAINT employees_left_check CHECK (((left_on IS NULL) OR (left_on >= start_date))),
    CONSTRAINT employees_moved_check CHECK ((((moved_to IS NULL) = (moved_on IS NULL)) AND ((moved_to IS NULL) OR (status = 'archived'::public.employee_status)))),
    CONSTRAINT employees_notes_check CHECK (((char_length(notes) >= 1) AND (char_length(notes) <= 1000))),
    CONSTRAINT employees_phone_check CHECK (((char_length(phone) >= 3) AND (char_length(phone) <= 32)))
);

CREATE FUNCTION private.is_on_project_today(p_employee public.employees) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_employee.status = 'active' and p_employee.moved_to is null
    and (p_employee.left_on is null or p_employee.left_on >= private.project_today(p_employee.project_id))
$$;

CREATE FUNCTION private.is_only_busy(p_profile_id uuid, p_sharing public.sharing_level, p_as_busy boolean) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when p_sharing is null
    then coalesce((select s.as_busy from public.sharing_settings s where s.profile_id = p_profile_id and s.kind = 'event'), false)
    else p_as_busy end
$$;

CREATE FUNCTION private.is_own_record(p_employee_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select p_employee_id is not null and p_employee_id in (select private.records_of(private.my_employee_id())) $$;

CREATE FUNCTION private.is_shared(p_profile_id uuid, p_kind text, p_sharing public.sharing_level, p_shared_with uuid[]) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.is_member() and case coalesce(p_sharing, s.sharing, 'private')
    when 'everyone' then true
    when 'team' then case when p_kind = 'time'
      then exists (select 1 from public.employees e where e.profile_id = p_profile_id and e.status = 'active'
        and e.project_id = private.my_project_id())
      else private.is_in_team_of(p_profile_id) end
    when 'people' then auth.uid() = any (case when p_sharing is null then s.shared_with else p_shared_with end)
    else false
  end
  from (select 1) as one
  left join public.sharing_settings s on s.profile_id = p_profile_id and s.kind = p_kind
$$;

CREATE FUNCTION private.is_shared_with_me(p_employee_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.employees e join public.projects p on p.id = e.project_id
    where e.id = p_employee_id and e.status = 'active' and p.share_reports and p.id = private.my_project_id())
$$;

CREATE FUNCTION private.is_super_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'super_admin'
  )
$$;

CREATE FUNCTION private.is_time_locked(p_ended_at timestamp with time zone, p_unlocked_until timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select false $$;

CREATE FUNCTION private.is_unread(p_kind text, p_id uuid, p_since timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(private.last_change(p_kind, p_id, auth.uid()) > greatest(p_since, coalesce((
    select m.read_at from public.read_markers m
    where m.profile_id = auth.uid() and m.kind = p_kind and m.item_id = p_id), '-infinity')), false)
$$;

CREATE FUNCTION private.is_working(p_employee public.employees) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_employee.status = 'active' and (p_employee.left_on is null or p_employee.left_on >= private.project_today(p_employee.project_id))
$$;

CREATE FUNCTION private.keep_started_meetings() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'a meeting that was started cannot be cancelled' using errcode = '22023';
end
$$;

CREATE FUNCTION private.knowledge_audience(p public.knowledge_pages) RETURNS TABLE(profile_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select distinct e.profile_id from public.employees e
  where p.required is not null and e.profile_id is not null and e.status = 'active'
    and (e.left_on is null or e.left_on >= private.org_today())
    and (case when p.required = 'project' then e.project_id = p.required_project_id
              when p.project_id is not null then e.project_id = p.project_id
              else true end)
  union
  select r.id from public.profiles r
  where p.required = 'everyone' and p.project_id is null and r.role in ('admin', 'super_admin')
    and (r.left_on is null or r.left_on >= private.org_today())
$$;

CREATE FUNCTION private.knowledge_confirmed(p public.knowledge_pages, p_profile_id uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select max(c.confirmed_at) from public.knowledge_confirmations c
  where c.page_id = p.id and c.profile_id = p_profile_id and c.version >= p.rules_version
$$;

CREATE TABLE public.knowledge_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    page_id uuid,
    base_version integer,
    section_id uuid NOT NULL,
    project_id uuid,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    note text,
    writer_id uuid,
    status text DEFAULT 'draft'::text NOT NULL,
    review_note text,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    published_page_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT knowledge_drafts_body_check CHECK ((char_length(body) <= 100000)),
    CONSTRAINT knowledge_drafts_check CHECK (((status <> 'declined'::text) OR (btrim(COALESCE(review_note, ''::text)) <> ''::text))),
    CONSTRAINT knowledge_drafts_note_check CHECK ((char_length(note) <= 1000)),
    CONSTRAINT knowledge_drafts_review_note_check CHECK ((char_length(review_note) <= 1000)),
    CONSTRAINT knowledge_drafts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'changes_requested'::text, 'published'::text, 'declined'::text]))),
    CONSTRAINT knowledge_drafts_title_check CHECK (((btrim(title) <> ''::text) AND (char_length(title) <= 150)))
);

CREATE FUNCTION private.knowledge_draft_json(d public.knowledge_drafts) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('id', d.id, 'page_id', d.page_id, 'base_version', d.base_version, 'section_id', d.section_id,
    'section', (select title from public.knowledge_sections where id = d.section_id), 'project_id', d.project_id,
    'project', (select name from public.projects where id = d.project_id), 'title', d.title, 'note', d.note,
    'status', d.status, 'review_note', d.review_note, 'reviewed_by', private.person_name(d.reviewed_by),
    'reviewed_at', d.reviewed_at, 'writer', private.person_name(d.writer_id), 'mine', d.writer_id = auth.uid(),
    'published_page_id', d.published_page_id, 'created_at', d.created_at, 'updated_at', d.updated_at)
$$;

CREATE FUNCTION private.knowledge_image_scope(p_name text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select case
    when (storage.foldername(p_name))[1] = 'company' then private.is_member()
    when (storage.foldername(p_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.reads_knowledge((storage.foldername(p_name))[1]::uuid)
    else false
  end
$_$;

CREATE FUNCTION private.knowledge_page_json(p public.knowledge_pages) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'section_id', p.section_id, 'section', s.title, 'project_id', p.project_id,
    'project', pr.name, 'version', p.version, 'archived', p.archived, 'position', p.position, 'required', p.required,
    'required_project_id', p.required_project_id, 'author', private.person_name(p.created_by),
    'updated_by', private.person_name(p.updated_by), 'updated_at', p.updated_at, 'created_at', p.created_at,
    'must_confirm', exists (select 1 from private.knowledge_audience(p) a where a.profile_id = auth.uid()),
    'confirmed_at', private.knowledge_confirmed(p, auth.uid())
  )
  from public.knowledge_sections s left join public.projects pr on pr.id = p.project_id
  where s.id = p.section_id
$$;

CREATE FUNCTION private.last_change(p_kind text, p_id uuid, p_me uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case p_kind
    when 'work_item' then (
      select max(e.created_at) from public.work_item_events e where e.item_id = p_id and e.actor_id is distinct from p_me)
    when 'blocker' then (
      select max(e.created_at) from public.blocker_events e where e.blocker_id = p_id and e.actor_id is distinct from p_me)
    when 'review_request' then (
      select r.requested_at from public.review_requests r
      left join public.employees e on e.id = r.requester_id
      where r.id = p_id and e.profile_id is distinct from p_me)
    when 'feedback' then (
      select greatest(
        (select f.created_at from public.feedback f where f.id = p_id and f.sender_id is distinct from p_me),
        (select max(e.created_at) from public.feedback_events e where e.feedback_id = p_id and e.actor_id is distinct from p_me)))
    when 'knowledge_page' then (
      select max(v.created_at) from public.knowledge_versions v
      where v.page_id = p_id and coalesce(v.published_by, v.author_id) is distinct from p_me)
    when 'knowledge_draft' then (
      select case
        when d.writer_id = p_me then (case when d.reviewed_by is distinct from p_me then d.reviewed_at end)
        when d.status = 'submitted' then d.updated_at
      end
      from public.knowledge_drafts d where d.id = p_id)
    when 'weekly_report' then (
      select r.submitted_at from public.weekly_reports r join public.employees e on e.id = r.employee_id
      where r.id = p_id and r.status = 'submitted' and e.profile_id is distinct from p_me)
    when 'email_conversation' then (
      select max(m.happened_at) from public.emails m where m.conversation_id = p_id and m.direction = 'received')
  end
$$;

CREATE FUNCTION private.leads_now(p_profile_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.project_access a
    join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
      and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
    join public.profiles p on p.id = a.profile_id and p.role = 'employee'
    where a.profile_id = p_profile_id)
$$;

CREATE FUNCTION private.like_text(p_search text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' $$;

CREATE FUNCTION private.limit_labels() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select count(*) from public.time_labels where profile_id = new.profile_id) >= 100 then
    raise exception 'a person can have at most 100 labels' using errcode = 'PT409';
  end if;
  return new;
end
$$;

CREATE FUNCTION private.limit_repositories() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform 1 from public.projects where id = new.project_id for update;
  if (select count(*) from public.project_repositories where project_id = new.project_id) >= 20 then
    raise exception 'a project can have at most 20 repositories' using errcode = 'PT409';
  end if;
  return new;
end
$$;

CREATE FUNCTION private.link_to_schedule() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.scheduled_for := (
    select s.day from private.scheduled_dates(new.project_id, new.meeting_date, new.meeting_date) as s
    where s.start_time = new.start_time and not exists (
      select 1 from public.meetings m where m.project_id = new.project_id and m.scheduled_for = new.meeting_date));
  return new;
end
$$;

CREATE FUNCTION private.local_text(p_at timestamp with time zone, p_zone text) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select to_char(p_at at time zone p_zone, 'YYYY-MM-DD"T"HH24:MI') $$;

CREATE FUNCTION private.lock_blocker(p_blocker_id uuid) RETURNS public.blockers
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  blocker public.blockers;
begin
  select * into blocker from public.blockers where id = p_blocker_id for update;
  if blocker.id is null or not private.works_on(blocker.project_id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return blocker;
end
$$;

CREATE FUNCTION private.lock_feedback(p_feedback_id uuid) RETURNS public.feedback
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  f public.feedback;
begin
  select * into f from public.feedback where id = p_feedback_id for update;
  if f.id is null or not private.can_read_feedback(f.id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return f;
end
$$;

CREATE FUNCTION private.lock_knowledge_page(p_page_id uuid) RETURNS public.knowledge_pages
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id for update;
  if p.id is null or not private.sees_knowledge_page(p.id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if not private.publishes_knowledge(p.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return p;
end
$$;

CREATE FUNCTION private.lock_my_time() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_member() then
    raise exception 'only someone with an active account can track time' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('time:' || auth.uid()::text, 0));
end
$$;

CREATE FUNCTION private.lock_work_item(p_item_id uuid) RETURNS public.work_items
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.work_items;
begin
  select * into item from public.work_items where id = p_item_id for update;
  if item.id is null or not private.can_see_work_item(item) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return item;
end
$$;

CREATE TABLE public.meetings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    meeting_date date NOT NULL,
    start_time time without time zone NOT NULL,
    name text NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    notes text,
    notes_version integer DEFAULT 0 NOT NULL,
    status public.meeting_status DEFAULT 'held'::public.meeting_status NOT NULL,
    cancel_reason text,
    scheduled_for date,
    finished_at timestamp with time zone,
    CONSTRAINT meetings_cancel_reason_check CHECK (((char_length(btrim(cancel_reason)) >= 1) AND (char_length(btrim(cancel_reason)) <= 200))),
    CONSTRAINT meetings_cancelled_check CHECK (
CASE status
    WHEN 'cancelled'::public.meeting_status THEN ((cancel_reason IS NOT NULL) AND (scheduled_for IS NOT NULL) AND (finished_at IS NULL))
    ELSE (cancel_reason IS NULL)
END),
    CONSTRAINT meetings_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 120))),
    CONSTRAINT meetings_notes_check CHECK ((char_length(notes) <= 10000))
);

CREATE FUNCTION private.meeting_details(public.meetings) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$ select to_jsonb($1) - 'notes' - 'notes_version' - 'cancel_reason' $_$;

CREATE FUNCTION private.meeting_name(p_date date, p_time time without time zone) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select to_char(p_date, 'FMDD Mon YYYY') || ', ' || to_char(p_date + p_time, 'FMHH12:MI am')
$$;

CREATE FUNCTION private.meeting_register(p_project_id uuid, p_employee_id uuid, p_limit integer) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with listed as (
    select m.id, m.meeting_date, m.start_time, m.status = 'cancelled' as cancelled, p.timezone,
      row_number() over (order by m.meeting_date desc, m.start_time desc, m.id) as back
    from public.projects p
    cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
    join public.meetings m on m.project_id = p.id and m.meeting_date <= today
      and (m.status = 'cancelled' or m.finished_at is not null or m.meeting_date < today)
    where p.id = p_project_id
    order by back limit p_limit
  ),
  marks as (
    select e.id as employee, l.back, case when l.cancelled then 'not_expected'
      when a.employee_id is not null then 'attended'
      when private.was_active_on(e.start_date, e.archived_at, l.meeting_date, l.timezone) then 'missed'
      else 'not_expected' end as mark
    from listed l
    join public.employees e on e.project_id = p_project_id and (p_employee_id is null or e.id = p_employee_id)
    left join public.attendance a on a.meeting_id = l.id and a.employee_id = e.id
  ),
  totals as (
    select employee, jsonb_agg(mark order by back desc) as marks,
      count(*) filter (where mark = 'attended') as attended,
      count(*) filter (where mark <> 'not_expected') as expected
    from marks group by employee
  )
  select jsonb_build_object(
    'threshold', p.low_attendance_threshold,
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('day', l.meeting_date,
      'start_time', to_char(l.start_time, 'HH24:MI'), 'cancelled', l.cancelled) order by l.back desc) from listed l), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', case when private.is_guest_project(p_project_id) then null else e.employee_id end,
        'archived', e.status = 'archived', 'moved', e.moved_to is not null, 'marks', coalesce(t.marks, '[]'::jsonb),
        'attended', coalesce(t.attended, 0), 'expected', coalesce(t.expected, 0),
        'percent', private.attendance_percent(t.attended, t.expected),
        'low', coalesce(private.attendance_percent(t.attended, t.expected) < p.low_attendance_threshold, false)))
      from public.employees e left join totals t on t.employee = e.id
      where e.project_id = p.id and (p_employee_id is null or e.id = p_employee_id)
        and (e.status = 'active' or t.expected > 0)), '[]'::jsonb))
  from public.projects p where p.id = p_project_id
$$;

CREATE FUNCTION private.meetings_today(p_project_id uuid, p_today date) RETURNS TABLE(start_time time without time zone, status text, meeting_id uuid)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select d.start_time, d.status, null::uuid
  from private.schedule_days(p_project_id, p_today, p_today, p_today) as d where d.status = 'not_started'
  union all
  select m.start_time, case when m.status = 'cancelled' then 'cancelled'
    when m.finished_at is not null then 'done' else 'in_progress' end, m.id
  from public.meetings m where m.project_id = p_project_id and m.meeting_date = p_today
$$;

CREATE FUNCTION private.member_level(p_profile_id uuid, p_project_id uuid) RETURNS public.access_level
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case p.role
    when 'super_admin' then 'manage'::public.access_level
    when 'admin' then (select a.level from public.project_access a
      where a.profile_id = p.id and a.project_id = p_project_id and (p.left_on is null or p.left_on >= private.org_today()))
    when 'employee' then (select a.level from public.project_access a
      join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
        and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
      where a.profile_id = p.id and a.project_id = p_project_id)
  end
  from public.profiles p where p.id = p_profile_id
$$;

CREATE FUNCTION private.minutes_by_day(p_started_at timestamp with time zone, p_ended_at timestamp with time zone, p_zone text) RETURNS TABLE(day date, minutes integer)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select d::date, (extract(epoch from
    least(p_ended_at, (d + interval '1 day') at time zone p_zone) - greatest(p_started_at, d at time zone p_zone)) / 60)::integer
  from generate_series(
    (p_started_at at time zone p_zone)::date::timestamp,
    ((p_ended_at - interval '1 minute') at time zone p_zone)::date::timestamp,
    interval '1 day') as d
$$;

CREATE TABLE public.attention_settings (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    show_tips boolean DEFAULT true NOT NULL,
    morning_email boolean DEFAULT false NOT NULL,
    unread_since timestamp with time zone DEFAULT now() NOT NULL,
    panel_session text,
    morning_sent_on date,
    CONSTRAINT attention_settings_panel_session_check CHECK ((char_length(panel_session) <= 100))
);

CREATE FUNCTION private.my_attention_settings() RETURNS public.attention_settings
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  row public.attention_settings;
begin
  insert into public.attention_settings (profile_id) values (auth.uid()) on conflict (profile_id) do nothing;
  select * into row from public.attention_settings where profile_id = auth.uid();
  return row;
end
$$;

CREATE FUNCTION private.my_employee_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.id from public.employees e
  join public.profiles p on p.id = e.profile_id
  where p.id = (select auth.uid()) and p.role::text = 'employee' and e.status = 'active'
    and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
$$;

CREATE FUNCTION private.my_github_id() RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select github_user_id from public.github_accounts where employee_id = private.my_employee_id() $$;

CREATE FUNCTION private.my_project_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select project_id from public.employees where id = private.my_employee_id() $$;

CREATE FUNCTION private.my_running_entry() RETURNS public.time_entries
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  entry public.time_entries;
begin
  perform private.lock_my_time();
  select * into entry from public.time_entries where profile_id = auth.uid() and ended_at is null;
  if not found then
    raise exception 'you are not clocked in' using errcode = 'PT409';
  end if;
  return entry;
end
$$;

CREATE FUNCTION private.my_weeks() RETURNS TABLE(employee_id uuid, project_name text, week_start date, due_on date, status text, report_id uuid, late boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select distinct on (w.week_start) e.id, p.name, w.week_start, w.due_on, w.status, w.report_id, w.late
  from public.employees e
  join public.projects p on p.id = e.project_id
  cross join lateral private.report_weeks(e.project_id, e.id) as w
  where e.id in (select private.records_of(private.my_employee_id()))
  order by w.week_start desc, w.report_id is null, w.status = 'optional', e.moved_to is not null, e.created_at desc
$$;

CREATE FUNCTION private.my_zone() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(
    (select timezone from public.time_settings where profile_id = auth.uid()),
    (select timezone from public.projects where id = private.my_project_id()),
    'Asia/Kolkata')
$$;

CREATE FUNCTION private.new_work_item(p_project_id uuid, p_title text, p_details text, p_assignee_id uuid, p_due_on date, p_blocker_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  project public.projects;
  item_id uuid;
begin
  select * into project from public.projects where id = p_project_id;
  if project.id is null or not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if project.archived then
    raise exception 'Project is archived' using errcode = 'PT409';
  end if;
  if not private.is_assignable(p_assignee_id, p_project_id) then
    raise exception 'Cannot be asked here' using errcode = 'PT422';
  end if;
  if p_due_on is not null and p_due_on < private.project_today(p_project_id) then
    raise exception 'Due date in the past' using errcode = 'PT422';
  end if;
  insert into public.work_items (project_id, title, details, created_by, assignee_id, due_on, blocker_id)
  values (p_project_id, btrim(p_title), nullif(btrim(p_details), ''), auth.uid(), p_assignee_id,
    coalesce(p_due_on, private.add_working_days(private.project_today(p_project_id), project.work_due_days)), p_blocker_id)
  returning id into item_id;
  perform private.work_event(item_id, 'created', 'open', p_assignee_id, null);
  return item_id;
end
$$;

CREATE FUNCTION private.next_meeting(p_project_id uuid, p_today date) RETURNS TABLE(day date, start_time time without time zone)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select d.day, d.start_time from private.scheduled_dates(p_project_id, p_today + 1, p_today + 31) as d
  order by d.day limit 1
$$;

CREATE FUNCTION private.on_auth_identity_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.create_profile_for(new.user_id);
  perform private.sync_employee_link(new.user_id);
  perform private.use_manager_invite(new.user_id);
  return null;
end
$$;

CREATE FUNCTION private.on_auth_user_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.create_profile_for(new.id);
  perform private.sync_employee_link(new.id);
  perform private.use_manager_invite(new.id);
  return null;
end
$$;

CREATE FUNCTION private.on_employee_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op <> 'INSERT' and old.profile_id is not null then
    perform private.sync_employee_link(old.profile_id);
  end if;
  if tg_op <> 'DELETE' and new.email is not null then
    perform pg_advisory_xact_lock(hashtextextended(new.email, 0));
    perform private.sync_employee_link(p.id) from public.profiles p where p.email = new.email;
  end if;
  return null;
end
$$;

CREATE FUNCTION private.on_file_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('file.added', 'file', new.id, new.project_id, null, private.file_details(new));
  elsif tg_op = 'UPDATE' then
    perform private.write_audit('file.edited', 'file', new.id, new.project_id,
      private.file_details(old), private.file_details(new));
  else
    perform private.write_audit('file.deleted', 'file', old.id, old.project_id, private.file_details(old), null);
  end if;
  return null;
end
$$;

CREATE FUNCTION private.org_today() RETURNS date
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select (now() at time zone 'Asia/Kolkata')::date $$;

CREATE FUNCTION private.pause_schedule() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  perform private.set_schedule(new.id, s.weekdays, s.start_time) from (
    select weekdays, start_time from public.project_schedules
    where project_id = new.id order by effective_from desc limit 1) as s;
  return null;
end
$$;

CREATE FUNCTION private.people_projects() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select id from public.projects where private.member_level(auth.uid(), id) is not null $$;

CREATE FUNCTION private.person_name(p_profile_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(
    (select e.full_name from public.employees e where e.profile_id = p.id or e.email = p.email
      order by (e.profile_id = p.id) desc nulls last, e.created_at desc limit 1),
    p.full_name, p.email)
  from public.profiles p where p.id = p_profile_id
$$;

CREATE FUNCTION private.prepare_attendance() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  select m.project_id into new.project_id from public.meetings m
    where m.id = new.meeting_id and m.status = 'held';
  if new.project_id is null then
    raise exception 'there is no such meeting, or it was cancelled' using errcode = '23503';
  end if;
  new.marked_at := now();
  new.marked_by := auth.uid();
  return new;
end
$$;

CREATE FUNCTION private.prepare_employee() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.updated_at := now();
  -- Closed for good. Only the database's own functions keep its name and ID in step.
  if tg_op = 'UPDATE' and current_user in ('anon', 'authenticated') and old.moved_to is not null then
    raise exception 'this person moved to another project' using errcode = '42501';
  end if;
  new.email := nullif(lower(btrim(new.email)), '');
  if new.start_date is null then
    select (new.created_at at time zone p.timezone)::date into new.start_date
    from public.projects p where p.id = new.project_id;
  end if;
  if new.left_on is not null then
    new.archived_at := private.end_of_day(new.left_on, new.project_id);
  elsif new.status = 'active' then
    new.archived_at := null;
  elsif tg_op = 'INSERT' or old.status = 'active' then
    new.archived_at := now();
    if new.moved_on is not null then
      -- The day before is their last here.
      select (new.moved_on::timestamp at time zone p.timezone) - interval '1 second' into new.archived_at
      from public.projects p where p.id = new.project_id;
    end if;
  end if;
  return new;
end
$$;

CREATE FUNCTION private.prepare_to_do() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.project_id is not null and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id) then
    perform private.check_time_target(new.project_id, null);
  end if;
  new.done_at := case when not new.done then null when tg_op = 'UPDATE' and old.done then old.done_at else now() end;
  return new;
end
$$;

CREATE FUNCTION private.project_day_start(p_project_id uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select (private.project_today(p_project_id)::timestamp at time zone p.timezone) from public.projects p where p.id = p_project_id $$;

CREATE FUNCTION private.project_level(p_profile_id uuid, p_project_id uuid) RETURNS public.access_level
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case p.role
    when 'super_admin' then 'manage'::public.access_level
    when 'admin' then (select a.level from public.project_access a
      where a.profile_id = p.id and a.project_id = p_project_id and (p.left_on is null or p.left_on >= private.org_today()))
    when 'employee' then coalesce((select a.level from public.project_access a
      join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
        and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
      where a.profile_id = p.id and a.project_id = p_project_id), private.guest_level(p.id, p_project_id))
  end
  from public.profiles p where p.id = p_profile_id
$$;

CREATE FUNCTION private.project_today(p_project_id uuid) RETURNS date
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select (now() at time zone timezone)::date from public.projects where id = p_project_id $$;

CREATE FUNCTION private.publishes_knowledge(p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select case when p_project_id is null then private.is_admin() else private.member_level(auth.uid(), p_project_id) is not null end $$;

CREATE FUNCTION private.readable_repositories() RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.viewable_repositories()
  union
  select lower(r.full_name) from public.project_repositories r
  join public.employees e on e.project_id = r.project_id where e.id = private.my_employee_id()
$$;

CREATE FUNCTION private.reads_knowledge(p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when p_project_id is null then private.is_member()
    else private.member_level(auth.uid(), p_project_id) is not null
      or exists (select 1 from public.employees e where e.id = private.my_employee_id() and e.project_id = p_project_id)
  end
$$;

CREATE FUNCTION private.records_of(p_employee_id uuid) RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.id from public.employees e
  where e.person_id = (select person_id from public.employees where id = p_employee_id)
$$;

CREATE FUNCTION private.remove_access() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.project_access where profile_id = new.id;
  return null;
end
$$;

CREATE FUNCTION private.remove_guest_access() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.employees e join public.profiles p on p.id = e.profile_id and p.role = 'employee'
      where e.profile_id = old.profile_id and e.project_id = old.project_id and e.status = 'active') then
    delete from public.project_access where profile_id = old.profile_id and project_id <> old.project_id;
  end if;
  return null;
end
$$;

CREATE FUNCTION private.remove_lead_level() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.project_access a using public.profiles p
  where a.profile_id = old.profile_id and p.id = a.profile_id and p.role = 'employee'
    and (a.project_id = old.project_id or old.status = 'active');
  return null;
end
$$;

CREATE FUNCTION private.report_period(p_period text, p_from date, p_to date, p_today date, p_start_date date, OUT from_date date, OUT to_date date) RETURNS record
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select
    case p_period
      when 'this-week' then week
      when 'last-week' then week - 7
      when 'this-month' then month
      when 'last-month' then (month - interval '1 month')::date
      when 'project-start' then p_start_date
      when 'custom' then p_from
    end,
    case p_period
      when 'this-week' then week + 6
      when 'last-week' then week - 1
      when 'this-month' then (month + interval '1 month')::date - 1
      when 'last-month' then month - 1
      when 'custom' then p_to
    end
  from (select date_trunc('week', p_today::timestamp)::date as week,
    date_trunc('month', p_today::timestamp)::date as month) as starts
$$;

CREATE FUNCTION private.report_weeks(p_project_id uuid, p_employee_id uuid DEFAULT NULL::uuid, p_now timestamp with time zone DEFAULT now()) RETURNS TABLE(employee_id uuid, week_start date, due_on date, status text, report_id uuid, late boolean)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with people as (
    select e.id, e.person_id, clock.today, p.report_due_weekday,
      (e.archived_at at time zone p.timezone)::date as left_on,
      case when p.weekly_reports and not p.archived then greatest(e.start_date, p.reports_from) end as begins
    from public.projects p
    join public.employees e on e.project_id = p.id
    cross join lateral (select (p_now at time zone p.timezone)::date as today) as clock
    where p.id = p_project_id and (p_employee_id is null or e.id = p_employee_id)
  ),
  weeks as (
    select person.id, day::date as week_start
    from people person
    cross join lateral generate_series(private.week_of(person.begins)::timestamp,
      private.week_of(least(person.today, person.left_on))::timestamp, interval '1 week') as day
    union
    select r.employee_id, r.week_start from public.weekly_reports r join people person on person.id = r.employee_id
  )
  select w.id, w.week_start, due.due_on,
    case
      when r.status = 'submitted' then case when r.late then 'late' else 'submitted' end
      when r.status is not null then r.status::text
      when w.week_start < person.begins or w.week_start + 6 > person.left_on then 'optional'
      -- They already reported on this week to the project they were on before, or went to.
      when exists (select 1 from public.weekly_reports other join public.employees o on o.id = other.employee_id
        where o.person_id = person.person_id and o.id <> person.id and other.week_start = w.week_start
          and other.status <> 'draft') then 'optional'
      when person.today > due.due_on then 'missing'
      else 'due'
    end, r.id, r.late
  from weeks w
  join people person on person.id = w.id
  left join public.weekly_reports r on r.employee_id = w.id and r.week_start = w.week_start
  cross join lateral (select coalesce(r.due_on, w.week_start + 6 + person.report_due_weekday) as due_on) as due
$$;

CREATE FUNCTION private.return_work_items(p_profile_id uuid, p_last_day date) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.work_items;
begin
  for item in
    select * from public.work_items
    where assignee_id = p_profile_id and created_by <> p_profile_id and state in ('open', 'in_progress')
    for update
  loop
    perform private.after_work_state(item, 'cancelled');
    update public.work_items set assignee_id = item.created_by, state = 'open', updated_at = now() where id = item.id;
    insert into public.work_item_events (item_id, actor_id, kind, state, assignee_id, note)
    values (item.id, auth.uid(), 'returned', 'open', item.created_by,
      'Returned to ' || private.person_name(item.created_by) || ' because ' || private.person_name(p_profile_id)
        || ' left. Their last working day was ' || to_char(p_last_day, 'FMDD Mon YYYY') || '.');
  end loop;
end
$$;

CREATE FUNCTION private.review_requests_left(p_employee_id uuid) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select greatest(0, 10 - count(*))::integer from public.review_requests
  where requester_id in (select private.records_of(p_employee_id)) and email_status <> 'failed' and source = 'app'
    and requested_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
$$;

CREATE FUNCTION private.save_invite_access(p_invite_id uuid, p_access jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if jsonb_typeof(coalesce(p_access, '[]')) <> 'array' or exists (
    select 1 from jsonb_array_elements(coalesce(p_access, '[]')) as item
    where jsonb_typeof(item) <> 'object' or item ->> 'level' not in ('view', 'manage') or not exists (
      select 1 from public.projects p where p.id::text = item ->> 'project_id' and not p.archived))
  then
    raise exception 'choose open projects, each with View or Edit' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct item ->> 'project_id') from jsonb_array_elements(coalesce(p_access, '[]')) as item) then
    raise exception 'each project once' using errcode = '22023';
  end if;
  delete from public.manager_invite_access where invite_id = p_invite_id;
  insert into public.manager_invite_access (invite_id, project_id, level)
  select p_invite_id, (item ->> 'project_id')::uuid, (item ->> 'level')::public.access_level
  from jsonb_array_elements(coalesce(p_access, '[]')) as item;
end
$$;

CREATE FUNCTION private.save_leaver_note(p_employee_id uuid, p_profile_id uuid, p_note text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  delete from public.leaver_notes where employee_id = p_employee_id or profile_id = p_profile_id;
  insert into public.leaver_notes (employee_id, profile_id, note)
  select p_employee_id, p_profile_id, btrim(p_note) where nullif(btrim(p_note), '') is not null;
$$;

CREATE FUNCTION private.schedule_days(p_project_id uuid, p_from date, p_to date, p_today date) RETURNS TABLE(day date, start_time time without time zone, status text, meeting_id uuid)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(d.day, linked.scheduled_for), coalesce(linked.start_time, d.start_time),
    coalesce(linked.status::text, other.status::text,
      case when d.day < p_today then 'not_recorded' else 'not_started' end),
    coalesce(linked.id, other.id)
  from private.scheduled_dates(p_project_id, p_from, p_to) as d
  full join (
    select * from public.meetings m
    where m.project_id = p_project_id and m.scheduled_for <= p_to
      and (p_from is null or m.scheduled_for >= p_from)
  ) as linked on linked.scheduled_for = d.day
  left join lateral (
    select m.id, m.status from public.meetings m
    where linked.id is null and d.day < p_today
      and m.project_id = p_project_id and m.meeting_date = d.day and m.scheduled_for is null
    order by m.start_time limit 1
  ) as other on true
$$;

CREATE FUNCTION private.scheduled_dates(p_project_id uuid, p_from date, p_to date) RETURNS TABLE(day date, start_time time without time zone)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select d.day::date, v.start_time
  from (
    select s.*, lead(s.effective_from) over (order by s.effective_from) as next_from
    from public.project_schedules s where s.project_id = p_project_id
  ) as v
  cross join lateral generate_series(
    greatest(v.effective_from, p_from)::timestamp, least(v.next_from - 1, p_to)::timestamp, interval '1 day') as d (day)
  where not v.paused and extract(isodow from d.day)::smallint = any (v.weekdays)
$$;

CREATE FUNCTION private.sees_knowledge_page(p_page_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.knowledge_pages p
    where p.id = p_page_id and private.reads_knowledge(p.project_id) and (not p.archived or private.publishes_knowledge(p.project_id))
  )
$$;

CREATE FUNCTION private.sees_projects() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.is_admin() or coalesce(private.can_view_project(private.my_project_id()), false) $$;

CREATE FUNCTION private.set_schedule(p_project_id uuid, p_weekdays smallint[], p_start_time time without time zone) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  today date := private.project_today(p_project_id);
  project public.projects;
  latest public.project_schedules;
  days smallint[] := array(select distinct unnest(p_weekdays) order by 1);
begin
  select * into strict project from public.projects where id = p_project_id;
  select * into latest from public.project_schedules
    where project_id = p_project_id order by effective_from desc limit 1;
  if latest is null and cardinality(days) = 0 then return; end if;
  if latest.effective_from <= today
    and (latest.weekdays, latest.start_time, latest.paused) is not distinct from (days, p_start_time, project.archived)
  then return; end if;

  delete from public.project_schedules
    where project_id = p_project_id and effective_from >= greatest(today, project.start_date);
  insert into public.project_schedules (project_id, effective_from, weekdays, start_time, paused)
  values (p_project_id, greatest(today, project.start_date), days, p_start_time, project.archived);
end
$$;

CREATE FUNCTION private.start_weekly_reports() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' or (new.weekly_reports and not new.archived and (old.archived or not old.weekly_reports)) then
    new.reports_from := (now() at time zone new.timezone)::date;
  end if;
  return new;
end
$$;

CREATE TABLE public.review_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    pull_request_id uuid NOT NULL,
    requester_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    email_status text DEFAULT 'sending'::text NOT NULL,
    resend_id text,
    cancelled_at timestamp with time zone,
    source text DEFAULT 'app'::text NOT NULL,
    CONSTRAINT review_requests_check CHECK ((requester_id <> reviewer_id)),
    CONSTRAINT review_requests_email_status_check CHECK ((email_status = ANY (ARRAY['sending'::text, 'sent'::text, 'delivered'::text, 'bounced'::text, 'complaint'::text, 'failed'::text, 'skipped'::text]))),
    CONSTRAINT review_requests_source_check CHECK ((source = ANY (ARRAY['app'::text, 'github'::text])))
);

CREATE FUNCTION private.still_waiting(p_request public.review_requests) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_request.cancelled_at is null and p_request.email_status <> 'failed' and not exists (
    select 1 from public.pr_reviews v
    where v.pull_request_id = p_request.pull_request_id and v.reviewer_id = private.github_id_of(p_request.reviewer_id)
      and v.submitted_at >= p_request.requested_at)
$$;

CREATE FUNCTION private.super_admin_email() RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 'sandeshgv@nasken.ai'::text $$;

CREATE FUNCTION private.sync_earlier_records() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.employees set full_name = new.full_name, employee_id = new.employee_id
  where person_id = new.person_id and moved_to is not null;
  return null;
end
$$;

CREATE FUNCTION private.sync_employee_link(p_profile_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account public.profiles;
  linked public.employees;
  target public.employees;
begin
  -- Someone can sign in at the moment an admin adds them. Taking turns on the
  -- email makes the later of the two see the other.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.profiles where id = p_profile_id and email is not null;
  select * into account from public.profiles where id = p_profile_id for update;
  if not found then return; end if;

  if account.role in ('pending', 'rejected', 'employee') and private.has_verified_google(account.id, account.email) then
    select * into target from public.employees where email = account.email and status = 'active';
  end if;
  select * into linked from public.employees where profile_id = account.id;
  -- A leaver keeps their record until they join again.
  if target.id is null and linked.left_on is not null then
    return;
  end if;

  if linked.id is distinct from target.id then
    if linked.id is not null then
      update public.employees set profile_id = null where id = linked.id;
      perform private.write_audit('employee.unlinked', 'employee', linked.id, linked.project_id, null, null);
    end if;
    if target.id is not null then
      update public.employees set profile_id = account.id where id = target.id;
      perform private.write_audit('employee.linked', 'employee', target.id, target.project_id, null, null);
    end if;
  end if;

  if target.id is not null then
    update public.profiles set role = 'employee' where id = account.id and role <> 'employee';
  elsif account.role = 'employee' then
    update public.profiles set role = 'pending' where id = account.id;
  end if;
end
$$;

CREATE FUNCTION private.this_minute() RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select date_trunc('minute', now()) $$;

CREATE FUNCTION private.timeline_items(p_from date, p_to date, p_kinds text[] DEFAULT NULL::text[]) RETURNS TABLE(kind text, id text, profile_id uuid, project_id uuid, project text, start_at timestamp with time zone, end_at timestamp with time zone, day date, last_day date, note text, title text, status text, link text, location text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with me as (
    select auth.uid() as id, zone, p_from::timestamp at time zone zone as range_start, (p_to + 1)::timestamp at time zone zone as range_end,
      (select e.start_date from public.employees e where e.id = private.my_employee_id()) as joined
    from (select private.my_zone() as zone) as z
    where private.is_member() and private.check_time_range(p_from, p_to)
  ),
  viewable as (select private.viewable_projects() as id),
  places as (
    select p.*, p.id in (select id from viewable) as can_view, p.id is not distinct from private.my_project_id() as mine
    from public.projects p where not p.archived and (p.id = private.my_project_id() or p.id in (select id from viewable))
  ),
  meetings as (
    select p.id as project_id, p.name, p.timezone, p.can_view, m.id, m.meeting_date as day, m.start_time, m.status::text as status
    from places p join public.meetings m on m.project_id = p.id and m.meeting_date between p_from - 1 and p_to + 1
    union all
    select p.id, p.name, p.timezone, p.can_view, null, d.day, d.start_time,
      case when d.day < private.project_today(p.id) then 'not_recorded' else 'scheduled' end
    from places p cross join lateral private.scheduled_dates(p.id, p_from - 1, p_to + 1) d
    where not exists (select 1 from public.meetings m where m.project_id = p.id
      and (m.scheduled_for = d.day or m.scheduled_for is null and m.meeting_date = d.day and d.day < private.project_today(p.id)))
  ),
  -- The end of the week, and then the project's own number of days.
  weeks as (
    select p.*, w::date as week_start, w::date + 6 + p.report_due_weekday as due_on
    from places p cross join me
    cross join lateral generate_series(private.week_of(p_from)::timestamp - interval '2 weeks', p_to::timestamp, interval '1 week') as w
    where p.weekly_reports and w::date + 6 >= case when p.mine then greatest(p.reports_from, me.joined) else p.reports_from end
  ),
  items as (
    select 'time' as kind, e.id::text as id, e.profile_id, e.project_id, p.name as project, e.started_at as start_at,
      -- A clock someone forgot to stop is drawn up to where it stops counting.
      case when e.ended_at is null and stops.at < now() then stops.at else e.ended_at end as end_at,
      null::date as day, null::date as last_day, e.note, case when e.profile_id = me.id then l.name end as title,
      case when e.kind = 'break' then 'break' when e.ended_at is null then 'running' end as status, null::text as link, null::text as location
    from me join public.time_entries e on e.started_at < me.range_end and e.started_at > me.range_start - interval '1 day'
      and coalesce(e.ended_at, now()) > me.range_start
    left join public.projects p on p.id = e.project_id
    left join public.time_labels l on l.id = e.label_id
    cross join lateral (select private.clock_limit(min(s.started_at), me.zone) as at
      from public.time_entries s where s.shift_id = e.shift_id and s.profile_id = e.profile_id) as stops
    where (p_kinds is null or 'time' = any (p_kinds)) and (e.profile_id = me.id or e.kind = 'work' and e.ended_at is not null
      and private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with))
    union all
    select 'event', e.id::text, e.profile_id, case when shown.all_of_it then e.project_id end, case when shown.all_of_it then p.name end,
      e.start_at, e.end_at, e.starts_on, e.ends_on, case when shown.all_of_it then e.notes end, case when shown.all_of_it then e.title end,
      case when not shown.all_of_it then 'busy' end, null, case when shown.all_of_it then e.location end
    from me join public.events e on e.start_at < me.range_end and e.end_at > me.range_start or e.starts_on <= p_to and e.ends_on >= p_from
    cross join lateral (select e.profile_id = me.id or not private.is_only_busy(e.profile_id, e.sharing, e.as_busy) as all_of_it) as shown
    left join public.projects p on p.id = e.project_id
    where e.profile_id = me.id or private.is_shared(e.profile_id, 'event', e.sharing, e.shared_with)
    union all
    select 'to_do', t.id::text, t.profile_id, t.project_id, p.name, null, null, t.due_on, t.due_on, t.notes, t.title,
      case when t.done then 'done' end, case when t.profile_id = me.id then '/to-dos' end, null
    from me join public.to_dos t on t.due_on between p_from and p_to
    left join public.projects p on p.id = t.project_id
    where t.profile_id = me.id or private.is_shared(t.profile_id, 'to_do', t.sharing, t.shared_with)
    union all
    select 'meeting', coalesce(m.id::text, m.project_id || ' ' || m.day), null, m.project_id, m.name, at.start_at, null, null, null, null, null,
      m.status, case when m.can_view then coalesce('/meetings/' || m.id, '/projects/' || m.project_id) else '/my/attendance' end, null
    from me cross join meetings m
    cross join lateral (select (m.day + m.start_time) at time zone m.timezone as start_at) as at
    where at.start_at >= me.range_start and at.start_at < me.range_end and (m.can_view or m.day >= me.joined)
    union all
    select 'report', w.id || ' ' || w.week_start, null, w.id, w.name, null, null, w.due_on, w.due_on, null, null,
      case when w.mine then coalesce(r.status, 'due') else 'team' end,
      case when not w.mine then '/projects/' || w.id || '/weekly-reports' when r.status is not null then '/my/reports/' || w.week_start end, null
    from weeks w left join private.my_weeks() r on w.mine and r.week_start = w.week_start
    where w.due_on between p_from and p_to and (p_kinds is null or 'report' = any (p_kinds))
  )
  select * from items
$$;

CREATE FUNCTION private.touch_file() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$ begin new.updated_at := now(); return new; end $$;

CREATE FUNCTION private.use_manager_invite(p_profile_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account public.profiles;
  invite public.manager_invites;
begin
  -- The same lock as sync_employee_link and invite_manager, so a sign-in and a new invite see each other.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.profiles where id = p_profile_id and email is not null;
  select * into account from public.profiles where id = p_profile_id for update;
  if not found or account.role <> 'pending' or not private.has_verified_google(account.id, account.email) then
    return;
  end if;
  -- An email can't be both an employee and a manager.
  if exists (select 1 from public.employees where email = account.email and status = 'active') then
    return;
  end if;
  select * into invite from public.manager_invites
    where email = account.email and used_at is null and revoked_at is null and expires_at > now() for update;
  if not found then
    return;
  end if;
  perform private.accept_manager_invite(invite, account.id);
end
$$;

CREATE FUNCTION private.viewable_projects() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select id from public.projects where private.can_view_project(id) $$;

CREATE FUNCTION private.viewable_repositories() RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select lower(full_name) from public.project_repositories where project_id in (select private.viewable_projects()) $$;

CREATE FUNCTION private.waiting_requests(p_project_id uuid) RETURNS TABLE(pull_request_id uuid, requester_id uuid, reviewer_id uuid, since timestamp with time zone)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select q.pull_request_id, q.requester_id, q.reviewer_id, min(q.requested_at)
  from public.review_requests q
  join public.pull_requests p on p.id = q.pull_request_id and p.state = 'open'
  where q.project_id = p_project_id and q.email_status <> 'failed' and q.cancelled_at is null
    -- Nobody waits for someone whose last working day is over, even before the daily job cancels it.
    and not exists (select 1 from public.employees e where e.id = q.reviewer_id and e.left_on < private.project_today(e.project_id))
    and not exists (
    select 1 from public.pr_reviews v
    where v.pull_request_id = p.id and v.reviewer_id = private.github_id_of(q.reviewer_id) and v.submitted_at >= q.requested_at)
  group by 1, 2, 3
$$;

CREATE FUNCTION private.was_active_on(p_start_date date, p_archived_at timestamp with time zone, p_date date, p_timezone text) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select p_start_date <= p_date
    and (p_archived_at is null or (p_archived_at at time zone p_timezone)::date >= p_date)
$$;

CREATE FUNCTION private.week_of(p_date date) RETURNS date
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select date_trunc('week', p_date::timestamp)::date $$;

CREATE FUNCTION private.work_event(p_item_id uuid, p_kind text, p_state text, p_assignee uuid, p_note text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.work_item_events (item_id, actor_id, kind, state, assignee_id, note)
  values (p_item_id, auth.uid(), p_kind, p_state, p_assignee, nullif(btrim(p_note), ''))
$$;

CREATE FUNCTION private.work_item_json(p_item public.work_items) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'id', p_item.id,
    'project_id', p_item.project_id,
    'project', p.name,
    'title', p_item.title,
    'details', p_item.details,
    'created_by', p_item.created_by,
    'creator', private.person_name(p_item.created_by),
    'assignee_id', p_item.assignee_id,
    'assignee', private.person_name(p_item.assignee_id),
    'due_on', p_item.due_on,
    'state', p_item.state,
    'decline_reason', p_item.decline_reason,
    'blocker_id', p_item.blocker_id,
    'created_at', p_item.created_at,
    'updated_at', p_item.updated_at,
    'closed_at', p_item.closed_at,
    'overdue', p_item.state in ('open', 'in_progress') and p_item.due_on < today,
    'days_overdue', case when p_item.state in ('open', 'in_progress') and p_item.due_on < today then today - p_item.due_on end)
  from public.projects p, lateral (select private.project_today(p.id) as today) t
  where p.id = p_item.project_id
$$;

CREATE FUNCTION private.works_on(p_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.member_level(auth.uid(), p_project_id) is not null
    or exists (select 1 from public.employees e where e.id = private.my_employee_id() and e.project_id = p_project_id)
$$;

CREATE FUNCTION private.write_audit(p_action text, p_entity text, p_entity_id uuid, p_related_id uuid, p_before jsonb, p_after jsonb) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.audit_log (actor_id, action, entity, entity_id, related_id, before, after)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_related_id, p_before, p_after)
$$;

CREATE FUNCTION private.zone_of(p_profile_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(
    (select t.timezone from public.time_settings t where t.profile_id = p_profile_id),
    (select p.timezone from public.employees e join public.projects p on p.id = e.project_id
     where e.profile_id = p_profile_id and e.left_on is null order by e.created_at desc limit 1),
    'Asia/Kolkata')
$$;

CREATE FUNCTION public.accept_knowledge_answer(p_answer_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  page uuid;
begin
  select q.page_id into page from public.knowledge_answers a join public.knowledge_questions q on q.id = a.question_id where a.id = p_answer_id;
  if page is null or not private.sees_knowledge_page(page) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  perform private.lock_knowledge_page(page);
  update public.knowledge_answers set accepted_at = coalesce(accepted_at, now()), accepted_by = coalesce(accepted_by, auth.uid())
  where id = p_answer_id;
end
$$;

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    email text NOT NULL,
    full_name text,
    organisation text,
    request_reason text,
    role public.user_role DEFAULT 'pending'::public.user_role NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    request_notified_at timestamp with time zone,
    request_delivery text,
    left_on date,
    CONSTRAINT profiles_email_check CHECK ((email = lower(email))),
    CONSTRAINT profiles_full_name_check CHECK (((char_length(full_name) >= 1) AND (char_length(full_name) <= 120))),
    CONSTRAINT profiles_organisation_check CHECK (((char_length(organisation) >= 1) AND (char_length(organisation) <= 160))),
    CONSTRAINT profiles_request_delivery_check CHECK ((request_delivery = ANY (ARRAY['sent'::text, 'delivered'::text, 'bounced'::text, 'complaint'::text, 'failed'::text]))),
    CONSTRAINT profiles_request_reason_check CHECK (((char_length(request_reason) >= 1) AND (char_length(request_reason) <= 500)))
);

CREATE FUNCTION public.access_ended_on(p public.profiles) RETURNS date
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when p.id is distinct from auth.uid() then null
    when p.role = 'admin' and p.left_on < private.org_today() then p.left_on
    when p.role = 'employee' and private.my_employee_id() is null
      then (select max(e.left_on) from public.employees e where e.profile_id = p.id and e.left_on is not null)
  end
$$;

CREATE FUNCTION public.add_work_update(p_item_id uuid, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() not in (item.created_by, item.assignee_id) then
    raise exception 'Only the creator and the assignee add updates' using errcode = '42501';
  end if;
  if nullif(btrim(p_note), '') is null or char_length(p_note) > 2000 then
    raise exception 'Write an update' using errcode = 'PT422';
  end if;
  update public.work_items set updated_at = now() where id = item.id;
  perform private.work_event(item.id, 'update', null, null, p_note);
end
$$;

CREATE FUNCTION public.answer_forgotten_clock(p_stopped timestamp without time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  running public.time_entries := private.my_running_entry();
  stopped timestamptz := date_trunc('minute', p_stopped) at time zone private.my_zone();
  last public.time_entries;
begin
  if not private.is_forgotten(running) then
    raise exception 'this clock was not forgotten' using errcode = 'PT409';
  end if;
  if stopped is null or stopped > private.this_minute()
    or stopped < (select min(started_at) from public.time_entries where shift_id = running.shift_id) then
    raise exception 'the time is before the clock started, or in the future' using errcode = 'PT422';
  end if;
  perform private.end_shift(running.shift_id, stopped);
  -- Its end was typed, not clocked.
  update public.time_entries set edited_at = now() where id = (
    select id from public.time_entries where shift_id = running.shift_id order by started_at desc limit 1) returning * into last;
  if found then
    perform private.audit_time('time.edited', null, last);
  end if;
end
$$;

CREATE FUNCTION public.answer_knowledge_question(p_question_id uuid, p_body text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  id uuid;
begin
  if not exists (select 1 from public.knowledge_questions q where q.id = p_question_id and private.sees_knowledge_page(q.page_id)) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_answers (question_id, author_id, body) values (p_question_id, auth.uid(), btrim(p_body))
  returning knowledge_answers.id into id;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.app_emails(p_project_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(to_jsonb(list) order by list.at desc, list.id), '[]'::jsonb) from (
    select l.id, l.kind::text as kind, l.recipient as address, coalesce(e.full_name, p.full_name) as name,
      coalesce(l.sent_at, l.started_at, l.created_at) as at,
      case when l.status = 'sent' then coalesce(l.delivery, 'sent') else l.status::text end as status
    from public.email_log l left join public.employees e on e.id = l.employee_id left join public.profiles p on p.id = l.profile_id
    where l.project_id = p_project_id and l.status <> 'skipped'
    union all
    select q.id, 'review', coalesce(e.email, ''), e.full_name, q.requested_at, q.email_status
    from public.review_requests q join public.employees e on e.id = q.reviewer_id
    where q.project_id = p_project_id and q.email_status <> 'skipped'
    union all
    select person.id, 'access', private.super_admin_email(), boss.full_name, person.request_notified_at, coalesce(person.request_delivery, 'sending')
    from public.profiles person left join public.profiles boss on boss.role = 'super_admin'
    where person.request_notified_at is not null and (
      exists (select 1 from public.employee_requests r where r.profile_id = person.id and r.project_id = p_project_id)
      or exists (select 1 from public.employees e where e.profile_id = person.id and e.project_id = p_project_id))
    order by at desc limit 200
  ) as list
  where private.can_manage_project(p_project_id)
$$;

CREATE FUNCTION public.approve_employee_request(p_profile_id uuid, p_full_name text, p_project_id uuid, p_employee_id text DEFAULT NULL::text, p_start_date date DEFAULT NULL::date) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  request public.employee_requests;
  added public.employees;
begin
  select * into request from public.employee_requests where profile_id = p_profile_id and status = 'open' for update;
  if not found then
    raise exception 'this request is no longer open' using errcode = 'P0002';
  end if;
  -- Both the project they asked for and the one they are added to.
  if not (private.can_decide_requests(request.project_id) and private.can_decide_requests(p_project_id)) then
    raise exception 'you cannot approve people into this project' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such active project' using errcode = '22023';
  end if;

  insert into public.employees (project_id, full_name, employee_id, email, start_date)
  values (p_project_id, btrim(p_full_name), nullif(btrim(p_employee_id), ''), request.email,
    coalesce(p_start_date, private.project_today(p_project_id)))
  returning * into added;
  if not exists (select 1 from public.employees where id = added.id and profile_id = p_profile_id) then
    raise exception 'this account no longer has a verified Google email' using errcode = '22023';
  end if;
  perform private.write_audit('employee_request.approved', 'employee', added.id, added.project_id, null, null);
  return added.id;
end
$$;

CREATE FUNCTION public.ask_knowledge_question(p_page_id uuid, p_body text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  id uuid;
begin
  if not private.sees_knowledge_page(p_page_id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_questions (page_id, asker_id, body) values (p_page_id, auth.uid(), btrim(p_body))
  returning knowledge_questions.id into id;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.assignable_people(p_project_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', private.person_name(p.id)) order by lower(private.person_name(p.id)))
    from public.profiles p where private.is_assignable(p.id, p_project_id)
  ), '[]'::jsonb);
end
$$;

CREATE FUNCTION public.attendance_report(p_project_id uuid DEFAULT NULL::uuid, p_period text DEFAULT 'all'::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_employee_id uuid DEFAULT NULL::uuid, p_include_notes boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.attendance_report(p_project_id, p_period, p_from, p_to, p_employee_id, p_include_notes, true)
  where private.sees_projects()
$$;

CREATE FUNCTION public.attention_panel_opened() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.my_attention_settings();
  update public.attention_settings set panel_session = left(auth.jwt() ->> 'session_id', 100) where profile_id = auth.uid();
end
$$;

CREATE FUNCTION public.begin_activity(p_report_id uuid, p_retry boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  report public.weekly_reports;
  account public.github_accounts;
  zone text;
  from_day date;
  until_day date;
  repositories jsonb;
  attempt public.report_activity;
begin
  select * into report from public.weekly_reports where id = p_report_id and status = 'submitted' for update;
  if not found then return null; end if;
  -- Someone who moved took their GitHub account with them.
  select * into account from public.github_accounts where employee_id in (select private.records_of(report.employee_id));
  if not found then return null; end if;
  -- What they did before the day they moved counts for the old project, and from that day for the new one.
  from_day := greatest(report.week_start, (select moved_on from public.employees where moved_to = report.employee_id));
  until_day := least(report.week_start + 7, (select moved_on from public.employees where id = report.employee_id));
  if until_day <= from_day then return null; end if;
  select p.timezone, jsonb_agg(g.full_name order by lower(g.full_name)) into zone, repositories
  from public.employees e
  join public.projects p on p.id = e.project_id
  join public.project_repositories g on g.project_id = p.id
  where e.id = report.employee_id group by p.timezone;
  if repositories is null then return null; end if;

  select * into attempt from public.report_activity where report_id = p_report_id;
  -- An attempt that has run for two minutes has died.
  if p_retry and attempt.status = 'collecting' and attempt.started_at > now() - interval '2 minutes' then
    return null;
  end if;
  if p_retry and attempt.retries >= 5 then
    raise exception 'this report was retried five times' using errcode = 'PT429';
  end if;

  insert into public.report_activity as a (report_id, retries) values (p_report_id, p_retry::int)
  on conflict (report_id) do update
    set status = 'collecting', run = gen_random_uuid(), started_at = now(), retries = a.retries + p_retry::int
  returning * into attempt;
  return jsonb_build_object('run', attempt.run, 'github_user_id', account.github_user_id,
    'from', from_day::timestamp at time zone zone,
    'until', until_day::timestamp at time zone zone,
    'repositories', repositories);
end
$$;

CREATE FUNCTION public.begin_pull_refresh(p_repo text, p_by_button boolean) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.repository_syncs as s (repo, refreshed_at) values (lower(p_repo), case when p_by_button then now() end)
  on conflict (repo) do update set status = 'syncing', run = gen_random_uuid(), started_at = now(),
      refreshed_at = case when p_by_button then now() else s.refreshed_at end
    where (s.status <> 'syncing' or s.started_at < now() - interval '2 minutes')
      and case when p_by_button then coalesce(s.refreshed_at < now() - interval '10 minutes', true)
        -- After a failure the page says so and offers Retry, so it does not try by itself.
        else s.started_at < now() - case s.status when 'failed' then interval '15 minutes' else interval '30 seconds' end end
  returning jsonb_build_object('run', run, 'since', coalesce(synced_at - interval '5 minutes', now() - interval '90 days'))
$$;

CREATE FUNCTION public.begin_pull_sync(p_repo text, p_force boolean) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.repository_syncs as s (repo) values (lower(p_repo))
  on conflict (repo) do update set status = 'syncing', run = gen_random_uuid(), started_at = now()
    -- One that has run for two minutes has died.
    where (s.status <> 'syncing' or s.started_at < now() - interval '2 minutes')
      and (p_force or s.started_at < now() - interval '15 minutes')
  returning jsonb_build_object('run', run,
    'since', coalesce(synced_at - interval '5 minutes', now() - interval '90 days'))
$$;

CREATE FUNCTION public.begin_team_email(p_sender_id uuid, p_project_id uuid, p_subject text, p_employee_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  people integer := (select count(distinct id) from unnest(p_employee_ids) as id);
  sender public.profiles;
  conversation uuid;
  saved uuid;
begin
  if private.project_level(p_sender_id, p_project_id) is distinct from 'manage' then
    raise exception 'you cannot email this team' using errcode = '42501';
  end if;
  if people = 0 or people <> (
    select count(*) from public.employees e join public.projects p on p.id = e.project_id
    where e.id = any (p_employee_ids) and e.project_id = p_project_id and e.status = 'active'
      and e.email is not null and not p.archived)
  then
    raise exception 'someone chosen cannot be emailed' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  if people > private.emails_left_today() then
    return jsonb_build_object('left', private.emails_left_today());
  end if;

  select * into sender from public.profiles where id = p_sender_id;
  insert into public.email_conversations (project_id, started_by, subject)
  values (p_project_id, p_sender_id, p_subject) returning id into conversation;
  insert into public.emails (conversation_id, direction, from_address, subject)
  values (conversation, 'sent', sender.email, p_subject) returning id into saved;
  insert into public.email_recipients (email_id, address, employee_id, token)
  select saved, e.email, e.id, encode(extensions.gen_random_bytes(16), 'hex')
  from public.employees e where e.id = any (p_employee_ids);

  return jsonb_build_object('conversation_id', conversation, 'email_id', saved,
    'sender', coalesce(nullif(trim(sender.full_name), ''), sender.email),
    'project_name', (select name from public.projects where id = p_project_id),
    'recipients', (select jsonb_agg(jsonb_build_object('id', id, 'address', address, 'token', token) order by address)
      from public.email_recipients where email_id = saved));
end
$$;

CREATE FUNCTION public.blocker(p_blocker_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  blocker public.blockers;
begin
  select * into blocker from public.blockers where id = p_blocker_id;
  if blocker.id is null or not private.works_on(blocker.project_id) then
    return null;
  end if;
  return private.blocker_json(blocker) || jsonb_build_object(
    'can_take', blocker.resolved_at is null and blocker.taken_by is null and private.is_assignable(auth.uid(), blocker.project_id),
    'can_resolve', auth.uid() = blocker.raised_by or private.can_manage_project(blocker.project_id)
      or private.is_admin() and private.can_view_project(blocker.project_id),
    'taken_item_id', (select e.item_id from public.blocker_events e where e.blocker_id = blocker.id and e.kind = 'taken'
      order by e.created_at desc limit 1),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.created_at, 'kind', e.kind, 'note', e.note, 'actor', private.person_name(e.actor_id))
        order by e.created_at, e.id)
      from public.blocker_events e where e.blocker_id = blocker.id), '[]'::jsonb));
end
$$;

CREATE FUNCTION public.calendar_feed(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person uuid := (select profile_id from public.calendar_links where token_hash = sha256(convert_to(p_token, 'UTF8')));
begin
  if person is null then
    return null;
  end if;
  -- From here on it reads as that person, so that the rules are the ones on their own timeline.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', person, 'role', 'authenticated')::text, true);
  if not private.is_member() then
    return null;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'id', i.id, 'title', i.title, 'project', i.project,
        'start', to_char(i.start_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'end', to_char(i.end_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'day', i.day, 'last_day', i.last_day, 'note', i.note, 'location', i.location)
      order by coalesce(i.start_at, i.day::timestamp at time zone 'UTC'), i.id), '[]')
    from private.timeline_items(current_date - 90, current_date + 365, '{event,to_do,meeting}') i
    where i.kind = 'event' and i.profile_id = person or i.kind = 'to_do' and i.profile_id = person and i.status is null
      or i.kind = 'meeting' and i.status in ('held', 'scheduled'));
end
$$;

CREATE FUNCTION public.calendar_link() RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select created_at from public.calendar_links where profile_id = auth.uid() and private.is_member() $$;

CREATE FUNCTION public.can_delete_employee(p_employee_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select not private.has_history(p_employee_id) where private.is_super_admin() $$;

CREATE FUNCTION public.cancel_work_item(p_item_id uuid, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() is distinct from item.created_by and not private.can_manage_project(item.project_id) then
    raise exception 'Only the creator cancels' using errcode = '42501';
  end if;
  if item.state not in ('open', 'in_progress') then
    raise exception 'Not open' using errcode = 'PT409';
  end if;
  update public.work_items set state = 'cancelled', closed_at = now(), updated_at = now() where id = item.id;
  perform private.work_event(item.id, 'cancelled', 'cancelled', null, p_note);
  perform private.after_work_state(item, 'cancelled');
end
$$;

CREATE FUNCTION public.catch_up(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  zone text := private.my_zone();
  marked timestamptz := (select caught_up_at from public.catch_up_marks where profile_id = auth.uid());
  starts timestamptz := coalesce(p_from::timestamp at time zone zone, case when p_to is null then marked end, now() - interval '7 days');
  ends timestamptz := coalesce((p_to + 1)::timestamp at time zone zone, now());
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'zone', zone,
    'from', starts,
    'to', ends,
    'caught_up_at', marked,
    'waiting_on_you', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.assignee_id = auth.uid() and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'you_wait_on', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.created_by = auth.uid() and i.assignee_id <> auth.uid()
        and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'entries', entries) order by day desc)
      from (
        select (at at time zone zone)::date as day, jsonb_agg(entry order by at desc, entry ->> 'id') as entries
        from (
          -- New items, done or declined, and escalated.
          select e.created_at as at, jsonb_build_object(
              'id', e.id, 'at', e.created_at,
              'kind', case when e.kind = 'created' then 'item_created' when e.kind = 'escalated' then 'item_escalated' else 'item_' || e.state end,
              'item_id', i.id, 'title', i.title, 'project', p.name, 'note', e.note,
              'actor', private.person_name(e.actor_id), 'creator', private.person_name(i.created_by), 'assignee', private.person_name(i.assignee_id),
              'days_overdue', case when e.kind = 'escalated' then private.project_today(i.project_id) - i.due_on end) as entry
          from public.work_item_events e
          join public.work_items i on i.id = e.item_id
          join public.projects p on p.id = i.project_id
          where e.created_at >= starts and e.created_at < ends
            and (e.kind in ('created', 'escalated') or e.kind = 'state' and e.state in ('done', 'declined'))
            and private.can_see_work_item(i)
          union all
          -- Items that became overdue: at the end of their due day, if still not done then.
          select overdue_at, jsonb_build_object(
              'id', i.id || '-overdue', 'at', overdue_at, 'kind', 'item_overdue', 'item_id', i.id, 'title', i.title, 'project', p.name,
              'creator', private.person_name(i.created_by), 'assignee', private.person_name(i.assignee_id),
              'days_overdue', private.project_today(i.project_id) - i.due_on)
          from public.work_items i
          join public.projects p on p.id = i.project_id,
          lateral (select ((i.due_on + 1)::timestamp at time zone p.timezone) as overdue_at) o
          where overdue_at >= starts and overdue_at < ends and overdue_at <= now()
            and (i.closed_at is null or i.closed_at > overdue_at) and i.state <> 'cancelled'
            and private.can_see_work_item(i)
          union all
          -- Blockers raised, taken and resolved.
          select e.created_at, jsonb_build_object(
              'id', e.id, 'at', e.created_at, 'kind', 'blocker_' || e.kind, 'blocker_id', b.id, 'title', b.what, 'project', p.name,
              'note', e.note, 'actor', private.person_name(e.actor_id))
          from public.blocker_events e
          join public.blockers b on b.id = e.blocker_id
          join public.projects p on p.id = b.project_id
          where e.created_at >= starts and e.created_at < ends and e.kind in ('raised', 'taken', 'resolved')
            and private.works_on(b.project_id)
        ) happened
        group by 1
      ) grouped), '[]'::jsonb));
end
$$;

CREATE FUNCTION public.change_manager_invite(p_invite_id uuid, p_access jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  before jsonb;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can change invites' using errcode = '42501';
  end if;
  perform 1 from public.manager_invites where id = p_invite_id and used_at is null and revoked_at is null for update;
  if not found then
    raise exception 'this invite is used or revoked' using errcode = 'PT409';
  end if;
  before := private.invite_access(p_invite_id);
  perform private.save_invite_access(p_invite_id, p_access);
  perform private.write_audit('manager_invite.changed', 'manager_invite', p_invite_id, null,
    jsonb_build_object('access', before), jsonb_build_object('access', private.invite_access(p_invite_id)));
end
$$;

CREATE FUNCTION public.claim_email(p_report_id uuid DEFAULT NULL::uuid, p_now timestamp with time zone DEFAULT now()) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.email_log;
begin
  -- Two runs at once would both count the same emails, or take the same one.
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  if private.emails_left_today(p_now) = 0 then
    return null;
  end if;

  for item in
    select * from public.email_log
    where (status = 'queued' or (status = 'failed' and started_at < p_now - interval '1 hour' and attempts < 5))
      and created_at > p_now - interval '7 days' and (p_report_id is null or report_id = p_report_id)
    order by created_at, id
  loop
    if private.is_email_wanted(item, p_now) then
      update public.email_log set status = 'sending', attempts = attempts + 1, started_at = p_now, error = null
      where id = item.id;
      return (
        select jsonb_build_object('id', item.id, 'kind', item.kind, 'recipient', item.recipient,
          'to_admin', item.profile_id is not null, 'project_id', p.id, 'project_name', p.name,
          'week_start', item.week_start, 'due_on', item.week_start + 6 + p.report_due_weekday,
          'report_id', r.id, 'author', e.full_name, 'late', r.late)
        from public.projects p
        left join public.weekly_reports r on r.id = item.report_id
        left join public.employees e on e.id = r.employee_id
        where p.id = item.project_id);
    end if;
    update public.email_log set status = 'skipped' where id = item.id;
  end loop;
  return null;
end
$$;

CREATE FUNCTION public.claim_feedback_email(p_feedback_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  f public.feedback := private.lock_feedback(p_feedback_id);
  address text;
begin
  if not private.is_super_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('feedback-emails'));
  select p.email into address from public.profiles p
  where p.id = f.sender_id and p.id <> auth.uid() and p.email is not null
    and (p.role in ('admin', 'super_admin') and (p.left_on is null or p.left_on >= private.org_today())
      or exists (select 1 from public.employees e where e.profile_id = p.id and e.status = 'active'
        and (e.left_on is null or e.left_on >= private.org_today())));
  if address is null or private.emails_left_today() < 1 then
    return null;
  end if;
  perform private.write_audit('feedback.emailed', 'feedback', f.id, f.sender_id, null, null);
  return address;
end
$$;

CREATE FUNCTION public.claim_github_reminders(p_project_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  starts timestamptz := private.project_day_start(p_project_id);
  chosen jsonb;
begin
  if not private.can_manage_project(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if (select archived from public.projects where id = p_project_id) then
    raise exception 'Project is archived' using errcode = 'PT409';
  end if;
  -- One at a time across the app, so two clicks never send twice and the daily limit holds.
  perform pg_advisory_xact_lock(hashtext('github-reminders'));
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'email', email) order by lower(full_name), id), '[]'::jsonb)
  into chosen
  from (
    select e.id, e.full_name, e.email
    from public.employees e
    where e.project_id = p_project_id and private.is_on_project_today(e) and e.email is not null
      and private.github_id_of(e.id) is null
      and not exists (
        select 1 from public.audit_log l
        where l.action = 'github.reminded' and l.entity_id = e.id and l.created_at >= starts)
    order by lower(e.full_name), e.id
    limit private.emails_left_today()
  ) due;
  perform private.write_audit('github.reminded', 'employee', (person ->> 'id')::uuid, p_project_id, null, null)
  from jsonb_array_elements(chosen) person;
  return chosen;
end
$$;

CREATE FUNCTION public.claim_knowledge_emails(p_page_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  people jsonb;
begin
  if p.required is null or p.archived or p.emailed_rules_version >= p.rules_version then
    return '[]'::jsonb;
  end if;
  perform pg_advisory_xact_lock(hashtext('knowledge-emails'));
  update public.knowledge_pages set emailed_rules_version = p.rules_version where id = p.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'email', r.email)), '[]'::jsonb) into people
  from (
    select r.id, r.email from private.knowledge_audience(p) a join public.profiles r on r.id = a.profile_id
    where r.email is not null and r.id <> auth.uid()
    order by r.id limit greatest(private.emails_left_today(), 0)
  ) r;
  insert into public.audit_log (actor_id, action, entity, entity_id, related_id)
  select auth.uid(), 'knowledge.emailed', 'knowledge_page', p.id, (x->>'id')::uuid from jsonb_array_elements(people) x;
  return people;
end
$$;

CREATE FUNCTION public.claim_request_notification() RETURNS TABLE(recipient text, requester_email text, requester_name text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.profiles
  set request_notified_at = now()
  where id = auth.uid() and role = 'pending' and request_notified_at is null
  returning private.super_admin_email(), email, full_name
$$;

CREATE FUNCTION public.claim_sign_in_email(p_employee_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id;
  if not found or not private.can_manage_project(person.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if person.email is null or person.profile_id is not null or person.status <> 'active' or exists (
    select 1 from public.audit_log l where l.action = 'employee_invite.emailed' and l.entity_id = person.id
      and l.created_at > now() - interval '1 day')
    or not private.claim_invite_email('employee_invite.emailed', 'employee', person.id, person.project_id)
  then
    return null;
  end if;
  return jsonb_build_object('email', person.email, 'name', person.full_name,
    'project', (select name from public.projects where id = person.project_id));
end
$$;

CREATE FUNCTION public.clock_in(p_project_id uuid DEFAULT NULL::uuid, p_label_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.lock_my_time();
  perform private.check_time_target(p_project_id, p_label_id);
  if exists (select 1 from public.time_entries where profile_id = auth.uid() and ended_at is null) then
    raise exception 'you are already clocked in' using errcode = 'PT409';
  end if;
  insert into public.time_entries (profile_id, shift_id, kind, project_id, label_id, started_at)
  values (auth.uid(), gen_random_uuid(), 'work', p_project_id, p_label_id, private.this_minute());
end
$$;

CREATE FUNCTION public.clock_out() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  running public.time_entries := private.my_running_entry();
  started timestamptz;
begin
  if private.is_forgotten(running) then
    raise exception 'first say when you stopped' using errcode = 'PT409';
  end if;
  select min(started_at) into started from public.time_entries where shift_id = running.shift_id;
  perform private.end_shift(running.shift_id, private.this_minute());
  return jsonb_build_object('from', (started at time zone private.my_zone())::date, 'to', (now() at time zone private.my_zone())::date);
end
$$;

CREATE FUNCTION public.confirm_knowledge_page(p_page_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id;
  if p.id is null or not private.sees_knowledge_page(p.id) or p.archived then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_confirmations (page_id, profile_id, version) values (p.id, auth.uid(), p.version)
  on conflict do nothing;
end
$$;

CREATE FUNCTION public.connect_github(p_profile_id uuid, p_github_user_id bigint, p_login text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
begin
  select * into person from public.employees where profile_id = p_profile_id and status = 'active';
  if not found then
    raise exception 'only an employee can connect a GitHub account' using errcode = '42501';
  end if;
  -- Someone who left and came back has a new record. The old one lets go.
  delete from public.github_accounts g using public.employees e
  where g.github_user_id = p_github_user_id and e.id = g.employee_id and e.status = 'archived';
  if exists (select 1 from public.github_accounts
             where github_user_id = p_github_user_id and employee_id <> person.id) then
    raise exception 'this GitHub account belongs to another employee' using errcode = 'PT409';
  end if;
  insert into public.github_accounts (employee_id, github_user_id, login)
  values (person.id, p_github_user_id, p_login)
  on conflict (employee_id) do update
    set github_user_id = excluded.github_user_id, login = excluded.login, connected_at = now();
  -- The secret key has no user, so the person is named here.
  insert into public.audit_log (actor_id, action, entity, entity_id, related_id, after)
  values (p_profile_id, 'github.connected', 'employee', person.id, person.project_id,
    jsonb_build_object('login', p_login));
end
$$;

CREATE FUNCTION public.create_knowledge_page(p_section_id uuid, p_project_id uuid, p_title text, p_body text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  id uuid;
begin
  if not private.publishes_knowledge(p_project_id) or not private.reads_knowledge(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.knowledge_sections where knowledge_sections.id = p_section_id and not archived) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_pages (section_id, project_id, title, body, position, created_by, updated_by)
  values (p_section_id, p_project_id, btrim(p_title), coalesce(p_body, ''),
    coalesce((select max(position) + 1 from public.knowledge_pages where section_id = p_section_id), 0), auth.uid(), auth.uid())
  returning knowledge_pages.id into id;
  insert into public.knowledge_versions (page_id, number, title, body, change, author_id, published_by)
  values (id, 1, btrim(p_title), coalesce(p_body, ''), 'created', auth.uid(), auth.uid());
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.create_work_item(p_project_id uuid, p_title text, p_details text, p_assignee_id uuid, p_due_on date DEFAULT NULL::date) RETURNS uuid
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.new_work_item(p_project_id, p_title, p_details, p_assignee_id, p_due_on, null);
$$;

CREATE FUNCTION public.decide_access(p_profile_id uuid, p_decision public.access_decision) RETURNS public.user_role
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  current_role_value public.user_role;
  next_role public.user_role;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can decide access' using errcode = '42501';
  end if;

  select role into current_role_value from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception 'no such user' using errcode = 'P0002';
  end if;

  next_role := case
    when p_decision = 'approve' and current_role_value in ('pending', 'rejected') then 'admin'
    when p_decision = 'reject' and current_role_value = 'pending' then 'rejected'
    when p_decision = 'revoke' and current_role_value = 'admin' then 'revoked'
    when p_decision = 'restore' and current_role_value = 'revoked' then 'admin'
  end;
  if next_role is null then
    raise exception 'cannot % a user who is %', p_decision, current_role_value using errcode = '22023';
  end if;

  update public.profiles
  set role = next_role, decided_by = auth.uid(), decided_at = now()
  where id = p_profile_id;
  return next_role;
end
$$;

CREATE FUNCTION public.delete_time(p_entry_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  old public.time_entries;
begin
  perform private.lock_my_time();
  select * into old from public.time_entries where id = p_entry_id and profile_id = auth.uid() for update;
  if not found then
    raise exception 'this is not your entry' using errcode = '42501';
  elsif old.ended_at is null then
    raise exception 'this entry is still running' using errcode = 'PT409';
  elsif private.is_time_locked(old.ended_at, old.unlocked_until) then
    raise exception 'this entry is locked' using errcode = 'PT423';
  end if;
  delete from public.time_entries where id = old.id;
  perform private.audit_time('time.deleted', old, null);
end
$$;

CREATE FUNCTION public.digest_content(p_project_id uuid, p_week_start date, p_now timestamp with time zone DEFAULT now()) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('full_name', e.full_name, 'status', w.status, 'late', r.late,
      'report_id', r.id,
      'done', r.done, 'next_steps', r.next_steps, 'blockers', r.blockers,
      'summary', a.summary) order by lower(e.full_name), e.id), '[]'::jsonb)
  from private.report_weeks(p_project_id, null, p_now) w
  join public.employees e on e.id = w.employee_id
  -- The text of a draft or a reopened report goes nowhere.
  left join public.weekly_reports r on r.id = w.report_id and r.status = 'submitted'
  left join public.report_activity a on a.report_id = r.id and a.status = 'collected'
  where w.week_start = p_week_start and w.status <> 'optional'
$$;

CREATE FUNCTION public.disconnect_github(p_employee_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  removed text;
begin
  if not private.can_manage_employee(p_employee_id) and p_employee_id is distinct from private.my_employee_id() then
    raise exception 'you cannot disconnect this account' using errcode = '42501';
  end if;
  delete from public.github_accounts where employee_id = p_employee_id returning login into removed;
  if found then
    perform private.write_audit('github.disconnected', 'employee', p_employee_id,
      (select project_id from public.employees where id = p_employee_id), jsonb_build_object('login', removed), null);
  end if;
end
$$;

CREATE FUNCTION public.dismiss_tip(p_tip text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.dismissed_tips (profile_id, tip) values (auth.uid(), p_tip) on conflict do nothing;
end
$$;

CREATE FUNCTION public.edit_knowledge_page(p_page_id uuid, p_title text, p_body text, p_change text, p_note text DEFAULT NULL::text, p_base integer DEFAULT NULL::integer, p_answer uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  new_number integer;
begin
  if p_base is not null and p_base <> p.version then
    raise exception 'Changed since you opened it' using errcode = 'PT409';
  end if;
  new_number := private.add_knowledge_version(p, p_title, coalesce(p_body, ''), p_change, p_note, auth.uid());
  if p_answer is not null then
    update public.knowledge_answers a set folded_version = new_number
    from public.knowledge_questions q where a.id = p_answer and q.id = a.question_id and q.page_id = p.id;
  end if;
  return new_number;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.email_list(p_conversation_id uuid DEFAULT NULL::uuid, p_employee_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'conversation_id', e.conversation_id, 'direction', e.direction,
      'from', coalesce(sender.full_name, e.from_address), 'from_address', e.from_address, 'problem', e.problem,
      'subject', e.subject, 'happened_at', e.happened_at, 'attachment_names', to_jsonb(e.attachment_names),
      'recipients', coalesce(list.recipients, '[]'::jsonb))
    order by case when p_conversation_id is not null then e.happened_at end, e.happened_at desc, e.id), '[]'::jsonb)
  from public.emails e
  left join public.employees sender on sender.id = e.employee_id
  cross join lateral (
    select jsonb_agg(jsonb_build_object('name', coalesce(p.full_name, r.address), 'address', r.address, 'status', r.status)
      order by lower(coalesce(p.full_name, r.address))) as recipients
    from public.email_recipients r left join public.employees p on p.id = r.employee_id
    where r.email_id = e.id and (p_employee_id is null or e.employee_id = p_employee_id or r.employee_id = p_employee_id)
  ) as list
  where (p_conversation_id is not null or p_employee_id is not null)
    and (p_conversation_id is null or e.conversation_id = p_conversation_id)
    and (p_employee_id is null or e.employee_id = p_employee_id
      or exists (select 1 from public.email_recipients r where r.email_id = e.id and r.employee_id = p_employee_id))
$$;

CREATE FUNCTION public.email_review_requests(p_profile_id uuid, p_request_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  ids uuid[];
  first public.review_requests;
  saved jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  select array_agg(q.id) into ids from public.review_requests q
    join public.employees asker on asker.id = q.requester_id and asker.profile_id = p_profile_id
    join public.employees reviewer on reviewer.id = q.reviewer_id and reviewer.email is not null
    where q.id = any (p_request_ids) and q.source = 'app' and q.email_status = 'skipped' and q.requested_at > now() - interval '10 minutes';
  if ids is null then
    return null;
  elsif cardinality(ids) > private.emails_left_today() then
    return jsonb_build_object('problem', 'emails', 'left', private.emails_left_today());
  end if;

  update public.review_requests set email_status = 'sending' where id = any (ids);
  select * into first from public.review_requests where id = ids[1];
  select jsonb_agg(jsonb_build_object('id', q.id, 'address', e.email) order by e.email) into saved
    from public.review_requests q join public.employees e on e.id = q.reviewer_id where q.id = any (ids);
  return (
    select jsonb_build_object('requester', asker.full_name, 'reply_to', (select email from public.profiles where id = p_profile_id),
      'repo', r.full_name, 'number', p.number, 'title', p.title, 'url', p.url, 'files_changed', p.files_changed,
      'additions', p.additions, 'deletions', p.deletions, 'recipients', saved)
    from public.employees asker join public.pull_requests p on p.id = first.pull_request_id
    join public.project_repositories r on r.project_id = first.project_id and lower(r.full_name) = p.repo
    where asker.id = first.requester_id);
end
$$;

CREATE FUNCTION public.emails_left_today() RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.emails_left_today()
  where exists (select 1 from public.profiles where id = auth.uid() and role in ('super_admin', 'admin', 'employee'))
$$;

CREATE FUNCTION public.employee_github(p_employee_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select login from public.github_accounts
  where private.can_view_employee(p_employee_id) and employee_id in (select private.records_of(p_employee_id))
$$;

CREATE FUNCTION public.employee_sign_in(p_employee_id uuid) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  employee public.employees;
  account_role public.user_role;
begin
  if not private.can_view_employee(p_employee_id) then
    raise exception 'you cannot see this employee' using errcode = '42501';
  end if;
  select * into employee from public.employees where id = p_employee_id;
  if employee.email is null or employee.status = 'archived' then return 'none'; end if;
  if employee.profile_id is not null then return 'linked'; end if;
  select role into account_role from public.profiles where email = employee.email;
  return case when account_role in ('admin', 'super_admin') then 'admin'
    when account_role = 'revoked' then 'revoked' else 'waiting' end;
end
$$;

CREATE FUNCTION public.end_break(p_project_id uuid DEFAULT NULL::uuid, p_label_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (private.my_running_entry()).kind <> 'break' then
    raise exception 'you are not on a break' using errcode = 'PT409';
  end if;
  perform private.check_time_target(p_project_id, p_label_id);
  perform private.continue_with('work', p_project_id, p_label_id);
end
$$;

CREATE FUNCTION public.erase_former_employee(p_employee_id uuid, p_confirm text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can remove personal details' using errcode = '42501';
  end if;
  select * into person from public.employees where id = p_employee_id and moved_to is null;
  if not found or person.left_on is null or person.status <> 'archived' then
    raise exception 'only a former employee can be erased' using errcode = 'PT409';
  end if;
  if person.erased_at is not null then
    raise exception 'already erased' using errcode = 'PT409';
  end if;
  if btrim(coalesce(p_confirm, '')) <> person.full_name then
    raise exception 'type their name to confirm' using errcode = 'PT422';
  end if;
  perform private.erase_person(person.id);
end
$$;

CREATE FUNCTION public.escalate_work_items(p_email boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  fresh uuid[];
  digests jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('work-escalations'));
  with inserted as (
    insert into public.work_item_events (item_id, actor_id, kind)
    select i.id, null, 'escalated' from public.work_items i
    where i.state in ('open', 'in_progress') and i.due_on < private.project_today(i.project_id)
    on conflict (item_id) where kind = 'escalated' do nothing
    returning item_id
  )
  select coalesce(array_agg(item_id), '{}') into fresh from inserted;
  select coalesce(jsonb_agg(jsonb_build_object('profile_id', r.id, 'email', r.email, 'name', private.person_name(r.id), 'items', items)
      order by r.id), '[]'::jsonb) into digests
    from public.profiles r,
    lateral (
      select jsonb_agg(jsonb_build_object('project', p.name, 'title', i.title, 'assignee', private.person_name(i.assignee_id),
        'creator', private.person_name(i.created_by), 'due_on', i.due_on, 'days_overdue', private.project_today(i.project_id) - i.due_on,
        'id', i.id) order by p.name, i.due_on) as items
      from public.work_items i join public.projects p on p.id = i.project_id
      where i.id = any (fresh) and private.is_escalation_target(r.id, i.project_id)
    ) mine
    where r.role in ('admin', 'super_admin') and items is not null;
  if not p_email then
    return digests;
  end if;
  select coalesce(jsonb_agg(d order by n), '[]'::jsonb) into digests
  from jsonb_array_elements(digests) with ordinality as e(d, n)
  where d->>'email' is not null and n <= private.emails_left_today();
  insert into public.audit_log (actor_id, action, entity, entity_id)
  select null, 'work.escalation.emailed', 'profile', (d->>'profile_id')::uuid from jsonb_array_elements(digests) d;
  return digests;
end
$$;

CREATE FUNCTION public.feedback_badges() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'unseen', (select count(*) from public.feedback f where f.sender_id = auth.uid() and private.is_member() and private.feedback_unseen(f)),
    'new', case when private.is_super_admin() then (select count(*) from public.feedback where status = 'new') else 0 end
  )
$$;

CREATE FUNCTION public.feedback_inbox(p_kind text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_impact text DEFAULT NULL::text, p_sender uuid DEFAULT NULL::uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_search text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  zone text := coalesce((select timezone from public.time_settings where profile_id = auth.uid()), 'Asia/Kolkata');
begin
  if not private.is_super_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(private.feedback_json(f) order by f.created_at desc)
    from public.feedback f
    where (p_kind is null or f.kind = p_kind) and (p_status is null or f.status = p_status)
      and (p_impact is null or f.impact = p_impact) and (p_sender is null or f.sender_id = p_sender)
      and (p_from is null or f.created_at >= p_from::timestamp at time zone zone)
      and (p_to is null or f.created_at < (p_to + 1)::timestamp at time zone zone)
      and (nullif(btrim(p_search), '') is null
        or f.title ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
        or f.details ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ), '[]'::jsonb);
end
$$;

CREATE FUNCTION public.feedback_owner_name() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when private.is_member() then (
    select split_part(btrim(private.person_name(p.id)), ' ', 1) from public.profiles p
    where p.role = 'super_admin' order by p.created_at limit 1
  ) end
$$;

CREATE FUNCTION public.feedback_senders() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_super_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name)
    from (select distinct f.sender_id as id, coalesce(private.person_name(f.sender_id), 'Someone who left') as name
          from public.feedback f where f.sender_id is not null) s
  ), '[]'::jsonb);
end
$$;

CREATE FUNCTION public.finish_leavers() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  finished integer := 0;
  erased integer := 0;
  keep integer := (select years from public.retention_settings);
  person record;
begin
  for person in
    select e.id from public.employees e where e.left_on is not null and e.moved_to is null
      -- The same requests that finish_leaving cancels, so nobody is counted twice.
      and (e.status = 'active' or exists (
        select 1 from public.review_requests q join public.pull_requests p on p.id = q.pull_request_id
        where q.reviewer_id = e.id and q.cancelled_at is null and p.state = 'open'))
      and e.left_on < private.project_today(e.project_id)
  loop
    perform private.finish_leaving(person.id);
    finished := finished + 1;
  end loop;
  perform private.finish_manager_leaving(p.id) from public.profiles p where p.role = 'admin' and p.left_on < private.org_today();
  if keep is not null then
    for person in
      select e.id from public.employees e
      where e.left_on is not null and e.moved_to is null and e.erased_at is null and e.status = 'archived'
        and (e.left_on + make_interval(years => keep))::date < private.project_today(e.project_id)
    loop
      perform private.erase_person(person.id);
      erased := erased + 1;
    end loop;
  end if;
  return jsonb_build_object('finished', finished, 'erased', erased);
end
$$;

CREATE FUNCTION public.former_employees(p_project_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'last_day', e.left_on, 'erased', e.erased_at is not null) order by e.left_on desc), '[]')
  from public.employees e
  where e.left_on is not null and e.moved_to is null and (p_project_id is null or e.project_id = p_project_id)
    and private.can_view_employee(e.id)
$$;

CREATE FUNCTION public.github_accounts_linked(p_project_id uuid, p_ids bigint[]) RETURNS bigint[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.can_view_project(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if cardinality(p_ids) > 1000 then
    raise exception 'Too many accounts' using errcode = 'PT422';
  end if;
  return coalesce((select array_agg(distinct g.github_user_id) from public.github_accounts g where g.github_user_id = any (p_ids)), '{}');
end
$$;

CREATE FUNCTION public.github_not_connected(p_project_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  starts timestamptz := private.project_day_start(p_project_id);
begin
  if not private.can_view_project(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'name', e.full_name,
      'has_email', e.email is not null,
      'reminded_today', exists (
        select 1 from public.audit_log l
        where l.action = 'github.reminded' and l.entity_id = e.id and l.created_at >= starts)
    ) order by lower(e.full_name), e.id)
    from public.employees e
    where e.project_id = p_project_id and private.is_on_project_today(e) and private.github_id_of(e.id) is null
  ), '[]'::jsonb);
end
$$;

CREATE FUNCTION public.hide_todo(p_key text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  entry jsonb;
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select e into entry from jsonb_array_elements(private.attention_todo(true)) e where e ->> 'key' = p_key;
  if entry is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if not (entry ->> 'hideable')::boolean then
    raise exception 'Overdue items and required reading can''t be hidden' using errcode = '22023';
  end if;
  insert into public.hidden_todos (profile_id, key, until)
  values (auth.uid(), p_key, (now() at time zone private.zone_of(auth.uid()))::date + 1)
  on conflict (profile_id, key) do update set until = excluded.until;
end
$$;

CREATE FUNCTION public.hold_email(p_recipient_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$ update public.email_recipients set status = 'held' where id = p_recipient_id and status = 'sending' $$;

CREATE FUNCTION public.invite_manager(p_email text, p_full_name text, p_access jsonb, p_confirm boolean DEFAULT false, p_email_them boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  address text := lower(btrim(coalesce(p_email, '')));
  account public.profiles;
  person public.employees;
  invite public.manager_invites;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can add managers' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(address, 0));

  select * into person from public.employees where email = address and status = 'active' order by created_at desc limit 1;
  if found then
    return jsonb_build_object('problem', 'employee', 'employee_id', person.id, 'project_id', person.project_id, 'name', person.full_name);
  end if;
  select * into account from public.profiles where email = address for update;
  if account.role = 'employee' then
    select * into person from public.employees where profile_id = account.id order by created_at desc limit 1;
    return jsonb_build_object('problem', 'employee', 'employee_id', person.id, 'project_id', person.project_id, 'name', person.full_name);
  elsif account.role = 'admin' and account.left_on < private.org_today() then
    return jsonb_build_object('problem', 'former_manager', 'left_on', account.left_on);
  elsif account.role in ('admin', 'super_admin') then
    return jsonb_build_object('problem', 'manager');
  elsif account.role in ('rejected', 'revoked') and not coalesce(p_confirm, false) then
    return jsonb_build_object('problem', 'confirm', 'role', account.role, 'decided_at', account.decided_at);
  end if;
  select * into invite from public.manager_invites where email = address and used_at is null and revoked_at is null;
  if found then
    return jsonb_build_object('problem', 'invited', 'id', invite.id);
  end if;

  insert into public.manager_invites (email, full_name, invited_by) values (address, btrim(p_full_name), auth.uid())
  returning * into invite;
  perform private.save_invite_access(invite.id, p_access);
  perform private.write_audit('manager_invite.created', 'manager_invite', invite.id, account.id, null,
    jsonb_build_object('email', address, 'access', private.invite_access(invite.id)));

  -- Signed in already and waiting, or rejected or revoked and the Owner confirmed: a manager now.
  if account.id is not null then
    perform private.accept_manager_invite(invite, account.id);
    return jsonb_build_object('status', 'approved', 'id', invite.id);
  end if;
  return jsonb_build_object('status', 'invited', 'id', invite.id,
    'emailed', coalesce(p_email_them, false) and private.claim_invite_email('manager_invite.emailed', 'manager_invite', invite.id, null));
end
$$;

CREATE FUNCTION public.knowledge_draft(p_draft_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.knowledge_draft_json(d) || jsonb_build_object(
    'body', d.body,
    'can_review', d.status = 'submitted' and private.publishes_knowledge(d.project_id),
    -- What it changes: the page as it is now.
    'current', (select jsonb_build_object('title', p.title, 'body', p.body, 'version', p.version) from public.knowledge_pages p where p.id = d.page_id))
  from public.knowledge_drafts d
  where d.id = p_draft_id and (d.writer_id = auth.uid() and private.reads_knowledge(d.project_id)
    or d.status <> 'draft' and private.publishes_knowledge(d.project_id))
$$;

CREATE FUNCTION public.knowledge_history(p_page_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when private.sees_knowledge_page(p_page_id) then coalesce((
    select jsonb_agg(jsonb_build_object('number', v.number, 'title', v.title, 'change', v.change, 'note', v.note,
      'restored_from', v.restored_from, 'from_suggestion', v.suggestion_id is not null,
      'author', private.person_name(v.author_id), 'published_by', private.person_name(v.published_by), 'at', v.created_at)
      order by v.number desc)
    from public.knowledge_versions v where v.page_id = p_page_id
  ), '[]'::jsonb) end
$$;

CREATE FUNCTION public.knowledge_home(p_search text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  term text := nullif(btrim(p_search), '');
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'archived', s.archived, 'pages', coalesce((
        select jsonb_agg(private.knowledge_page_json(p) order by p.position, p.title)
        from public.knowledge_pages p
        where p.section_id = s.id and p.project_id is null and private.sees_knowledge_page(p.id)
          and (term is null or p.title ilike private.like_text(term) or p.body ilike private.like_text(term))
      ), '[]'::jsonb)) order by s.position, s.title)
      from public.knowledge_sections s where not s.archived or private.publishes_knowledge(null)
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'pages', pages) order by pr.name)
      from public.projects pr,
      lateral (
        select jsonb_agg(private.knowledge_page_json(p) order by s.position, p.position, p.title) as pages
        from public.knowledge_pages p join public.knowledge_sections s on s.id = p.section_id
        where p.project_id = pr.id and private.sees_knowledge_page(p.id)
          and (term is null or p.title ilike private.like_text(term) or p.body ilike private.like_text(term))
      ) found
      where pages is not null
    ), '[]'::jsonb),
    'required', coalesce((
      select jsonb_agg(private.knowledge_page_json(p) order by p.updated_at desc)
      from public.knowledge_pages p
      where p.required is not null and not p.archived and private.sees_knowledge_page(p.id)
        and exists (select 1 from private.knowledge_audience(p) a where a.profile_id = auth.uid())
        and private.knowledge_confirmed(p, auth.uid()) is null
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(r order by r->>'at' desc) from (
        select jsonb_build_object('page_id', v.page_id, 'title', p.title, 'project', pr.name, 'number', v.number,
          'change', v.change, 'by', private.person_name(coalesce(v.published_by, v.author_id)), 'at', v.created_at) as r
        from public.knowledge_versions v join public.knowledge_pages p on p.id = v.page_id
        left join public.projects pr on pr.id = p.project_id
        where not p.archived and private.sees_knowledge_page(p.id)
        order by v.created_at desc limit 10
      ) recent
    ), '[]'::jsonb),
    'manages_sections', private.publishes_knowledge(null),
    'publishes', private.publishes_knowledge(null) or exists (select 1 from public.projects pr where private.can_view_project(pr.id)),
    'to_review', (select count(*) from public.knowledge_drafts d where d.status = 'submitted' and private.publishes_knowledge(d.project_id))
  );
end
$$;

CREATE FUNCTION public.knowledge_page(p_page_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id;
  if p.id is null or not private.sees_knowledge_page(p.id) then
    return null;
  end if;
  return private.knowledge_page_json(p) || jsonb_build_object(
    'body', p.body,
    'can_publish', private.publishes_knowledge(p.project_id),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'by', private.person_name(q.asker_id), 'at', q.created_at,
        'answers', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'body', a.body, 'by', private.person_name(a.author_id),
          'at', a.created_at, 'accepted', a.accepted_at is not null, 'folded_version', a.folded_version) order by a.created_at)
          from public.knowledge_answers a where a.question_id = q.id), '[]'::jsonb)) order by q.created_at)
      from public.knowledge_questions q where q.page_id = p.id
    ), '[]'::jsonb)
  );
end
$$;

CREATE FUNCTION public.knowledge_readers(p_page_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id;
  if p.id is null or not private.sees_knowledge_page(p.id) or not private.publishes_knowledge(p.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.profile_id, 'name', private.person_name(a.profile_id),
      'confirmed_at', private.knowledge_confirmed(p, a.profile_id)) order by private.person_name(a.profile_id))
    from private.knowledge_audience(p) a
  ), '[]'::jsonb);
end
$$;

CREATE FUNCTION public.knowledge_scopes() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title) order by position, title)
      from public.knowledge_sections where not archived and private.is_member()), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'publishes', private.publishes_knowledge(p.id)) order by p.name)
      from public.projects p where not p.archived and private.reads_knowledge(p.id)), '[]'::jsonb),
    'publishes_company', private.publishes_knowledge(null)
  )
$$;

CREATE FUNCTION public.knowledge_to_review() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(private.knowledge_draft_json(d) order by d.updated_at), '[]'::jsonb)
  from public.knowledge_drafts d where d.status = 'submitted' and private.publishes_knowledge(d.project_id) and private.reads_knowledge(d.project_id)
$$;

CREATE FUNCTION public.knowledge_version(p_page_id uuid, p_number integer) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('number', v.number, 'title', v.title, 'body', v.body, 'author', private.person_name(v.author_id), 'at', v.created_at)
  from public.knowledge_versions v where v.page_id = p_page_id and v.number = p_number and private.sees_knowledge_page(p_page_id)
$$;

CREATE FUNCTION public.leaver_summary(p_employee_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with person as (
    select e.* from public.employees e
    where e.id = p_employee_id and e.moved_to is null and private.is_admin() and private.can_view_employee(e.id)
  ),
  records as (
    select e.*, p.name as project, p.timezone from public.employees e join public.projects p on p.id = e.project_id
    where e.id in (select private.records_of(id) from person)
  ),
  account as (select profile_id as id from person where profile_id is not null),
  logins as (select g.github_user_id as id from public.github_accounts g where g.employee_id in (select id from records))
  select jsonb_build_object(
    'person', (select jsonb_build_object('id', id, 'name', full_name, 'employee_id', employee_id, 'email', email, 'phone', phone,
      'start_date', start_date, 'last_day', left_on, 'erased', erased_at is not null, 'status', status,
      'github', (select login from public.github_accounts where employee_id in (select id from records) limit 1),
      'note', (select note from public.leaver_notes where employee_id = person.id)) from person),
    'records', coalesce((select jsonb_agg(jsonb_build_object('project_id', r.project_id, 'project', r.project, 'from', r.start_date,
        'to', (r.archived_at at time zone r.timezone)::date, 'moved', r.moved_to is not null,
        'attendance', (select jsonb_build_object('expected', a -> 'figures' -> 'expected', 'attended', a -> 'figures' -> 'attended',
          'percent', a -> 'figures' -> 'percent')
          from (select private.attendance_report(r.project_id, 'all', null, null, r.id) as a) x))
      order by r.start_date, r.created_at) from records r), '[]'),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'at', l.created_at, 'project', p.name,
        'level', coalesce(l.after ->> 'level', l.before ->> 'level')) order by l.created_at)
      from public.audit_log l left join public.projects p on p.id = l.related_id
      where l.entity_id in (select id from account union all select id from records)
        and l.action in ('access.granted', 'access.changed', 'access.removed', 'admin.made_employee', 'employee.made_admin', 'employee.moved',
          'employee.left', 'employee.rejoined')), '[]'),
    'weekly_reports', coalesce((select jsonb_agg(jsonb_build_object('project', r.project, 'week_start', w.week_start, 'status', w.status,
        'submitted_at', w.submitted_at, 'late', w.late) order by w.week_start)
      from public.weekly_reports w join records r on r.id = w.employee_id), '[]'),
    'pull_requests', coalesce((select jsonb_agg(jsonb_build_object('repo', p.repo, 'number', p.number, 'title', p.title, 'url', p.url,
        'opened_at', p.created_at, 'merged_at', p.merged_at, 'state', p.state,
        'opened', p.author_id in (select id from logins), 'merged', p.merged_by_id in (select id from logins),
        'reviewed', exists (select 1 from public.pr_reviews v where v.pull_request_id = p.id and v.reviewer_id in (select id from logins)))
        order by p.created_at)
      from public.pull_requests p
      where p.author_id in (select id from logins) or p.merged_by_id in (select id from logins)
        or exists (select 1 from public.pr_reviews v where v.pull_request_id = p.id and v.reviewer_id in (select id from logins))), '[]'),
    'review_requests', coalesce((select jsonb_agg(jsonb_build_object('asked', q.requester_id in (select id from records),
        'asked_to_review', q.reviewer_id in (select id from records), 'requested_at', q.requested_at, 'cancelled_at', q.cancelled_at,
        'repo', p.repo, 'number', p.number) order by q.requested_at)
      from public.review_requests q join public.pull_requests p on p.id = q.pull_request_id
      where q.requester_id in (select id from records) or q.reviewer_id in (select id from records)), '[]'),
    'emails', coalesce((select jsonb_agg(jsonb_build_object('direction', x.direction, 'at', x.happened_at, 'subject', x.subject,
        'project', x.project) order by x.happened_at)
      from (
        -- An email with their record came from them.
        select 'from them' as direction, m.happened_at, m.subject, p.name as project from public.emails m
        join public.email_conversations c on c.id = m.conversation_id left join public.projects p on p.id = c.project_id
        where m.employee_id in (select id from records)
        union all
        select 'to them', m.happened_at, m.subject, p.name from public.email_recipients t join public.emails m on m.id = t.email_id
        join public.email_conversations c on c.id = m.conversation_id left join public.projects p on p.id = c.project_id
        where t.employee_id in (select id from records)
      ) x), '[]'),
    'files', coalesce((select jsonb_agg(jsonb_build_object('project', p.name, 'title', f.title, 'added_at', f.created_at) order by f.created_at)
      from public.project_files f join public.projects p on p.id = f.project_id where f.added_by in (select id from account)), '[]'))
  where exists (select 1 from person)
$$;

CREATE FUNCTION public.leaver_work(p_employee_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person uuid := (select profile_id from public.employees where id = p_employee_id);
begin
  if not (private.is_admin() and private.can_view_employee(p_employee_id)) then
    return null;
  end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(private.work_item_json(i) || jsonb_build_object(
        'role', case when i.assignee_id = person then 'assigned to them' else 'created by them' end) order by i.due_on, i.created_at)
      from public.work_items i
      where person is not null and person in (i.assignee_id, i.created_by) and i.state in ('open', 'in_progress')), '[]'::jsonb),
    'blockers', coalesce((select jsonb_agg(private.blocker_json(b) order by b.created_at desc)
      from public.blockers b where person is not null and b.raised_by = person), '[]'::jsonb));
end
$$;

CREATE FUNCTION public.log_sent_email(p_from text, p_to text[], p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_received_id text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  admin public.profiles;
  project uuid;
  conversation uuid;
  saved uuid;
  logged integer := 0;
begin
  select * into admin from public.profiles where email = p_from and role in ('admin', 'super_admin', 'employee');
  if not found then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('receive ' || p_received_id));
  if exists (select 1 from public.emails where received_id = p_received_id) then
    return 0;
  end if;
  for project in
    select distinct e.project_id from public.employees e
    where e.email = any (p_to) and e.status = 'active' and private.project_level(admin.id, e.project_id) = 'manage'
  loop
    -- The same conversation when it answers an email that is already there.
    select c.id into conversation from public.email_conversations c join public.emails e on e.conversation_id = c.id
      where c.project_id = project and e.message_ids && p_answers order by e.happened_at desc limit 1;
    if conversation is null then
      insert into public.email_conversations (project_id, started_by, subject)
      values (project, admin.id, left(p_subject, 998)) returning id into conversation;
    else
      update public.email_conversations set last_activity_at = now() where id = conversation;
    end if;
    insert into public.emails (conversation_id, direction, from_address, subject, attachment_names, received_id, message_ids)
    values (conversation, 'sent', p_from, left(p_subject, 998), p_attachment_names, p_received_id, array_remove(array[nullif(p_message_id, '')], null))
    returning id into saved;
    insert into public.email_recipients (email_id, address, employee_id, status)
    select saved, e.email, e.id, 'sent' from public.employees e
    where e.email = any (p_to) and e.status = 'active' and e.project_id = project;
    logged := logged + 1;
  end loop;
  return logged;
end
$$;

CREATE FUNCTION public.make_admin(p_employee_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account public.profiles;
  project uuid;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can make someone an admin' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p.email, 0))
    from public.employees e join public.profiles p on p.id = e.profile_id where e.id = p_employee_id;
  select p.* into account from public.profiles p join public.employees e on e.profile_id = p.id
    where e.id = p_employee_id and e.status = 'active' and p.role = 'employee' for update of p;
  if not found then
    raise exception 'this person is not an employee who has signed in' using errcode = '22023';
  end if;

  -- First, because archiving would otherwise put them back to waiting for approval.
  -- It also takes away their level as a tech lead.
  update public.profiles set role = 'admin', decided_by = auth.uid(), decided_at = now() where id = account.id;
  -- Archiving unlinks the record. Their attendance and reports stay with it.
  update public.employees set status = 'archived' where id = p_employee_id returning project_id into project;
  perform private.write_audit('employee.made_admin', 'profile', account.id, project,
    jsonb_build_object('role', 'employee'), jsonb_build_object('role', 'admin'));
end
$$;

CREATE FUNCTION public.make_employee(p_profile_id uuid, p_project_id uuid, p_full_name text, p_employee_id text DEFAULT NULL::text, p_start_date date DEFAULT NULL::date, p_level public.access_level DEFAULT NULL::public.access_level) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account public.profiles;
  saved uuid;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can make someone an employee' using errcode = '42501';
  end if;
  -- The same order of locks as sync_employee_link.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.profiles where id = p_profile_id;
  select * into account from public.profiles where id = p_profile_id and role = 'admin' for update;
  if not found then
    raise exception 'this person is not an admin' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such active project' using errcode = '22023';
  end if;

  -- First, because the link below is only made for someone who is not an admin.
  -- It also takes away their access to every project.
  update public.profiles set role = 'employee', decided_by = auth.uid(), decided_at = now() where id = account.id;

  select id into saved from public.employees where project_id = p_project_id and email = account.email and moved_to is null
    order by status = 'active' desc, archived_at desc limit 1 for update;
  if found then
    update public.employees set status = 'active', full_name = btrim(p_full_name),
      employee_id = coalesce(nullif(btrim(p_employee_id), ''), employee_id), start_date = coalesce(p_start_date, start_date)
    where id = saved;
  else
    insert into public.employees (project_id, full_name, employee_id, email, start_date)
    values (p_project_id, btrim(p_full_name), nullif(btrim(p_employee_id), ''), account.email,
      coalesce(p_start_date, private.project_today(p_project_id)))
    returning id into saved;
  end if;
  if not exists (select 1 from public.employees where id = saved and profile_id = account.id) then
    raise exception 'this account no longer has a verified Google email' using errcode = '22023';
  end if;
  if p_level is not null then
    perform public.set_project_access(account.id, p_project_id, p_level);
  end if;
  perform private.write_audit('admin.made_employee', 'profile', account.id, p_project_id,
    jsonb_build_object('role', 'admin'), jsonb_build_object('role', 'employee'));
  return saved;
end
$$;

CREATE FUNCTION public.manage_all_projects(p_profile_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can give access' using errcode = '42501';
  end if;
  perform public.set_project_access(p_profile_id, p.id, 'manage') from public.projects p where not p.archived;
end
$$;

CREATE FUNCTION public.mark_as_left(p_employee_id uuid, p_last_day date, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id for update;
  if not found or not private.is_admin() or not private.can_manage_project(person.project_id) then
    raise exception 'only the owner and managers with Edit can mark someone as left' using errcode = '42501';
  end if;
  if person.profile_id is not distinct from auth.uid() then
    raise exception 'nobody can mark themselves as left' using errcode = '42501';
  end if;
  if person.status <> 'active' or person.moved_to is not null or person.left_on is not null then
    raise exception 'only someone active can leave' using errcode = 'PT409';
  end if;
  if p_last_day is null or p_last_day < person.start_date or p_last_day > private.project_today(person.project_id) + 366 then
    raise exception 'the last working day is on or after the start date, and within a year' using errcode = 'PT422';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) > 1000 then
    raise exception 'the note is too long' using errcode = 'PT422';
  end if;
  update public.employees set left_on = p_last_day where id = person.id;
  perform private.save_leaver_note(person.id, null, p_note);
  perform private.write_audit('employee.left', 'employee', person.id, person.project_id, null, jsonb_build_object('last_day', p_last_day));
  perform private.finish_leaving(person.id);
end
$$;

CREATE FUNCTION public.mark_caught_up() RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  marked timestamptz;
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.catch_up_marks as m (profile_id, caught_up_at) values (auth.uid(), now())
  on conflict (profile_id) do update set caught_up_at = excluded.caught_up_at
  returning m.caught_up_at into marked;
  return marked;
end
$$;

CREATE FUNCTION public.mark_everyone_attended(p_meeting_id uuid) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  added integer;
begin
  if not private.can_manage_project((select project_id from public.meetings where id = p_meeting_id)) then
    raise exception 'you cannot take attendance in this project' using errcode = '42501';
  end if;
  insert into public.attendance (meeting_id, employee_id)
  select m.id, e.id
  from public.meetings m
  join public.projects p on p.id = m.project_id
  join public.employees e on e.project_id = p.id
  where m.id = p_meeting_id and m.status = 'held' and not private.is_own_record(e.id)
    and private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone)
  on conflict (meeting_id, employee_id) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

CREATE FUNCTION public.mark_manager_as_left(p_profile_id uuid, p_last_day date, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account public.profiles;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can mark a manager as left' using errcode = '42501';
  end if;
  select * into account from public.profiles where id = p_profile_id for update;
  if not found or account.role <> 'admin' or account.left_on is not null then
    raise exception 'only a current manager can leave' using errcode = 'PT409';
  end if;
  if p_last_day is null or p_last_day < (account.created_at at time zone 'Asia/Kolkata')::date or p_last_day > private.org_today() + 366 then
    raise exception 'the last working day is after they joined, and within a year' using errcode = 'PT422';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) > 1000 then
    raise exception 'the note is too long' using errcode = 'PT422';
  end if;
  update public.profiles set left_on = p_last_day where id = account.id;
  perform private.save_leaver_note(null, account.id, p_note);
  perform private.write_audit('manager.left', 'profile', account.id, null, null, jsonb_build_object('last_day', p_last_day));
  perform private.finish_manager_leaving(account.id);
end
$$;

CREATE FUNCTION public.mark_read(p_kind text, p_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.read_markers (profile_id, kind, item_id, read_at)
  select auth.uid(), p_kind, id, now() from unnest(p_ids[1:500]) id where private.can_see_item(p_kind, id)
  on conflict (profile_id, kind, item_id) do update set read_at = excluded.read_at;
  -- Feedback keeps its own "seen" time for the dot on Send feedback.
  if p_kind = 'feedback' then
    update public.feedback f set sender_seen_at = now() where f.id = any (p_ids) and f.sender_id = auth.uid();
  end if;
end
$$;

CREATE FUNCTION public.meeting_checklist(p_meeting_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'id', m.id,
    'project_id', p.id,
    'project_name', p.name,
    'meeting_date', m.meeting_date,
    'start_time', to_char(m.start_time, 'HH24:MI'),
    'name', m.name,
    'status', m.status,
    'cancel_reason', m.cancel_reason,
    'finished', m.finished_at is not null,
    'notes', coalesce(m.notes, ''),
    'notes_version', m.notes_version,
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'full_name', e.full_name, 'employee_id', case when private.is_guest_project(p.id) then null else e.employee_id end, 'attended', a.employee_id is not null))
      from public.employees e
      left join public.attendance a on a.meeting_id = m.id and a.employee_id = e.id
      where e.project_id = p.id
        and (a.employee_id is not null or private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone))
    ), '[]'::jsonb))
  from public.meetings m
  join public.projects p on p.id = m.project_id
  where m.id = p_meeting_id and private.can_view_project(m.project_id)
$$;

CREATE FUNCTION public.morning_summaries(p_github boolean DEFAULT false, p_now timestamp with time zone DEFAULT now()) RETURNS TABLE(profile_id uuid, email text, name text, todo jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person record;
  local timestamp;
  entries jsonb;
  left_today int := private.emails_left_today(p_now);
begin
  perform pg_advisory_xact_lock(hashtext('morning-summaries'));
  for person in
    select s.profile_id, p.email, coalesce(p.full_name, p.email) as name, s.morning_sent_on
    from public.attention_settings s join public.profiles p on p.id = s.profile_id
    where s.morning_email and p.email is not null and (p.left_on is null or p.left_on >= current_date)
    order by s.profile_id
  loop
    exit when left_today <= 0;
    local := p_now at time zone private.zone_of(person.profile_id);
    continue when extract(hour from local) < 6 or extract(hour from local) >= 11;
    continue when person.morning_sent_on is not distinct from local::date;
    -- Work out To do as that person sees it.
    perform set_config('request.jwt.claims', jsonb_build_object('sub', person.profile_id, 'role', 'authenticated')::text, true);
    continue when not private.is_member();
    entries := private.attention_todo(p_github);
    perform set_config('request.jwt.claims', '', true);
    continue when jsonb_array_length(entries) = 0;
    update public.attention_settings set morning_sent_on = local::date where attention_settings.profile_id = person.profile_id;
    insert into public.audit_log (actor_id, action, entity, entity_id)
    values (null, 'attention.emailed', 'profile', person.profile_id);
    left_today := left_today - 1;
    profile_id := person.profile_id; email := person.email; name := person.name; todo := entries;
    return next;
  end loop;
end
$$;

CREATE FUNCTION public.move_employee(p_employee_id uuid, p_project_id uuid, p_date date DEFAULT NULL::date) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
  saved public.employees;
  day date;
begin
  -- The same order of locks as sync_employee_link.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.employees where id = p_employee_id and email is not null;
  select * into person from public.employees where id = p_employee_id for update;
  -- Both projects, and never a tech lead.
  if not coalesce(private.can_decide_requests(person.project_id) and private.can_decide_requests(p_project_id), false)
    or private.is_own_record(p_employee_id)
  then
    raise exception 'you cannot move this employee to this project' using errcode = '42501';
  end if;
  if person.status <> 'active' then
    raise exception 'this employee is not active' using errcode = '22023';
  end if;
  if p_project_id = person.project_id or not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such other active project' using errcode = '22023';
  end if;
  day := coalesce(p_date, private.project_today(person.project_id));
  if day > private.project_today(person.project_id) then
    raise exception 'the move date cannot be in the future' using errcode = 'PT422';
  elsif day < person.start_date then
    raise exception 'the move date is before they started' using errcode = 'PT422';
  end if;

  -- Closing the old record unlinks the account and ends any tech lead level.
  -- Adding the new one links it again.
  saved.id := gen_random_uuid();
  update public.employees set status = 'archived', moved_to = saved.id, moved_on = day where id = person.id;
  insert into public.employees (id, person_id, project_id, full_name, employee_id, email, phone, notes, start_date)
  values (saved.id, person.person_id, p_project_id, person.full_name, person.employee_id, person.email, person.phone, person.notes, day);
  select * into saved from public.employees where id = saved.id;
  if saved.profile_id is distinct from person.profile_id then
    raise exception 'this account no longer has a verified Google email' using errcode = '22023';
  end if;
  update public.github_accounts set employee_id = saved.id where employee_id = person.id;
  update public.weekly_reports set employee_id = saved.id
  where employee_id = person.id and status = 'draft' and week_start >= private.week_of(day);

  perform private.write_audit('employee.moved', 'employee', saved.id, p_project_id,
    jsonb_build_object('project', (select name from public.projects where id = person.project_id)),
    jsonb_build_object('project', (select name from public.projects where id = p_project_id), 'date', day));
  return saved.id;
end
$$;

CREATE FUNCTION public.move_knowledge_page(p_page_id uuid, p_step integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  ids uuid[];
  at integer;
begin
  select array_agg(id order by position, title) into ids from public.knowledge_pages
  where section_id = p.section_id and project_id is not distinct from p.project_id;
  at := array_position(ids, p.id);
  if at + sign(p_step) between 1 and cardinality(ids) then
    ids[at] := ids[at + sign(p_step)];
    ids[at + sign(p_step)] := p.id;
  end if;
  update public.knowledge_pages k set position = o.n - 1 from unnest(ids) with ordinality as o(id, n) where k.id = o.id;
end
$$;

CREATE FUNCTION public.move_knowledge_section(p_section_id uuid, p_step integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  ids uuid[];
  at integer;
begin
  if not private.publishes_knowledge(null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('knowledge-sections'));
  select array_agg(id order by position, title) into ids from public.knowledge_sections;
  at := array_position(ids, p_section_id);
  if at is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if at + sign(p_step) between 1 and cardinality(ids) then
    ids[at] := ids[at + sign(p_step)];
    ids[at + sign(p_step)] := p_section_id;
  end if;
  update public.knowledge_sections s set position = o.n - 1 from unnest(ids) with ordinality as o(id, n) where s.id = o.id;
end
$$;

CREATE FUNCTION public.my_account() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', e.employee_id, 'email', e.email,
    'start_date', e.start_date, 'project_id', p.id, 'project_name', p.name, 'timezone', p.timezone,
    'share_reports', p.share_reports)
  from public.employees e join public.projects p on p.id = e.project_id
  where e.id = private.my_employee_id()
$$;

CREATE FUNCTION public.my_attendance(p_period text DEFAULT 'all'::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with me as (
    select e.*, (select count(*) from private.records_of(e.id)) > 1 as moved
    from public.employees e where e.id = private.my_employee_id()
  ), source as (
    select me.id, me.moved, private.attendance_report(case when not me.moved then me.project_id end, p_period, p_from, p_to, me.id, false) as report
    from me
  ), records as (
    select r from source cross join lateral jsonb_array_elements(report -> 'employees') as r
  ), totals as (
    select sum((r ->> 'expected')::bigint)::bigint as expected, sum((r ->> 'attended')::bigint)::bigint as attended,
      coalesce((select jsonb_agg(p) from records cross join lateral jsonb_array_elements(r -> 'attended_at') as p), '[]'::jsonb) as attended_at,
      coalesce((select jsonb_agg(p) from records cross join lateral jsonb_array_elements(r -> 'missed_at') as p), '[]'::jsonb) as missed_at
    from records
  )
  select jsonb_build_object(
    -- Null after a move: then each meeting names its own project.
    'project', report -> 'project', 'from', report -> 'from', 'to', report -> 'to',
    -- One row, whatever the number of projects, held against the present project's threshold.
    'employees', (select jsonb_agg(r || jsonb_build_object('expected', t.expected, 'attended', t.attended, 'missed', t.expected - t.attended,
        'percent', private.attendance_percent(t.attended, t.expected),
        'low', coalesce(private.attendance_percent(t.attended, t.expected) < (r ->> 'threshold')::numeric, false),
        'attended_at', t.attended_at, 'missed_at', t.missed_at))
      from records cross join totals t where r ->> 'id' = source.id::text),
    'weeks', (select coalesce(jsonb_agg(w order by n), '[]'::jsonb)
      from jsonb_array_elements(report -> 'weeks') with ordinality as weeks (w, n) where (w ->> 'expected')::int > 0),
    'meetings', (select coalesce(jsonb_agg(case when (m ->> 'expected')::int > 0 then m end order by n), '[]'::jsonb)
      from jsonb_array_elements(report -> 'meetings') with ordinality as meetings (m, n)))
  from source
$$;

CREATE FUNCTION public.my_attention(p_github boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  settings public.attention_settings;
  todo jsonb;
  news jsonb;
  session text := nullif(auth.jwt() ->> 'session_id', '');
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  settings := private.my_attention_settings();
  todo := private.attention_todo(p_github);
  news := private.attention_news(settings.unread_since);
  return jsonb_build_object(
    'todo', todo,
    'news', news,
    'total', jsonb_array_length(todo) + jsonb_array_length(news),
    'counts', private.attention_counts(settings.unread_since),
    -- The panel opens by itself once in each sign-in session, when there is something in it.
    'open_panel', jsonb_array_length(todo) + jsonb_array_length(news) > 0 and session is not null
      and session is distinct from settings.panel_session,
    'show_tips', settings.show_tips,
    'morning_email', settings.morning_email,
    'dismissed', coalesce((select jsonb_agg(d.tip) from public.dismissed_tips d where d.profile_id = auth.uid()), '[]'));
end
$$;

CREATE FUNCTION public.my_clock() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with me as (select private.my_zone() as zone where private.is_member()),
  running as (
    select e as entry, (select min(started_at) from public.time_entries where shift_id = e.shift_id) as shift_started
    from public.time_entries e where e.profile_id = auth.uid() and e.ended_at is null
  ),
  last as (
    select project_id, label_id from public.time_entries where profile_id = auth.uid() and kind = 'work' order by started_at desc limit 1
  )
  select jsonb_build_object(
    'timezone', zone,
    'now', private.local_text(now(), zone),
    'running', (select jsonb_build_object('kind', (entry).kind, 'project_id', (entry).project_id, 'label_id', (entry).label_id,
        'note', (entry).note, 'started', private.local_text((entry).started_at, zone), 'shift_started', private.local_text(shift_started, zone),
        'forgotten', private.is_forgotten(entry)) from running),
    'worked_today', coalesce((
      select sum(d.minutes) from public.time_entries e
      cross join lateral private.minutes_by_day(e.started_at, private.counts_until(e, zone), zone) d
      where e.profile_id = auth.uid() and e.kind = 'work' and d.day = (now() at time zone zone)::date
        and (e.ended_at is null or e.ended_at > now() - interval '2 days')), 0),
    'last', (select to_jsonb(last) from last),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name)) from public.projects
      where not archived and (id = private.my_project_id() or private.can_view_project(id))), '[]'),
    'labels', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name)) from public.time_labels
      where profile_id = auth.uid() and not archived), '[]'))
  from me
$$;

CREATE FUNCTION public.my_feedback() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(private.feedback_json(f) order by f.created_at desc), '[]'::jsonb)
  from public.feedback f where f.sender_id = auth.uid() and private.is_member()
$$;

CREATE FUNCTION public.my_github() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'employee_id', e.id,
    'login', (select login from public.github_accounts where employee_id = e.id),
    'repositories', coalesce((select jsonb_agg(full_name order by lower(full_name))
      from public.project_repositories where project_id = e.project_id), '[]'::jsonb))
  from public.employees e where e.id = private.my_employee_id()
$$;

CREATE FUNCTION public.my_knowledge_drafts() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(private.knowledge_draft_json(d) order by d.updated_at desc), '[]'::jsonb)
  from public.knowledge_drafts d where d.writer_id = auth.uid() and private.reads_knowledge(d.project_id)
$$;

CREATE FUNCTION public.my_project() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'description', p.description, 'day', today,
    'weekdays', coalesce(to_jsonb(schedule.weekdays), '[]'::jsonb),
    'start_time', to_char(schedule.start_time, 'HH24:MI'),
    'today', coalesce((
      select jsonb_agg(jsonb_build_object('start_time', to_char(m.start_time, 'HH24:MI'),
        'status', case when mark.attended then 'attended' when m.status = 'done' then 'missed' else m.status end)
        order by m.start_time)
      from private.meetings_today(p.id, today) as m
      cross join lateral (select exists (select 1 from public.attendance a
        where a.meeting_id = m.meeting_id and a.employee_id = e.id) as attended) as mark
      where mark.attended or private.was_active_on(e.start_date, e.archived_at, today, p.timezone)), '[]'::jsonb),
    'next', (select jsonb_build_object('day', n.day, 'start_time', to_char(n.start_time, 'HH24:MI'))
      from private.next_meeting(p.id, today) as n))
  from public.employees e
  join public.projects p on p.id = e.project_id
  cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
  left join lateral (
    select s.weekdays, s.start_time from public.project_schedules s
    where s.project_id = p.id order by s.effective_from desc limit 1) as schedule on true
  where e.id = private.my_employee_id()
$$;

CREATE FUNCTION public.my_records() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.records_of(private.my_employee_id()) $$;

CREATE FUNCTION public.my_register() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.meeting_register(e.project_id, e.id, 12) from public.employees e where e.id = private.my_employee_id()
$$;

CREATE FUNCTION public.my_report_weeks() RETURNS TABLE(week_start date, due_on date, status text, report_id uuid, late boolean, project_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select week_start, due_on, status, report_id, late, project_name from private.my_weeks() order by week_start desc $$;

CREATE FUNCTION public.my_review_options() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'connected', private.github_id_of(me.id) is not null,
    'requests_left', private.review_requests_left(me.id),
    'pulls', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'repo', r.full_name, 'number', p.number, 'title', p.title, 'draft', p.draft,
        'files_changed', p.files_changed, 'additions', p.additions, 'deletions', p.deletions,
        -- Nobody can be asked about the same pull request twice in 24 hours.
        'asked', coalesce((select jsonb_agg(distinct q.reviewer_id) from public.review_requests q
          where q.pull_request_id = p.id and q.email_status <> 'failed' and q.cancelled_at is null
            and q.requested_at > now() - interval '24 hours'), '[]'::jsonb),
        -- Nor someone the pull request already waits for on GitHub.
        'on_github', coalesce((select jsonb_agg(distinct q.reviewer_id) from public.review_requests q
          where q.pull_request_id = p.id and q.source = 'github' and private.still_waiting(q)), '[]'::jsonb))
        order by p.created_at desc)
      from public.pull_requests p
      join public.project_repositories r on lower(r.full_name) = p.repo and r.project_id = me.project_id
      where p.state = 'open' and p.author_id = private.github_id_of(me.id)), '[]'::jsonb),
    'teammates', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'has_email', e.email is not null,
        'connected', private.github_id_of(e.id) is not null) order by lower(e.full_name), e.id)
      from public.employees e where e.project_id = me.project_id and private.is_working(e) and e.id <> me.id), '[]'::jsonb))
  from public.employees me where me.id = private.my_employee_id()
$$;

CREATE FUNCTION public.my_reviews() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with me as (
    select e.id, e.person_id, e.project_id, private.my_github_id() as github_id, p.timezone,
      (private.project_today(p.id) - 29)::timestamp at time zone p.timezone as starts
    from public.employees e join public.projects p on p.id = e.project_id where e.id = private.my_employee_id()
  ), pulls as (
    -- In every project they have been on. Two projects can use the same repository.
    select distinct on (p.id) p.*, r.full_name from me
    join public.employees past on past.person_id = me.person_id
    join public.project_repositories r on r.project_id = past.project_id
    join public.pull_requests p on p.repo = lower(r.full_name)
  ), asked as (
    select distinct on (q.pull_request_id, q.reviewer_id) q.* from me
    join public.employees past on past.person_id = me.person_id
    join public.review_requests q on q.requester_id = past.id
    -- A GitHub request that was taken back there is gone. One asked here stays, to show what became of it.
    where q.email_status <> 'failed' and (q.cancelled_at is null or q.source = 'app')
    order by q.pull_request_id, q.reviewer_id, q.requested_at desc
  ), mine as (
    select q.pull_request_id, max(q.requested_at) as last_asked,
      jsonb_agg(jsonb_build_object('name', e.full_name, 'requested_at', q.requested_at, 'email_status', q.email_status, 'source', q.source,
        'state', v.state, 'reviewed_at', v.submitted_at) order by lower(e.full_name)) as reviewers
    from asked q join public.employees e on e.id = q.reviewer_id
    -- Their latest decision since they were asked. A comment counts only when there is no decision.
    left join lateral (
      select r.state, r.submitted_at from public.pr_reviews r
      where r.pull_request_id = q.pull_request_id and r.reviewer_id = private.github_id_of(q.reviewer_id) and r.submitted_at >= q.requested_at
      order by r.state = 'commented', r.submitted_at desc limit 1) as v on true
    group by q.pull_request_id
  )
  select jsonb_build_object(
    'connected', me.github_id is not null, 'timezone', me.timezone,
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object('repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url,
        'from', e.full_name, 'since', w.since, 'source', (
          select q.source from public.review_requests q
          where q.pull_request_id = w.pull_request_id and q.reviewer_id = w.reviewer_id and q.requester_id = w.requester_id
            and q.cancelled_at is null and q.email_status <> 'failed'
          order by q.requested_at limit 1)) order by w.since, p.number)
      from private.waiting_requests(me.project_id) w join pulls p on p.id = w.pull_request_id
      join public.employees e on e.id = w.requester_id where w.reviewer_id = me.id), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url, 'state', p.state,
        'merged_at', p.merged_at, 'merged_by', case when p.state = 'merged' then coalesce(
          (select e.full_name from public.github_accounts g join public.employees e on e.id = g.employee_id
           where g.github_user_id = p.merged_by_id and e.project_id = me.project_id), p.merged_by_login) end,
        'reviewers', m.reviewers) order by m.last_asked desc, p.number desc)
      from (select * from mine order by last_asked desc limit 50) as m join pulls p on p.id = m.pull_request_id), '[]'::jsonb),
    'given', (select count(*) from pulls p join public.pr_reviews v on v.pull_request_id = p.id
      where v.reviewer_id = me.github_id and v.reviewer_id is distinct from p.author_id and v.submitted_at >= me.starts),
    'received', (select count(*) from pulls p join public.pr_reviews v on v.pull_request_id = p.id
      where p.author_id = me.github_id and v.reviewer_id is distinct from p.author_id and v.submitted_at >= me.starts),
    'merged', (select count(*) from pulls p where p.author_id = me.github_id and p.merged_at >= me.starts))
  from me
$$;

CREATE FUNCTION public.my_time(p_from date, p_to date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with me as (
    select zone, p_from::timestamp at time zone zone as range_start, (p_to + 1)::timestamp at time zone zone as range_end
    from (select private.my_zone() as zone) as z where private.is_member() and private.check_time_range(p_from, p_to)
  ),
  entries as (
    select e.*, me.zone, until, (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'minutes', d.minutes) order by d.day), '[]')
      from private.minutes_by_day(e.started_at, until, me.zone) d where d.day between p_from and p_to) as days
    from me join public.time_entries e on e.profile_id = auth.uid() and e.started_at < me.range_end
      and (e.ended_at is null or e.ended_at > me.range_start)
    cross join lateral private.counts_until(e, me.zone) as until
  ),
  shifts as (
    select min(e.started_at) as started, case when bool_and(e.ended_at is not null) then max(e.ended_at) end as ended, me.zone
    from me join public.time_entries e on e.profile_id = auth.uid() and e.kind = 'work'
    group by e.shift_id, me.zone, me.range_start, me.range_end
    having min(e.started_at) >= me.range_start and min(e.started_at) < me.range_end
  ),
  used as (select project_id, label_id, min(started_at) as first from public.time_entries
    where profile_id = auth.uid() and kind = 'work' group by project_id, label_id)
  select jsonb_build_object(
    'timezone', zone,
    'entries', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'kind', kind, 'project_id', project_id, 'label_id', label_id, 'start', private.local_text(started_at, zone),
        'end', private.local_text(ended_at, zone), 'note', note, 'manual', manual, 'edited', edited_at is not null,
        'locked', private.is_time_locked(ended_at, unlocked_until), 'sharing', sharing, 'shared_with', shared_with, 'days', days)
      order by started_at) from entries), '[]'),
    'shifts', coalesce((select jsonb_agg(jsonb_build_object('start', private.local_text(started, zone), 'end', private.local_text(ended, zone))
      order by started) from shifts), '[]'),
    -- Everything ever used, oldest first, so that each keeps its colour in every range.
    'things', coalesce((select jsonb_agg(jsonb_build_object('project_id', u.project_id, 'label_id', u.label_id, 'name', coalesce(p.name, l.name))
      order by u.first) from used u left join public.projects p on p.id = u.project_id left join public.time_labels l on l.id = u.label_id), '[]'))
  from me
$$;

CREATE FUNCTION public.my_to_dos() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'notes', t.notes, 'due_on', t.due_on,
      'project_id', t.project_id, 'project', p.name, 'done', t.done, 'sharing', t.sharing, 'shared_with', t.shared_with)
    order by t.done, t.done_at desc, t.due_on nulls last, t.created_at), '[]')
  from (
    select *, row_number() over (partition by done order by done_at desc) as place from public.to_dos
    where profile_id = auth.uid() and private.is_member()
  ) as t
  left join public.projects p on p.id = t.project_id
  where not t.done or t.place <= 100
$$;

CREATE FUNCTION public.my_waiting_review_requests() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if private.my_project_id() is null then
    return '[]';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'url', pr.url))
    from private.waiting_requests(private.my_project_id()) w
    join public.pull_requests pr on pr.id = w.pull_request_id
    join lateral (
      select q.id from public.review_requests q
      where q.pull_request_id = w.pull_request_id and q.reviewer_id = w.reviewer_id and q.cancelled_at is null
      order by q.requested_at desc limit 1) r on true
    where w.reviewer_id = private.my_employee_id()), '[]');
end
$$;

CREATE FUNCTION public.my_work() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'assigned', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.assignee_id = auth.uid() and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'escalated', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from private.escalated_to_me() i where i.assignee_id is distinct from auth.uid()), '[]'::jsonb),
    'waiting_on', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.created_by = auth.uid() and i.assignee_id <> auth.uid()
        and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'blockers', coalesce((select jsonb_agg(private.blocker_json(b) order by b.created_at desc)
      from public.blockers b where b.resolved_at is null and private.works_on(b.project_id)), '[]'::jsonb))
$$;

CREATE FUNCTION public.my_work_projects() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name,
    'default_due_on', private.add_working_days(private.project_today(p.id), p.work_due_days)) order by p.name), '[]'::jsonb)
  from public.projects p where not p.archived and private.works_on(p.id)
$$;

CREATE FUNCTION public.new_calendar_link() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.is_member() then
    raise exception 'only people with an account have a calendar' using errcode = '42501';
  end if;
  insert into public.calendar_links (profile_id, token_hash) values (auth.uid(), sha256(convert_to(token, 'UTF8')))
  on conflict (profile_id) do update set token_hash = excluded.token_hash, created_at = now();
  return token;
end
$$;

CREATE FUNCTION public.open_feedback(p_feedback_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  f public.feedback;
begin
  select * into f from public.feedback where id = p_feedback_id;
  if f.id is null or not private.can_read_feedback(f.id) then
    return null;
  end if;
  if f.sender_id = auth.uid() then
    update public.feedback set sender_seen_at = now() where id = f.id;
  end if;
  return private.feedback_json(f) || jsonb_build_object(
    'can_reply', true,
    'can_set_status', private.is_super_admin(),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.created_at, 'kind', e.kind, 'status', e.status, 'note', e.note,
        'fixed_in', e.fixed_in, 'by', coalesce(private.person_name(e.actor_id), 'Someone who left'),
        'by_owner', e.actor_id is distinct from f.sender_id) order by e.created_at)
      from public.feedback_events e where e.feedback_id = f.id
    ), '[]'::jsonb),
    'screenshot', f.screenshot
  );
end
$$;

CREATE FUNCTION public.own_project(p public.profiles) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.project_id from public.employees e
  where e.profile_id = p.id and e.status = 'active' and p.role = 'employee'
    and (p.id = (select auth.uid()) or private.is_super_admin())
  order by e.created_at desc limit 1
$$;

CREATE FUNCTION public.people_to_share_with() RETURNS TABLE(id uuid, name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with people as materialized (
    select p.id, p.email, private.person_name(p.id) as name from public.profiles p
    where (select private.is_member()) and p.id <> auth.uid() and (p.role in ('super_admin', 'admin')
      or p.role = 'employee' and exists (select 1 from public.employees e where e.profile_id = p.id and e.status = 'active'))
  )
  select id, case when count(*) over (partition by lower(name)) > 1 and name <> email then name || ' (' || email || ')' else name end
  from people order by lower(name), email
$$;

CREATE FUNCTION public.project_conversations(p_project_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'subject', c.subject, 'last_activity_at', c.last_activity_at,
      'sent', totals.sent, 'received', totals.received, 'problems', totals.problems, 'held', totals.held, 'people', totals.people)
    order by c.last_activity_at desc, c.id), '[]'::jsonb)
  from public.email_conversations c
  cross join lateral (
    select count(distinct e.id) filter (where e.direction = 'sent' and r.status not in ('held', 'refused')) as sent,
      count(distinct e.id) filter (where e.direction = 'received') as received,
      count(*) filter (where r.status in ('bounced', 'complaint', 'failed', 'refused')) as problems,
      count(*) filter (where r.status = 'held') as held,
      coalesce(jsonb_agg(distinct p.full_name) filter (where p.id is not null), '[]'::jsonb) as people
    from public.emails e
    left join public.email_recipients r on r.email_id = e.id
    left join public.employees p on p.id = coalesce(e.employee_id, r.employee_id)
    where e.conversation_id = c.id
  ) as totals
  where c.project_id = p_project_id
$$;

CREATE FUNCTION public.project_file_list(p_project_id uuid DEFAULT NULL::uuid) RETURNS TABLE(id uuid, title text, purpose text, kind public.file_kind, url text, added_by_name text, created_at timestamp with time zone, can_edit boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select f.id, f.title, f.purpose, f.kind, f.url,
    coalesce((select e.full_name from public.employees e where e.profile_id = f.added_by limit 1), p.full_name),
    f.created_at, private.can_manage_project(f.project_id)
      or (f.added_by = auth.uid() and f.project_id = private.my_project_id())
  from public.project_files f left join public.profiles p on p.id = f.added_by
  where f.project_id = case when private.can_view_project(p_project_id) then p_project_id else private.my_project_id() end
  order by f.created_at desc, f.id
$$;

CREATE FUNCTION public.project_meetings(p_project_id uuid, p_limit integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with listed as (
    select m.id, m.meeting_date as day, m.start_time, m.name, m.status::text, m.cancel_reason,
      m.finished_at is not null as finished,
      -- The start of the notes, on one line.
      nullif(left(btrim(regexp_replace(left(m.notes, 1000), '\s+', ' ', 'g')), 140), '') as notes_preview
    from public.meetings m where m.project_id = p_project_id and private.can_view_project(p_project_id)
    union all
    select null, d.day, d.start_time, private.meeting_name(d.day, d.start_time), d.status, null, false, null
    from private.project_today(p_project_id) as today
    cross join lateral private.schedule_days(p_project_id, null, today, today) as d
    where d.status = 'not_recorded' and private.can_view_project(p_project_id)
    order by day desc, start_time desc
    limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'meeting_date', l.day, 'start_time', to_char(l.start_time, 'HH24:MI'), 'name', l.name,
    'status', l.status, 'cancel_reason', l.cancel_reason, 'finished', l.finished,
    'attended', (select count(*) from public.attendance a where a.meeting_id = l.id),
    'expected', (select count(*) from public.employees e join public.projects p on p.id = e.project_id
      where e.project_id = p_project_id and (private.was_active_on(e.start_date, e.archived_at, l.day, p.timezone)
        or exists (select 1 from public.attendance a where a.meeting_id = l.id and a.employee_id = e.id))),
    'notes_preview', l.notes_preview
  ) order by l.day desc, l.start_time desc), '[]'::jsonb) from listed l
$$;

CREATE FUNCTION public.project_people(p_project_id uuid) RETURNS TABLE(id uuid, full_name text, status public.employee_status, moved_to uuid, left_on date)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.id, e.full_name, e.status, e.moved_to, e.left_on from public.employees e
  where e.project_id = p_project_id and private.can_view_project(p_project_id)
  order by lower(e.full_name), e.id
$$;

CREATE FUNCTION public.project_pull_requests(p_project_id uuid, p_period text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with project as (
    select p.id, p.timezone, private.project_today(p.id) as today, p.start_date
    from public.projects p where p.id = p_project_id and private.can_view_project(p.id)
  ), dates as (
    select p.*, case when p_period = '30-days' then today - 29 else r.from_date end as from_date,
      case when p_period = '30-days' then today else r.to_date end as to_date
    from project p cross join lateral private.report_period(p_period, p_from, p_to, p.today, p.start_date) as r
  ), range as (
    select *, coalesce(from_date::timestamp at time zone timezone, '-infinity') as starts,
      coalesce((to_date + 1)::timestamp at time zone timezone, 'infinity') as ends from dates
  ), pulls as (
    select p.*, r.full_name, v.reviews, v.times as review_times, q.requests, q.times as request_times
    from range
    join public.project_repositories r on r.project_id = range.id
    join public.pull_requests p on p.repo = lower(r.full_name)
    cross join lateral (
      select array_agg(all_reviews.submitted_at) as times,
        coalesce(jsonb_agg(jsonb_build_object('github_id', reviewer_id, 'login', reviewer_login, 'state', state, 'submitted_at', submitted_at)
          order by submitted_at) filter (where place = 1), '[]'::jsonb) as reviews
      from (
        -- Each reviewer's latest decision. A comment counts only when there is no decision.
        select x.*, row_number() over (partition by x.reviewer_id, x.reviewer_login order by x.state = 'commented', x.submitted_at desc) as place
        from public.pr_reviews x where x.pull_request_id = p.id and x.reviewer_id is distinct from p.author_id
      ) as all_reviews
    ) as v
    cross join lateral (
      select array_agg(all_requests.requested_at) as times,
        coalesce(jsonb_agg(jsonb_build_object('employee_id', reviewer_id, 'requested_at', requested_at, 'email_status', email_status, 'source', source)
          order by requested_at) filter (where place = 1), '[]'::jsonb) as requests
      from (
        select x.*, row_number() over (partition by x.reviewer_id order by x.requested_at desc) as place
        from public.review_requests x where x.pull_request_id = p.id and x.project_id = range.id
          and (x.cancelled_at is null or x.source = 'app')
      ) as all_requests
    ) as q
  ), moments as (
    select pulls.id, max(m.at) as activity_at, bool_or(m.at >= range.starts and m.at < range.ends) as in_period
    from pulls cross join range cross join lateral unnest(
      array[pulls.created_at, pulls.merged_at, pulls.closed_at, pulls.updated_at] || pulls.review_times || pulls.request_times) as m (at)
    group by pulls.id
  )
  select jsonb_build_object('from', range.from_date, 'to', range.to_date, 'timezone', range.timezone,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'archived', e.status = 'archived', 'moved', e.moved_to is not null,
        'github_id', case when not exists (select 1 from public.employees again
          where again.person_id = e.person_id and again.project_id = e.project_id and again.created_at > e.created_at)
          then private.github_id_of(e.id) end))
      from public.employees e where e.project_id = range.id), '[]'::jsonb),
    'pulls', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url,
        'author_id', p.author_id, 'author_login', p.author_login, 'state', p.state, 'draft', p.draft, 'created_at', p.created_at,
        'merged_at', p.merged_at, 'merged_by_id', p.merged_by_id, 'merged_by_login', p.merged_by_login,
        'merged_in_period', coalesce(p.merged_at >= range.starts and p.merged_at < range.ends, false),
        'activity_at', m.activity_at, 'reviews', p.reviews, 'requests', p.requests) order by m.activity_at desc, p.id)
      from pulls p join moments m on m.id = p.id where m.in_period), '[]'::jsonb))
  from range
$$;

CREATE FUNCTION public.project_register(p_project_id uuid, p_limit integer DEFAULT 12) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select private.meeting_register(p_project_id, null, p_limit) where private.can_view_project(p_project_id) $$;

CREATE FUNCTION public.project_reviews(p_project_id uuid, p_period text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with project as (
    select p.id, p.timezone, private.project_today(p.id) as today, p.start_date
    from public.projects p where p.id = p_project_id and private.can_view_project(p.id)
  ), dates as (
    select p.*, case when p_period = '30-days' then today - 29 else r.from_date end as from_date,
      case when p_period = '30-days' then today else r.to_date end as to_date
    from project p cross join lateral private.report_period(p_period, p_from, p_to, p.today, p.start_date) as r
  ), range as (
    select *, coalesce(from_date::timestamp at time zone timezone, '-infinity') as starts,
      coalesce((to_date + 1)::timestamp at time zone timezone, 'infinity') as ends from dates
  ), pulls as materialized (
    select p.*, r.full_name from project
    join public.project_repositories r on r.project_id = project.id
    join public.pull_requests p on p.repo = lower(r.full_name)
  ), reviews as materialized (
    select v.*, p.author_id, p.author_login from pulls p join public.pr_reviews v on v.pull_request_id = p.id
    where v.reviewer_id is distinct from p.author_id
  ), reviewed as (
    select pull_request_id, min(submitted_at) as first_at from reviews group by 1
  ), activity as (
    select author_id as github_id, author_login as login, 'opened' as kind, count(*) as total
    from pulls, range where created_at >= starts and created_at < ends group by 1, 2
    union all
    select author_id, author_login, 'merged', count(*) from pulls, range where merged_at >= starts and merged_at < ends group by 1, 2
    union all
    select reviewer_id, reviewer_login, state, count(*)
    from reviews, range where submitted_at >= starts and submitted_at < ends group by 1, 2, 3
  ), waiting as materialized (
    select w.* from project cross join lateral private.waiting_requests(project.id) as w
  ), answered as (
    select q.reviewer_id, v.first_at, min(q.requested_at) as since
    from project join public.review_requests q on q.project_id = project.id and q.email_status <> 'failed'
    cross join lateral (select min(submitted_at) as first_at from reviews r
      where r.pull_request_id = q.pull_request_id and r.reviewer_id = private.github_id_of(q.reviewer_id) and r.submitted_at >= q.requested_at) as v
    cross join range where v.first_at >= starts and v.first_at < ends
    group by q.reviewer_id, q.pull_request_id, v.first_at
  )
  select jsonb_build_object(
    'from', range.from_date, 'to', range.to_date,
    'opened', (select count(*) from pulls where created_at >= starts and created_at < ends),
    'merged', (select count(*) from pulls where merged_at >= starts and merged_at < ends),
    'first_review_seconds', (
      select percentile_cont(0.5) within group (order by extract(epoch from r.first_at - p.created_at))
      from pulls p join reviewed r on r.pull_request_id = p.id where r.first_at >= starts and r.first_at < ends),
    'merge_seconds', (
      select percentile_cont(0.5) within group (order by extract(epoch from merged_at - created_at))
      from pulls where merged_at >= starts and merged_at < ends),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'archived', e.status = 'archived', 'moved', e.moved_to is not null,
        -- Someone who came back has two records here. The newer one gets the figures.
        'github_id', case when not exists (select 1 from public.employees again
          where again.person_id = e.person_id and again.project_id = e.project_id and again.created_at > e.created_at)
          then private.github_id_of(e.id) end,
        'waiting', (select count(*) from waiting w where w.reviewer_id = e.id),
        'response_seconds', (select percentile_cont(0.5) within group (order by extract(epoch from a.first_at - a.since))
          from answered a where a.reviewer_id = e.id)))
      from public.employees e where e.project_id = range.id), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(to_jsonb(a)) from activity a), '[]'::jsonb),
    'pairs', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select author_id, author_login, reviewer_id, reviewer_login, count(*) as total
      from reviews where submitted_at >= starts and submitted_at < ends group by 1, 2, 3, 4) as x), '[]'::jsonb),
    'merged_by', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select merged_by_id as github_id, coalesce(merged_by_login, 'ghost') as login, count(*) as total,
        count(*) filter (where not exists (select 1 from reviews r
          where r.pull_request_id = p.id and r.state = 'approved' and r.submitted_at <= p.merged_at)) as unapproved
      from pulls p where merged_at >= starts and merged_at < ends group by 1, 2) as x), '[]'::jsonb),
    -- Waiting since someone was asked, or since it was opened when nobody has looked at it.
    'stale', coalesce((select jsonb_agg(to_jsonb(x) order by x.since, x.number) from (
      select p.full_name as repo, p.number, p.title, p.url, p.author_id, p.author_login, w.since
      from pulls p cross join lateral (
        select coalesce((select min(since) from waiting where pull_request_id = p.id),
          case when not p.draft and not exists (select 1 from reviewed r where r.pull_request_id = p.id) then p.created_at end) as since) as w
      where p.state = 'open' and w.since < now() - interval '2 days') as x), '[]'::jsonb))
  from range
$$;

CREATE FUNCTION public.project_work(p_project_id uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  zone text := (select timezone from public.projects where id = p_project_id);
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'open', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.project_id = p_project_id and i.state in ('open', 'in_progress') and private.can_see_work_item(i)), '[]'::jsonb),
    'blockers', coalesce((select jsonb_agg(private.blocker_json(b) order by b.created_at desc)
      from public.blockers b where b.project_id = p_project_id and b.resolved_at is null), '[]'::jsonb),
    'resolved', coalesce((select jsonb_agg(private.blocker_json(b) order by b.resolved_at desc)
      from public.blockers b where b.project_id = p_project_id and b.resolved_at is not null
        and (p_from is null or (b.resolved_at at time zone zone)::date >= p_from)
        and (p_to is null or (b.resolved_at at time zone zone)::date <= p_to)), '[]'::jsonb));
end
$$;

CREATE FUNCTION public.projects_overview(p_archived boolean DEFAULT false, p_project_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'employee_requests', (select count(*) from public.employee_requests r
      where r.status = 'open' and private.can_decide_requests(r.project_id)),
    -- Only the super admin can see or decide these. Someone who has not yet said
    -- what they want, or asked to join as an employee, is not asking to be an admin.
    'admin_requests', (select count(*) from public.profiles p
      where private.is_super_admin() and p.role = 'pending' and p.organisation is not null
        and not exists (select 1 from public.employee_requests r where r.profile_id = p.id and r.status = 'open')),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'can_manage', private.can_manage_project(p.id), 'timezone', p.timezone,
        'weekdays', coalesce(to_jsonb(schedule.weekdays), '[]'::jsonb),
        'start_time', to_char(schedule.start_time, 'HH24:MI'),
        'day', today,
        'today', meeting.details, 'next', upcoming.details, 'unrecorded', gap.day,
        'percent', private.attendance_report(p.id, 'custom', today - 29, today, null, false) #> '{figures,percent}',
        'reports', case when p.weekly_reports and not p.archived then reports.details end,
        'people', (select count(*) from public.employees e where e.project_id = p.id and e.status = 'active')
      ) order by lower(p.name), p.id)
      from public.projects p
      cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
      left join lateral (
        select s.weekdays, s.start_time from public.project_schedules s
        where s.project_id = p.id order by s.effective_from desc limit 1) as schedule on true
      -- With more than one today, the one still to be started comes first: the others are in the list below it.
      left join lateral (
        select jsonb_build_object('start_time', to_char(m.start_time, 'HH24:MI'), 'status', m.status,
          'meeting_id', m.meeting_id,
          'attended', (select count(*) from public.attendance a where a.meeting_id = m.meeting_id),
          'expected', (select count(*) from public.employees e where e.project_id = p.id and (
            private.was_active_on(e.start_date, e.archived_at, today, p.timezone)
            or exists (select 1 from public.attendance a where a.meeting_id = m.meeting_id and a.employee_id = e.id)))
        ) as details
        from private.meetings_today(p.id, today) as m where not p.archived
        order by array_position(array['not_started', 'in_progress', 'done', 'cancelled'], m.status), m.start_time
        limit 1) as meeting on true
      left join lateral (
        select jsonb_build_object('day', n.day, 'start_time', to_char(n.start_time, 'HH24:MI')) as details
        from private.next_meeting(p.id, today) as n where not p.archived) as upcoming on true
      left join lateral (
        select max(d.day) as day from private.schedule_days(p.id, today - 7, today - 1, today) as d
        where d.status = 'not_recorded' and not p.archived) as gap on true
      left join lateral (
        select jsonb_build_object('week_start', private.week_of(today) - 7,
          'due_on', private.week_of(today) - 1 + p.report_due_weekday,
          'expected', count(*) filter (where w.status <> 'optional'),
          'submitted', count(*) filter (where w.status in ('submitted', 'late')),
          'missing', count(*) filter (where w.status = 'missing')) as details
        from private.report_weeks(p.id) as w where w.week_start = private.week_of(today) - 7) as reports on true
      where private.can_view_project(p.id)
        and case when p_project_id is null then p.archived = p_archived else p.id = p_project_id end), '[]'::jsonb))
  where private.sees_projects()
$$;

CREATE FUNCTION public.projects_to_join() RETURNS TABLE(id uuid, name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.id, p.name from public.projects p
  where not p.archived
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'pending')
  order by p.name
$$;

CREATE FUNCTION public.queue_report_emails(p_now timestamp with time zone DEFAULT now()) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  project record;
  week date;
  added integer := 0;
  step integer;
begin
  delete from public.email_log where created_at < p_now - interval '1 year';
  for project in
    select p.*, (p_now at time zone p.timezone)::date as today from public.projects p
    where p.weekly_reports and not p.archived order by p.id for update
  loop
    -- The newest week whose due day is over: due_on < today.
    week := private.week_of(project.today - 7 - project.report_due_weekday);
    if week > coalesce(project.last_digest_week, '-infinity') then
      update public.projects set last_digest_week = week where id = project.id;
      if exists (select 1 from private.report_weeks(project.id, null, p_now) w
                 where w.week_start = week and w.status <> 'optional') then
        insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, employee_id)
        select concat_ws(':', 'digest', project.id, week, who.id), 'digest', project.id, week,
          who.email, who.profile_id, who.employee_id
        from (
          select p.id, p.email, p.id as profile_id, null::uuid as employee_id
          from public.profiles p where private.project_level(p.id, project.id) is not null
          union all
          select e.id, e.email, null, e.id from public.employees e
          where e.project_id = project.id and e.status = 'active' and e.email is not null and project.share_reports
            -- A tech lead gets the admins' digest, not both.
            and private.project_level(e.profile_id, project.id) is null
        ) as who
        on conflict (key) do nothing;
        get diagnostics step = row_count;
        added := added + step;
      end if;
    end if;

    -- Due tomorrow. A run that comes a day late still reminds on the due day.
    if project.remind_day_before then
      insert into public.email_log (key, kind, project_id, week_start, recipient, employee_id)
      select concat_ws(':', 'reminder', project.id, w.week_start, e.id), 'reminder', project.id, w.week_start, e.email, e.id
      from private.report_weeks(project.id, null, p_now) w join public.employees e on e.id = w.employee_id
      where w.due_on in (project.today, project.today + 1) and w.status in ('due', 'draft', 'reopened')
        and e.status = 'active' and e.email is not null
      on conflict (key) do nothing;
      get diagnostics step = row_count;
      added := added + step;
    end if;
  end loop;
  return added;
end
$$;

CREATE FUNCTION public.queue_submission_emails(p_report_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  added integer;
begin
  insert into public.email_log (key, kind, project_id, week_start, report_id, recipient, profile_id)
  select concat_ws(':', 'submission', r.id, extract(epoch from r.submitted_at), p.id), 'submission', e.project_id,
    r.week_start, r.id, p.email, p.id
  from public.weekly_reports r
  join public.employees e on e.id = r.employee_id
  join public.email_settings s on s.submissions
  join public.profiles p on p.id = s.profile_id and private.project_level(p.id, e.project_id) is not null
    and p.id is distinct from e.profile_id
  where r.id = p_report_id and r.status = 'submitted'
  on conflict (key) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

CREATE FUNCTION public.raise_blocker(p_project_id uuid, p_what text, p_why text, p_unblocker_id uuid DEFAULT NULL::uuid, p_item_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  blocker_id uuid;
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if (select archived from public.projects where id = p_project_id) then
    raise exception 'Project is archived' using errcode = 'PT409';
  end if;
  if p_unblocker_id is not null and not private.is_assignable(p_unblocker_id, p_project_id) then
    raise exception 'Not in this project' using errcode = 'PT422';
  end if;
  if p_item_id is not null and not exists (
    select 1 from public.work_items i where i.id = p_item_id and i.project_id = p_project_id and private.can_see_work_item(i)) then
    raise exception 'Unknown work item' using errcode = 'PT422';
  end if;
  insert into public.blockers (project_id, raised_by, what, why, unblocker_id, blocked_item_id)
  values (p_project_id, auth.uid(), btrim(p_what), btrim(p_why), p_unblocker_id, p_item_id)
  returning id into blocker_id;
  perform private.blocker_event(blocker_id, 'raised', null, null);
  return blocker_id;
end
$$;

CREATE FUNCTION public.reassign_work_item(p_item_id uuid, p_assignee_id uuid, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() is distinct from item.created_by and not private.can_manage_project(item.project_id) then
    raise exception 'Only the creator reassigns' using errcode = '42501';
  end if;
  if item.state not in ('open', 'in_progress') then
    raise exception 'Not open' using errcode = 'PT409';
  end if;
  if not private.is_assignable(p_assignee_id, item.project_id) then
    raise exception 'Cannot be asked here' using errcode = 'PT422';
  end if;
  if p_assignee_id = item.assignee_id then
    return;
  end if;
  update public.work_items set assignee_id = p_assignee_id, state = 'open', updated_at = now() where id = item.id;
  perform private.work_event(item.id, 'reassigned', 'open', p_assignee_id, p_note);
  -- An "I'm on it" item takes its blocker with it: the new assignee is now the one on it.
  if item.blocker_id is not null then
    update public.blockers set taken_by = p_assignee_id, taken_at = now()
    where id = item.blocker_id and resolved_at is null and taken_by = item.assignee_id;
    if found then
      perform private.blocker_event(item.blocker_id, 'taken', null, item.id);
    end if;
  end if;
end
$$;

CREATE FUNCTION public.receive_answer(p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_problem text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  mine public.email_reply_addresses;
  admin public.profiles;
  person public.employees;
  project uuid;
  saved uuid;
  wrong text;
begin
  select * into mine from public.email_reply_addresses where token = p_token;
  if not found then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('receive ' || p_received_id));
  select id into saved from public.emails where received_id = p_received_id and conversation_id = mine.conversation_id;
  if saved is null then
    select * into admin from public.profiles where id = mine.profile_id;
    select * into person from public.employees where id = mine.employee_id;
    select project_id into project from public.email_conversations where id = mine.conversation_id;
    wrong := case
      when p_problem = 'loop' then 'loop'
      when p_from is distinct from lower(admin.email) then 'sender'
      when p_problem is not null then p_problem
      else private.answer_problem(admin.id, person.id, project) end;
    insert into public.emails (conversation_id, direction, from_address, subject, attachment_names, received_id, message_ids, problem, answers)
    values (mine.conversation_id, 'sent', case when wrong is null then admin.email else p_from end, left(p_subject, 998),
      p_attachment_names, p_received_id, array_remove(array[nullif(p_message_id, '')], null), wrong,
      -- The one they answered, or else the person's latest.
      (select e.id from public.emails e
        where e.conversation_id = mine.conversation_id and e.direction = 'received' and e.employee_id = person.id
        order by coalesce(e.message_ids && p_answers, false) desc, e.happened_at desc limit 1))
    returning id into saved;
    update public.email_conversations set last_activity_at = now() where id = mine.conversation_id;
    perform pg_advisory_xact_lock(hashtext('claim_email'));
    insert into public.email_recipients (email_id, address, employee_id, token, status)
    values (saved, coalesce(person.email, ''), person.id,
      case when wrong is null then encode(extensions.gen_random_bytes(16), 'hex') end,
      case when wrong is not null then 'refused' when private.can_send_on() then 'sending' else 'held' end);
  end if;
  return (select private.email_to_send(r.id) from public.email_recipients r where r.email_id = saved);
end
$$;

CREATE FUNCTION public.receive_reply(p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  answered public.email_recipients;
  conversation uuid;
  saved uuid;
begin
  select * into answered from public.email_recipients where token = p_token;
  if not found then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('receive ' || p_received_id));
  select conversation_id into conversation from public.emails where id = answered.email_id;
  select id into saved from public.emails where received_id = p_received_id and conversation_id = conversation;
  if saved is null then
    insert into public.emails (conversation_id, direction, from_address, employee_id, subject, attachment_names, received_id, message_ids)
    values (conversation, 'received', p_from, answered.employee_id, left(p_subject, 998), p_attachment_names, p_received_id,
      array_remove(array[nullif(p_message_id, '')], null))
    returning id into saved;
    update public.email_conversations set last_activity_at = now() where id = conversation;
    perform pg_advisory_xact_lock(hashtext('claim_email'));
    insert into public.email_recipients (email_id, address, status)
    select saved, p.email, case when private.can_send_on() then 'sending' else 'held' end
    from public.profiles p where p.id = private.conversation_admin(conversation);
  end if;
  return (select private.email_to_send(r.id) from public.email_recipients r where r.email_id = saved);
end
$$;

CREATE FUNCTION public.record_delivery(p_recipient_id uuid, p_status text, p_resend_id text DEFAULT NULL::text, p_message_id text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  saved uuid;
  steps constant text[] := array['sending', 'sent', 'delivered', 'failed', 'bounced', 'complaint'];
begin
  update public.email_recipients set
    resend_id = coalesce(p_resend_id, resend_id),
    message_id = coalesce(p_message_id, message_id),
    status = case when array_position(steps, p_status) > array_position(steps, status) then p_status else status end
  where id = p_recipient_id returning email_id into saved;
  if p_message_id is not null then
    update public.emails set message_ids = message_ids || p_message_id
    where id = saved and not p_message_id = any (message_ids);
  end if;
  update public.review_requests set
    resend_id = coalesce(p_resend_id, resend_id),
    email_status = case when array_position(steps, p_status) > array_position(steps, email_status) then p_status else email_status end
  where id = p_recipient_id;
  if p_status <> 'sending' then
    update public.email_log set delivery = p_status
    where id = p_recipient_id and array_position(steps, p_status) > coalesce(array_position(steps, delivery), 0);
    update public.profiles set request_delivery = p_status
    where id = p_recipient_id and array_position(steps, p_status) > coalesce(array_position(steps, request_delivery), 0);
  end if;
end
$$;

CREATE FUNCTION public.reject_employee_request(p_profile_id uuid, p_reason text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  project uuid;
begin
  select project_id into project from public.employee_requests where profile_id = p_profile_id and status = 'open';
  if found and not private.can_decide_requests(project) then
    raise exception 'you cannot decide this request' using errcode = '42501';
  end if;
  update public.employee_requests set status = 'rejected', reject_reason = nullif(btrim(p_reason), '')
  where profile_id = p_profile_id and status = 'open'
  returning project_id into project;
  if not found then
    raise exception 'this request is no longer open' using errcode = 'P0002';
  end if;
  -- The reason is free text about a person, so it stays out of the log.
  perform private.write_audit('employee_request.rejected', 'profile', p_profile_id, project, null, null);
end
$$;

CREATE FUNCTION public.release_held_email() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item record;
  wrong text;
begin
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  if not private.can_send_on() then
    return null;
  end if;
  for item in
    select r.id, r.employee_id, e.id as email_id, e.direction, e.from_address, e.conversation_id, c.project_id
    from public.email_recipients r join public.emails e on e.id = r.email_id
    join public.email_conversations c on c.id = e.conversation_id
    -- One that could not be sent last time goes after the others.
    where r.status = 'held' order by r.released_at nulls first, e.happened_at, r.id
  loop
    if item.direction = 'sent' then
      wrong := private.answer_problem((select id from public.profiles where email = item.from_address), item.employee_id, item.project_id);
      if wrong is not null then
        update public.emails set problem = wrong where id = item.email_id;
        update public.email_recipients set status = 'refused', token = null where id = item.id;
        continue;
      end if;
      update public.email_recipients set address = (select email from public.employees where id = item.employee_id) where id = item.id;
    else
      update public.email_recipients set address = (select email from public.profiles where id = private.conversation_admin(item.conversation_id))
      where id = item.id;
    end if;
    update public.email_recipients set status = 'sending', released_at = now() where id = item.id;
    return private.email_to_send(item.id);
  end loop;
  return null;
end
$$;

CREATE FUNCTION public.renew_manager_invite(p_invite_id uuid, p_email_them boolean DEFAULT false) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can renew invites' using errcode = '42501';
  end if;
  update public.manager_invites set expires_at = now() + interval '30 days'
  where id = p_invite_id and used_at is null and revoked_at is null;
  if not found then
    raise exception 'this invite is used or revoked' using errcode = 'PT409';
  end if;
  perform private.write_audit('manager_invite.renewed', 'manager_invite', p_invite_id, null, null, null);
  return coalesce(p_email_them, false) and private.claim_invite_email('manager_invite.emailed', 'manager_invite', p_invite_id, null);
end
$$;

CREATE FUNCTION public.reopen_blocker(p_blocker_id uuid, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  blocker public.blockers := private.lock_blocker(p_blocker_id);
begin
  if auth.uid() is distinct from blocker.raised_by and not private.can_manage_project(blocker.project_id)
    and not (private.is_admin() and private.can_view_project(blocker.project_id)) then
    raise exception 'Only the person who raised it or a manager' using errcode = '42501';
  end if;
  if blocker.resolved_at is null then
    raise exception 'Not resolved' using errcode = 'PT409';
  end if;
  if nullif(btrim(p_note), '') is null or char_length(p_note) > 2000 then
    raise exception 'Write a note' using errcode = 'PT422';
  end if;
  -- Whoever was on it is no longer.
  update public.blockers set resolved_at = null, resolved_by = null, resolution_note = null, taken_by = null, taken_at = null
  where id = blocker.id;
  perform private.blocker_event(blocker.id, 'reopened', p_note, null);
end
$$;

CREATE FUNCTION public.reopen_report(p_report_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  report public.weekly_reports;
begin
  if not private.can_manage_employee((select employee_id from public.weekly_reports where id = p_report_id)) then
    raise exception 'you cannot reopen this report' using errcode = '42501';
  end if;
  if private.is_own_record((select employee_id from public.weekly_reports where id = p_report_id)) then
    raise exception 'you cannot reopen your own report' using errcode = '42501';
  end if;
  update public.weekly_reports set status = 'reopened', reopened_at = now()
  where id = p_report_id and status = 'submitted' returning * into report;
  if not found then
    raise exception 'this report is not submitted' using errcode = 'P0002';
  end if;
  perform private.write_audit('report.reopened', 'report', report.employee_id,
    (select project_id from public.employees where id = report.employee_id), null,
    jsonb_build_object('week_start', report.week_start));
end
$$;

CREATE FUNCTION public.reply_address_owner(p_token text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when exists (select 1 from public.email_recipients where token = p_token) then 'person'
    when exists (select 1 from public.email_reply_addresses where token = p_token) then 'admin' end
$$;

CREATE FUNCTION public.reply_feedback(p_feedback_id uuid, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  f public.feedback := private.lock_feedback(p_feedback_id);
begin
  if btrim(coalesce(p_note, '')) = '' or char_length(p_note) > 5000 then
    raise exception 'Write a reply' using errcode = '22023';
  end if;
  insert into public.feedback_events (feedback_id, actor_id, kind, note) values (f.id, auth.uid(), 'reply', btrim(p_note));
  update public.feedback set updated_at = now(),
    sender_seen_at = case when sender_id = auth.uid() then now() else sender_seen_at end
  where id = f.id;
end
$$;

CREATE FUNCTION public.report_minutes(p_employee_id uuid, p_week date) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  -- Their own week, or what they share with the viewer. Breaks never count.
  select coalesce((
    select sum(d.minutes) from public.profiles a
    join public.time_entries e on e.profile_id = a.id and e.project_id = p.id and e.kind = 'work' and e.ended_at is not null
    cross join lateral private.minutes_by_day(e.started_at, e.ended_at, p.timezone) d
    where (a.id = person.profile_id or (person.profile_id is null and a.email = person.email)) and d.day between p_week and p_week + 6
      and (a.id = (select auth.uid()) or private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with))), 0)::integer
  from public.employees person join public.projects p on p.id = person.project_id
  where person.id = p_employee_id and (private.is_own_record(person.id) or private.can_view_project(p.id))
$$;

CREATE FUNCTION public.repositories_to_sync() RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select distinct lower(r.full_name) from public.project_repositories r
  join public.projects p on p.id = r.project_id where not p.archived
$$;

CREATE FUNCTION public.request_review(p_pull_request_id uuid, p_reviewer_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  people integer := (select count(distinct id) from unnest(p_reviewer_ids) as id);
  me public.employees;
  pull public.pull_requests;
  full_repo text;
  asked jsonb;
  saved jsonb;
begin
  select e.* into me from public.employees e join public.projects p on p.id = e.project_id
    join public.profiles person on person.id = e.profile_id and person.role = 'employee'
    where e.id = private.my_employee_id() and e.profile_id = auth.uid() and not p.archived and private.is_working(e);
  if not found then
    raise exception 'only an employee can ask for a review' using errcode = '42501';
  end if;
  select p.* into pull from public.pull_requests p
    where p.id = p_pull_request_id and p.state = 'open' and p.author_id = private.github_id_of(me.id);
  select r.full_name into full_repo from public.project_repositories r
    where r.project_id = me.project_id and lower(r.full_name) = pull.repo;
  if full_repo is null then
    raise exception 'this is not your own open pull request' using errcode = '22023';
  end if;
  if people is null or people not between 1 and 3 or people <> (
    select count(*) from public.employees e where e.id = any (p_reviewer_ids) and e.id <> me.id
      and e.project_id = me.project_id and private.is_working(e))
  then
    raise exception 'someone chosen cannot be asked' using errcode = '22023';
  end if;

  -- One lock with every email, so the limits hold when two are sent at once.
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  -- Asked in the last 24 hours, or asked on GitHub and still waiting: asking again would make a second request.
  select jsonb_agg(e.full_name order by lower(e.full_name)) into asked from public.employees e
    where e.id = any (p_reviewer_ids) and exists (
      select 1 from public.review_requests q where q.reviewer_id = e.id and q.pull_request_id = pull.id
        and q.email_status <> 'failed' and q.cancelled_at is null
        and (q.requested_at > now() - interval '24 hours' or (q.source = 'github' and private.still_waiting(q))));
  if asked is not null then
    return jsonb_build_object('problem', 'asked', 'names', asked);
  elsif people > private.review_requests_left(me.id) then
    return jsonb_build_object('problem', 'requests', 'left', private.review_requests_left(me.id));
  end if;

  with added as (
    insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id, email_status, source)
    select me.project_id, pull.id, me.id, e.id, 'skipped', 'app' from public.employees e where e.id = any (p_reviewer_ids)
    returning id)
  select jsonb_agg(id) into saved from added;
  return jsonb_build_object('repo', full_repo, 'ids', saved);
end
$$;

CREATE FUNCTION public.resolve_blocker(p_blocker_id uuid, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  blocker public.blockers := private.lock_blocker(p_blocker_id);
begin
  if auth.uid() is distinct from blocker.raised_by and not private.can_manage_project(blocker.project_id)
    and not (private.is_admin() and private.can_view_project(blocker.project_id)) then
    raise exception 'Only the person who raised it or a manager' using errcode = '42501';
  end if;
  if blocker.resolved_at is not null then
    raise exception 'Already resolved' using errcode = 'PT409';
  end if;
  if nullif(btrim(p_note), '') is null or char_length(p_note) > 2000 then
    raise exception 'Write a note' using errcode = 'PT422';
  end if;
  update public.blockers set resolved_at = now(), resolved_by = auth.uid(), resolution_note = btrim(p_note) where id = blocker.id;
  perform private.blocker_event(blocker.id, 'resolved', p_note, null);
end
$$;

CREATE FUNCTION public.restore_knowledge_version(p_page_id uuid, p_number integer, p_change text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  old public.knowledge_versions;
begin
  select * into old from public.knowledge_versions where page_id = p.id and number = p_number;
  if old.id is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return private.add_knowledge_version(p, old.title, old.body, p_change, format('Restored version %s', p_number), auth.uid(), p_number);
end
$$;

CREATE FUNCTION public.restore_leaver(p_employee_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id for update;
  if not found or not private.is_admin() or not private.can_manage_project(person.project_id) then
    raise exception 'only the owner and managers with Edit can bring someone back' using errcode = '42501';
  end if;
  if person.left_on is null or person.moved_to is not null then
    raise exception 'this person has not left' using errcode = 'PT409';
  end if;
  if person.erased_at is not null then
    raise exception 'their details were removed' using errcode = 'PT409';
  end if;
  if exists (select 1 from public.employees where email = person.email and status = 'active' and id <> person.id) then
    raise exception 'someone active has this email' using errcode = '23505';
  end if;
  update public.employees set left_on = null, status = 'active' where id = person.id;
  delete from public.leaver_notes where employee_id = person.id;
  perform private.write_audit('employee.rejoined', 'employee', person.id, person.project_id, jsonb_build_object('last_day', person.left_on), null);
  if person.profile_id is not null then
    perform private.sync_employee_link(person.profile_id);
  end if;
end
$$;

CREATE FUNCTION public.restore_manager(p_profile_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account public.profiles;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can bring a manager back' using errcode = '42501';
  end if;
  select * into account from public.profiles where id = p_profile_id and role = 'admin' and left_on is not null for update;
  if not found then
    raise exception 'this manager has not left' using errcode = 'PT409';
  end if;
  delete from public.project_access where profile_id = account.id;
  update public.profiles set left_on = null where id = account.id;
  delete from public.leaver_notes where profile_id = account.id;
  perform private.write_audit('manager.rejoined', 'profile', account.id, null, jsonb_build_object('last_day', account.left_on), null);
end
$$;

CREATE FUNCTION public.review_knowledge_draft(p_draft_id uuid, p_decision text, p_note text DEFAULT NULL::text, p_change text DEFAULT 'small_fix'::text, p_anyway boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  d public.knowledge_drafts;
  p public.knowledge_pages;
  page uuid;
begin
  select * into d from public.knowledge_drafts where id = p_draft_id for update;
  if d.id is null or d.status <> 'submitted' or not private.publishes_knowledge(d.project_id) or not private.reads_knowledge(d.project_id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if p_decision in ('changes', 'decline') and btrim(coalesce(p_note, '')) = '' then
    raise exception 'Say why' using errcode = '22023';
  end if;
  if p_decision = 'publish' then
    if d.page_id is null then
      insert into public.knowledge_pages (section_id, project_id, title, body, position, created_by, updated_by)
      values (d.section_id, d.project_id, d.title, d.body,
        coalesce((select max(position) + 1 from public.knowledge_pages where section_id = d.section_id), 0), d.writer_id, d.writer_id)
      returning id into page;
      insert into public.knowledge_versions (page_id, number, title, body, change, suggestion_id, author_id, published_by)
      values (page, 1, d.title, d.body, 'created', d.id, d.writer_id, auth.uid());
    else
      select * into p from public.knowledge_pages where id = d.page_id for update;
      if d.base_version < p.version and not coalesce(p_anyway, false) then
        raise exception 'The page changed since this suggestion was written' using errcode = 'PT409';
      end if;
      perform private.add_knowledge_version(p, d.title, d.body, p_change, d.note, d.writer_id, null, d.id);
      page := p.id;
    end if;
  elsif p_decision not in ('changes', 'decline') then
    raise exception 'Not valid' using errcode = '22023';
  end if;
  update public.knowledge_drafts set
    status = case p_decision when 'publish' then 'published' when 'changes' then 'changes_requested' else 'declined' end,
    review_note = nullif(btrim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now(), published_page_id = page, updated_at = now()
  where id = d.id;
  return page;
end
$$;

CREATE FUNCTION public.revoke_manager_invite(p_invite_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can revoke invites' using errcode = '42501';
  end if;
  update public.manager_invites set revoked_at = now() where id = p_invite_id and used_at is null and revoked_at is null;
  if not found then
    raise exception 'this invite is used or revoked' using errcode = 'PT409';
  end if;
  perform private.write_audit('manager_invite.revoked', 'manager_invite', p_invite_id, null, null, null);
end
$$;

CREATE FUNCTION public.save_attention_settings(p_show_tips boolean, p_morning_email boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.my_attention_settings();
  update public.attention_settings set show_tips = coalesce(p_show_tips, show_tips), morning_email = coalesce(p_morning_email, morning_email)
  where profile_id = auth.uid();
end
$$;

CREATE FUNCTION public.save_event(p_title text, p_all_day boolean, p_start timestamp without time zone, p_end timestamp without time zone, p_id uuid DEFAULT NULL::uuid, p_project_id uuid DEFAULT NULL::uuid, p_location text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_sharing public.sharing_level DEFAULT NULL::public.sharing_level, p_people uuid[] DEFAULT '{}'::uuid[], p_as_busy boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  zone text := private.my_zone();
  saved uuid := coalesce(p_id, gen_random_uuid());
  earlier public.events;
begin
  if not private.is_member() then
    raise exception 'only people with an account have a calendar' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or (case when p_all_day then p_end::date < p_start::date else p_end <= p_start end) then
    raise exception 'an event ends after it starts' using errcode = 'PT422';
  end if;
  if p_id is not null then
    select * into earlier from public.events where id = p_id and profile_id = auth.uid() for update;
    if not found then
      raise exception 'no such event' using errcode = 'PT404';
    end if;
  end if;
  if p_project_id is not null and p_project_id is distinct from earlier.project_id then
    perform private.check_time_target(p_project_id, null);
  end if;
  insert into public.events as e (id, profile_id, title, start_at, end_at, starts_on, ends_on, project_id, location, notes, sharing, shared_with, as_busy)
  values (saved, auth.uid(), p_title,
    case when not p_all_day then p_start at time zone zone end, case when not p_all_day then p_end at time zone zone end,
    case when p_all_day then p_start::date end, case when p_all_day then p_end::date end,
    p_project_id, p_location, p_notes, p_sharing, p_people, p_as_busy and p_sharing is distinct from 'private' and p_sharing is not null)
  on conflict (id) do update set title = excluded.title, start_at = excluded.start_at, end_at = excluded.end_at,
    starts_on = excluded.starts_on, ends_on = excluded.ends_on, project_id = excluded.project_id, location = excluded.location,
    notes = excluded.notes, sharing = excluded.sharing, shared_with = excluded.shared_with, as_busy = excluded.as_busy
  where e.profile_id = auth.uid();
  return saved;
end
$$;

CREATE FUNCTION public.save_knowledge_draft(p_draft_id uuid, p_page_id uuid, p_section_id uuid, p_project_id uuid, p_title text, p_body text, p_note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  d public.knowledge_drafts;
  p public.knowledge_pages;
  id uuid;
begin
  if p_draft_id is not null then
    select * into d from public.knowledge_drafts where knowledge_drafts.id = p_draft_id for update;
    if d.id is null or d.writer_id is distinct from auth.uid() or not private.reads_knowledge(d.project_id) then
      raise exception 'Not found' using errcode = 'P0002';
    end if;
    if d.status not in ('draft', 'changes_requested') then
      raise exception 'Already sent' using errcode = 'PT409';
    end if;
    update public.knowledge_drafts set title = btrim(p_title), body = coalesce(p_body, ''), note = nullif(btrim(p_note), ''),
      section_id = case when d.page_id is null then coalesce(p_section_id, section_id) else section_id end, updated_at = now()
    where knowledge_drafts.id = d.id;
    return d.id;
  end if;
  if p_page_id is not null then
    select * into p from public.knowledge_pages where knowledge_pages.id = p_page_id;
    if p.id is null or not private.sees_knowledge_page(p.id) then
      raise exception 'Not found' using errcode = 'P0002';
    end if;
  elsif not private.reads_knowledge(p_project_id) or not private.is_member()
    or not exists (select 1 from public.knowledge_sections where knowledge_sections.id = p_section_id and not archived) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.knowledge_drafts (page_id, base_version, section_id, project_id, title, body, note, writer_id)
  values (p.id, p.version, coalesce(p.section_id, p_section_id), case when p.id is null then p_project_id else p.project_id end,
    btrim(p_title), coalesce(p_body, ''), nullif(btrim(p_note), ''), auth.uid())
  returning knowledge_drafts.id into id;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.save_knowledge_section(p_section_id uuid, p_title text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  id uuid;
begin
  if not private.publishes_knowledge(null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_section_id is null then
    insert into public.knowledge_sections (title, position, created_by)
    values (btrim(p_title), coalesce((select max(position) + 1 from public.knowledge_sections), 0), auth.uid())
    returning knowledge_sections.id into id;
    return id;
  end if;
  update public.knowledge_sections set title = btrim(p_title), updated_at = now() where knowledge_sections.id = p_section_id
  returning knowledge_sections.id into id;
  if id is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.save_meeting_notes(p_meeting_id uuid, p_notes text, p_version integer) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  saved integer;
begin
  if not private.can_manage_project((select project_id from public.meetings where id = p_meeting_id)) then
    raise exception 'you cannot edit notes in this project' using errcode = '42501';
  end if;
  update public.meetings set notes = nullif(p_notes, '')
  where id = p_meeting_id and notes_version = p_version
  returning notes_version into saved;
  if saved is null then
    raise exception 'the notes were changed by someone else' using errcode = 'PT409';
  end if;
  return saved;
end
$$;

CREATE FUNCTION public.save_my_report(p_week_start date, p_done text, p_next_steps text, p_blockers text, p_submit boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me public.employees;
  due date;
  today date;
  saved public.weekly_reports;
begin
  -- Locked first, so that a move waits for this or this for the move.
  perform 1 from public.employees where id = private.my_employee_id() for update;
  if not found then
    raise exception 'only an employee can write a report' using errcode = '42501';
  end if;
  select w.due_on into due from private.my_weeks() as w where w.week_start = p_week_start;
  if due is null then
    raise exception 'there is no report for this week' using errcode = '22023';
  end if;
  select e.* into me from private.my_weeks() as w join public.employees e on e.id = w.employee_id where w.week_start = p_week_start;
  today := private.project_today(me.project_id);

  insert into public.weekly_reports as r (employee_id, week_start, done, next_steps, blockers)
  values (me.id, p_week_start, coalesce(p_done, ''), coalesce(p_next_steps, ''), coalesce(p_blockers, ''))
  on conflict (employee_id, week_start) do update
    set done = excluded.done, next_steps = excluded.next_steps, blockers = excluded.blockers, updated_at = now()
    where r.status <> 'submitted'
  returning * into saved;
  if saved.id is null then
    raise exception 'this report was already submitted' using errcode = 'PT409';
  end if;

  if p_submit then
    update public.weekly_reports
    set status = 'submitted', submitted_at = now(), due_on = due, late = coalesce(late, today > due)
    where id = saved.id returning * into saved;
    -- The text stays out of the log, as with meeting notes.
    perform private.write_audit('report.submitted', 'report', me.id, me.project_id, null,
      jsonb_build_object('week_start', saved.week_start, 'late', saved.late));
  end if;
  return saved.id;
end
$$;

CREATE FUNCTION public.save_project(p_name text, p_timezone text, p_threshold integer, p_weekdays smallint[], p_start_time time without time zone DEFAULT NULL::time without time zone, p_description text DEFAULT NULL::text, p_start_date date DEFAULT NULL::date, p_id uuid DEFAULT NULL::uuid, p_weekly_reports boolean DEFAULT true, p_report_due_weekday smallint DEFAULT 1, p_share_reports boolean DEFAULT false, p_remind_day_before boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  saved uuid;
begin
  if not (case when p_id is null then private.is_super_admin() else private.can_manage_project(p_id) end) then
    raise exception 'you cannot save this project' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.projects (name, description, timezone, start_date, low_attendance_threshold,
      weekly_reports, report_due_weekday, share_reports, remind_day_before)
    values (p_name, p_description, p_timezone, p_start_date, p_threshold, p_weekly_reports, p_report_due_weekday,
      p_share_reports, p_remind_day_before)
    returning id into saved;
  else
    update public.projects set name = p_name, description = p_description, timezone = p_timezone,
      start_date = p_start_date, low_attendance_threshold = p_threshold,
      weekly_reports = p_weekly_reports, report_due_weekday = p_report_due_weekday,
      share_reports = p_share_reports, remind_day_before = p_remind_day_before
    where id = p_id returning id into saved;
  end if;
  if saved is not null then
    perform private.set_schedule(saved, p_weekdays, p_start_time);
  end if;
  return saved;
end
$$;

CREATE FUNCTION public.save_pull_requests(p_run uuid, p_pulls jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  sync public.repository_syncs;
begin
  select * into sync from public.repository_syncs where run = p_run for update;
  if not found then return; end if;

  insert into public.pull_requests as old (repo, number, title, url, author_id, author_login, state, draft, created_at,
    merged_at, merged_by_id, merged_by_login, closed_at, files_changed, additions, deletions, updated_at)
  -- A pull request that changes while the pages are read can be on two of them.
  select distinct on (new.number) sync.repo, new.number, new.title, new.url, new.author_id, new.author_login, new.state, new.draft,
    new.created_at, new.merged_at, new.merged_by_id, new.merged_by_login, new.closed_at, new.files_changed, new.additions,
    new.deletions, new.updated_at
  from jsonb_to_recordset(p_pulls) as new (number integer, title text, url text, author_id bigint, author_login text,
    state text, draft boolean, created_at timestamptz, merged_at timestamptz, merged_by_id bigint, merged_by_login text,
    closed_at timestamptz, files_changed integer, additions integer, deletions integer, updated_at timestamptz)
  order by new.number, new.updated_at desc
  on conflict (repo, number) do update set title = excluded.title, url = excluded.url, author_id = excluded.author_id,
    author_login = excluded.author_login, state = excluded.state, draft = excluded.draft, merged_at = excluded.merged_at,
    merged_by_id = excluded.merged_by_id, merged_by_login = excluded.merged_by_login, closed_at = excluded.closed_at,
    files_changed = excluded.files_changed, additions = excluded.additions, deletions = excluded.deletions,
    updated_at = excluded.updated_at
    where excluded.updated_at >= old.updated_at;

  insert into public.pr_reviews as old (pull_request_id, github_review_id, reviewer_id, reviewer_login, state, submitted_at)
  select distinct on (new.id) p.id, new.id, new.reviewer_id, new.reviewer_login, new.state, new.submitted_at
  from jsonb_array_elements(p_pulls) as pull
  join public.pull_requests p on p.repo = sync.repo and p.number = (pull ->> 'number')::integer
  cross join lateral jsonb_to_recordset(pull -> 'reviews')
    as new (id bigint, reviewer_id bigint, reviewer_login text, state text, submitted_at timestamptz)
  on conflict (github_review_id) do update set state = excluded.state, reviewer_login = excluded.reviewer_login;

  -- Taken back on GitHub, or closed or merged. A review since the request ends it by itself, as before.
  update public.review_requests q set cancelled_at = now()
  from jsonb_array_elements(p_pulls) as pull
  join public.pull_requests p on p.repo = sync.repo and p.number = (pull ->> 'number')::integer
    and p.updated_at = (pull ->> 'updated_at')::timestamptz
  where jsonb_typeof(pull -> 'requested_reviewers') = 'array' and q.pull_request_id = p.id
    and q.source = 'github' and q.cancelled_at is null
    and (p.state <> 'open' or (private.still_waiting(q) and not exists (
      select 1 from jsonb_array_elements(pull -> 'requested_reviewers') as asked
      where (asked ->> 'id')::bigint = private.github_id_of(q.reviewer_id))));

  insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id, email_status, source)
  select distinct on (r.project_id, p.id, reviewer.id) r.project_id, p.id, author.id, reviewer.id, 'skipped', 'github'
  from jsonb_array_elements(p_pulls) as pull
  join public.pull_requests p on p.repo = sync.repo and p.number = (pull ->> 'number')::integer
    and p.updated_at = (pull ->> 'updated_at')::timestamptz and p.state = 'open'
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(pull -> 'requested_reviewers') = 'array' then pull -> 'requested_reviewers' else '[]' end) as asked
  join public.project_repositories r on lower(r.full_name) = sync.repo
  join public.projects project on project.id = r.project_id and not project.archived
  -- A GitHub account belongs to a person, whichever of their records it was connected on.
  join public.github_accounts reviewer_account on reviewer_account.github_user_id = (asked ->> 'id')::bigint
  join public.employees reviewer_record on reviewer_record.id = reviewer_account.employee_id
  join public.employees reviewer on reviewer.person_id = reviewer_record.person_id and reviewer.project_id = r.project_id
  join public.github_accounts author_account on author_account.github_user_id = p.author_id
  join public.employees author_record on author_record.id = author_account.employee_id
  -- The author asks. One who isn't an employee on the project can't, so then no request is made.
  join public.employees author on author.person_id = author_record.person_id and author.project_id = r.project_id
  where private.is_working(reviewer) and private.is_working(author) and author.id <> reviewer.id
    and not exists (
      select 1 from public.review_requests q
      where q.pull_request_id = p.id and q.reviewer_id = reviewer.id and private.still_waiting(q))
  order by r.project_id, p.id, reviewer.id;

  update public.repository_syncs set status = 'synced', synced_at = started_at where run = p_run;
end
$$;

CREATE FUNCTION public.save_scheduled_meeting(p_project_id uuid, p_date date, p_cancel_reason text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  scheduled_time time;
  saved uuid;
begin
  if not private.can_manage_project(p_project_id) then
    raise exception 'you cannot start a meeting in this project' using errcode = '42501';
  end if;
  select id into saved from public.meetings where project_id = p_project_id and scheduled_for = p_date;
  if saved is not null then return saved; end if;

  select s.start_time into scheduled_time from private.scheduled_dates(p_project_id, p_date, p_date) as s;
  if scheduled_time is null or p_date > private.project_today(p_project_id) then
    raise exception 'no meeting is due on this date' using errcode = '22023';
  end if;
  insert into public.meetings (project_id, meeting_date, start_time, name, status, cancel_reason)
  values (p_project_id, p_date, scheduled_time, private.meeting_name(p_date, scheduled_time),
    case when p_cancel_reason is null then 'held' else 'cancelled' end::public.meeting_status, p_cancel_reason)
  on conflict do nothing returning id into saved;
  if saved is null then
    -- Someone else started it at the same moment, or moved another meeting here.
    select id into saved from public.meetings
    where project_id = p_project_id
      and (scheduled_for = p_date or (meeting_date = p_date and start_time = scheduled_time))
    order by scheduled_for = p_date desc nulls last limit 1;
  end if;
  return saved;
end
$$;

CREATE FUNCTION public.save_time(p_entries jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  zone text := private.my_zone();
  item record;
  old public.time_entries;
  new public.time_entries;
  blank public.time_entries;
  sources jsonb := '{}';
begin
  perform private.lock_my_time();
  if jsonb_array_length(p_entries) not between 1 and 100 then
    raise exception 'too many entries at once' using errcode = '22023';
  end if;
  set constraints public.time_entries_no_overlap deferred;

  for item in
    select * from jsonb_to_recordset(p_entries) as i (id uuid, source uuid, kind text, project_id uuid, label_id uuid, note text,
      start timestamp, "end" timestamp)
    -- What was split off is checked against the entry as it was.
    order by i.id is null
  loop
    old := blank;
    if coalesce(item.id, item.source) is not null then
      select * into old from public.time_entries where id = coalesce(item.id, item.source) and profile_id = auth.uid() for update;
      if not found then
        raise exception 'this is not your entry' using errcode = '42501';
      end if;
      if item.source is not null and sources ? item.source::text then
        old := jsonb_populate_record(old, sources -> item.source::text);
      end if;
      if old.ended_at is null then
        raise exception 'this entry is still running' using errcode = 'PT409';
      elsif private.is_time_locked(old.ended_at, old.unlocked_until) then
        raise exception 'this entry is locked' using errcode = 'PT423';
      end if;
    end if;

    new := old;
    new.kind := item.kind;
    new.project_id := item.project_id;
    new.label_id := item.label_id;
    new.note := nullif(btrim(item.note), '');
    -- An hour that the clocks repeat reads the same twice, so a time that was not changed stays exact.
    if old.id is null or private.local_text(old.started_at, zone) <> to_char(item.start, 'YYYY-MM-DD"T"HH24:MI') then
      new.started_at := date_trunc('minute', item.start) at time zone zone;
    end if;
    if old.id is null or private.local_text(old.ended_at, zone) <> to_char(item."end", 'YYYY-MM-DD"T"HH24:MI') then
      new.ended_at := date_trunc('minute', item."end") at time zone zone;
    end if;
    if new.kind is null or new.kind not in ('work', 'break') then
      raise exception 'choose a project, a label or a break' using errcode = '22023';
    end if;
    if new.kind = 'break' then
      new.project_id := null; new.label_id := null; new.sharing := null; new.shared_with := '{}';
    elsif old.id is null or new.project_id is distinct from old.project_id or new.label_id is distinct from old.label_id then
      perform private.check_time_target(new.project_id, new.label_id);
    end if;
    if new.started_at is null or new.ended_at is null or new.ended_at <= new.started_at
      or new.ended_at > private.this_minute() or new.ended_at - new.started_at > interval '24 hours' then
      raise exception 'the times are not possible' using errcode = 'PT422';
    end if;
    if private.is_time_locked(new.ended_at, new.unlocked_until) then
      raise exception 'this is more than seven days ago' using errcode = 'PT423';
    end if;

    if item.id is null then
      if item.source is not null and (new.started_at < old.started_at or new.ended_at > old.ended_at) then
        raise exception 'a part cannot be outside the whole' using errcode = 'PT422';
      end if;
      new.id := gen_random_uuid();
      insert into public.time_entries (id, profile_id, shift_id, kind, project_id, label_id, started_at, ended_at, note,
        manual, edited_at, unlocked_until, sharing, shared_with)
      values (new.id, auth.uid(), coalesce(old.shift_id, gen_random_uuid()), new.kind, new.project_id, new.label_id, new.started_at,
        new.ended_at, new.note, coalesce(old.manual, true), case when old.id is not null then now() end, old.unlocked_until,
        new.sharing, coalesce(new.shared_with, '{}'))
      returning * into new;
      perform private.audit_time('time.added', null, new);
    else
      sources := sources || jsonb_build_object(old.id::text, to_jsonb(old));
      if (new.kind, new.project_id, new.label_id, new.started_at, new.ended_at)
        is distinct from (old.kind, old.project_id, old.label_id, old.started_at, old.ended_at) then
        new.edited_at := now();
        perform private.audit_time('time.edited', old, new);
      end if;
      update public.time_entries set kind = new.kind, project_id = new.project_id, label_id = new.label_id, note = new.note,
        started_at = new.started_at, ended_at = new.ended_at, edited_at = new.edited_at, sharing = new.sharing,
        shared_with = new.shared_with
      where id = old.id;
    end if;
  end loop;
  -- Reports an overlap here, and not when the request ends.
  set constraints public.time_entries_no_overlap immediate;
end
$$;

CREATE FUNCTION public.send_feedback(p_kind text, p_title text, p_details text, p_impact text, p_page text, p_app_version text, p_time_zone text, p_browser text, p_screenshot text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := auth.uid();
  shot storage.objects;
  id uuid;
begin
  -- People who have left can no longer send anything.
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_screenshot is not null then
    select * into shot from storage.objects o where o.bucket_id = 'feedback' and o.name = p_screenshot;
    if shot.id is null or (storage.foldername(shot.name))[1] <> me::text or shot.owner_id is distinct from me::text
      or (shot.metadata->>'size')::bigint > 5242880 or shot.metadata->>'mimetype' not in ('image/png', 'image/jpeg')
      or exists (select 1 from public.feedback f where f.screenshot = p_screenshot) then
      raise exception 'Screenshot not usable' using errcode = '22023';
    end if;
  end if;
  insert into public.feedback (sender_id, sender_role, kind, title, details, impact, page, app_version, time_zone, browser, screenshot)
  values (me, case when private.is_admin() then 'manager' else 'employee' end, p_kind, btrim(p_title), nullif(btrim(p_details), ''),
    p_impact, p_page, p_app_version, p_time_zone, left(p_browser, 120), p_screenshot)
  returning feedback.id into id;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.set_attended(p_meeting_id uuid, p_employee_id uuid, p_attended boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if not private.can_manage_project((select project_id from public.meetings where id = p_meeting_id)) then
    raise exception 'you cannot take attendance in this project' using errcode = '42501';
  end if;
  if private.is_own_record(p_employee_id) then
    raise exception 'you cannot take your own attendance' using errcode = '42501';
  end if;
  if not p_attended then
    delete from public.attendance where meeting_id = p_meeting_id and employee_id = p_employee_id;
    return;
  end if;
  if not exists (
    select 1 from public.meetings m
    join public.projects p on p.id = m.project_id
    join public.employees e on e.project_id = p.id
    where m.id = p_meeting_id and e.id = p_employee_id
      and private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone)
  ) then
    raise exception 'this employee was not expected at this meeting' using errcode = '22023';
  end if;
  -- Ticking someone twice keeps the first admin as the one who marked them.
  insert into public.attendance (meeting_id, employee_id) values (p_meeting_id, p_employee_id)
  on conflict (meeting_id, employee_id) do nothing;
end
$$;

CREATE FUNCTION public.set_clock_note(p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  running public.time_entries := private.my_running_entry();
begin
  update public.time_entries set note = nullif(btrim(p_note), '') where id = running.id;
end
$$;

CREATE FUNCTION public.set_feedback_status(p_feedback_id uuid, p_status text, p_reason text DEFAULT NULL::text, p_fixed_in text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  f public.feedback := private.lock_feedback(p_feedback_id);
begin
  if not private.is_super_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_status = 'wont_do' and btrim(coalesce(p_reason, '')) = '' then
    raise exception 'Say why not' using errcode = '22023';
  end if;
  if p_fixed_in is not null and p_status <> 'done' then
    raise exception 'Only a done request is fixed' using errcode = '22023';
  end if;
  update public.feedback set status = p_status, status_reason = nullif(btrim(p_reason), ''),
    fixed_in = case when p_status = 'done' then nullif(btrim(p_fixed_in), '') end,
    fixed_on = case when p_status = 'done' and nullif(btrim(p_fixed_in), '') is not null then private.org_today() end,
    updated_at = now()
  where id = f.id;
  insert into public.feedback_events (feedback_id, actor_id, kind, status, note, fixed_in)
  values (f.id, auth.uid(), 'status', p_status, nullif(btrim(p_reason), ''), nullif(btrim(p_fixed_in), ''));
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.set_knowledge_page_archived(p_page_id uuid, p_archived boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
begin
  update public.knowledge_pages set archived = p_archived, updated_by = auth.uid(), updated_at = now() where id = p.id;
end
$$;

CREATE FUNCTION public.set_knowledge_required(p_page_id uuid, p_required text, p_project_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  project uuid := case when p_required = 'project' then coalesce(p.project_id, p_project_id) end;
begin
  if p_required = 'project' and (project is null or not private.publishes_knowledge(project)) then
    raise exception 'Choose a project you publish for' using errcode = '22023';
  end if;
  update public.knowledge_pages set required = p_required, required_project_id = project,
    rules_version = case when p_required is not null and (p.required is distinct from p_required or p.required_project_id is distinct from project)
      then p.version else rules_version end,
    updated_at = now()
  where id = p.id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

CREATE FUNCTION public.set_knowledge_section_archived(p_section_id uuid, p_archived boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.publishes_knowledge(null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.knowledge_sections set archived = p_archived, updated_at = now() where id = p_section_id;
  if not found then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
end
$$;

CREATE FUNCTION public.set_my_name(p_full_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.employees set full_name = btrim(p_full_name) where id = private.my_employee_id();
  if not found then
    raise exception 'only an employee can change their own name' using errcode = '42501';
  end if;
end
$$;

CREATE FUNCTION public.set_project_access(p_profile_id uuid, p_project_id uuid, p_level public.access_level DEFAULT NULL::public.access_level) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account_role public.user_role;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can give access' using errcode = '42501';
  end if;
  -- Locked, so that access cannot be given to someone being revoked or archived right now.
  select role into account_role from public.profiles where id = p_profile_id for update;
  if account_role is null or account_role not in ('admin', 'employee') then
    raise exception 'this person is not an admin or an employee' using errcode = '22023';
  end if;
  if account_role = 'employee' and not exists (
    select 1 from public.employees where profile_id = p_profile_id and project_id = p_project_id and status = 'active')
  then
    if p_level is not null and p_level <> 'view' then
      raise exception 'a tech lead can only view other projects' using errcode = '22023';
    end if;
    if p_level is not null and not private.leads_now(p_profile_id) then
      raise exception 'only a tech lead can view other projects' using errcode = '22023';
    end if;
  end if;
  if p_level is null then
    delete from public.project_access where profile_id = p_profile_id and project_id = p_project_id;
  else
    insert into public.project_access as a (profile_id, project_id, level, granted_by)
    values (p_profile_id, p_project_id, p_level, auth.uid())
    on conflict (profile_id, project_id) do update
      set level = excluded.level, granted_by = excluded.granted_by, granted_at = now()
      where a.level <> excluded.level;
  end if;
end
$$;

CREATE FUNCTION public.set_retention(p_years integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  earlier integer;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner sets how long records are kept' using errcode = '42501';
  end if;
  if p_years is not null and p_years not between 1 and 50 then
    raise exception 'between 1 and 50 years' using errcode = 'PT422';
  end if;
  select years into earlier from public.retention_settings for update;
  update public.retention_settings set years = p_years, updated_by = auth.uid(), updated_at = now() where id;
  perform private.write_audit('retention.changed', 'settings', auth.uid(), null, jsonb_build_object('years', earlier), jsonb_build_object('years', p_years));
end
$$;

CREATE FUNCTION public.set_work_due_days(p_project_id uuid, p_days integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.can_manage_project(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'Days out of range' using errcode = 'PT422';
  end if;
  update public.projects set work_due_days = p_days where id = p_project_id;
end
$$;

CREATE FUNCTION public.set_work_state(p_item_id uuid, p_state text, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() is distinct from item.assignee_id then
    raise exception 'Only the assignee changes the state' using errcode = '42501';
  end if;
  if item.state = 'cancelled' then
    raise exception 'Cancelled' using errcode = 'PT409';
  end if;
  if p_state not in ('open', 'in_progress', 'done', 'declined') then
    raise exception 'Unknown state' using errcode = 'PT422';
  end if;
  if p_state = 'declined' and (nullif(btrim(p_note), '') is null or char_length(p_note) > 2000) then
    raise exception 'Give a reason' using errcode = 'PT422';
  end if;
  if p_state = item.state then
    return;
  end if;
  update public.work_items set
    state = p_state,
    decline_reason = case when p_state = 'declined' then btrim(p_note) end,
    closed_at = case when p_state in ('done', 'declined') then now() end,
    updated_at = now()
  where id = item.id;
  perform private.work_event(item.id, 'state', p_state, null, p_note);
  perform private.after_work_state(item, p_state);
end
$$;

CREATE FUNCTION public.share_time(p_entry_id uuid, p_sharing public.sharing_level DEFAULT NULL::public.sharing_level, p_people uuid[] DEFAULT '{}'::uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.lock_my_time();
  update public.time_entries set sharing = p_sharing, shared_with = case when p_sharing = 'people' then p_people else '{}' end
  where id = p_entry_id and profile_id = auth.uid() and kind = 'work';
  if not found then
    raise exception 'this is not your entry' using errcode = '42501';
  end if;
end
$$;

CREATE FUNCTION public.shared_time(p_from date, p_to date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'person', private.person_name(e.profile_id), 'project', p.name, 'start', private.local_text(e.started_at, zone),
      'end', private.local_text(e.ended_at, zone), 'minutes', (extract(epoch from e.ended_at - e.started_at) / 60)::integer, 'note', e.note)
    order by e.started_at desc), '[]')
  from (select private.my_zone() as zone where private.is_member() and private.check_time_range(p_from, p_to)) as me
  join public.time_entries e on e.profile_id <> auth.uid() and e.kind = 'work' and e.ended_at is not null
    and e.started_at < (p_to + 1)::timestamp at time zone zone and e.ended_at > p_from::timestamp at time zone zone
  left join public.projects p on p.id = e.project_id
  where private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with)
$$;

CREATE FUNCTION public.shared_to_dos() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'person', private.person_name(t.profile_id), 'title', t.title,
      'notes', t.notes, 'due_on', t.due_on, 'project', p.name, 'done', t.done)
    order by t.done, t.due_on nulls last, t.created_at), '[]')
  from public.to_dos t
  left join public.projects p on p.id = t.project_id
  where t.profile_id <> auth.uid() and (not t.done or t.done_at > now() - interval '30 days')
    and private.is_shared(t.profile_id, 'to_do', t.sharing, t.shared_with)
$$;

CREATE FUNCTION public.signed_in(p public.employees) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select p.profile_id is not null or exists (select 1 from public.employees e where e.person_id = p.person_id and e.profile_id is not null) $$;

CREATE FUNCTION public.start_break() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (private.my_running_entry()).kind <> 'work' then
    raise exception 'you are already on a break' using errcode = 'PT409';
  end if;
  perform private.continue_with('break', null, null);
end
$$;

CREATE FUNCTION public.stop_calendar_link() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.is_member() then
    raise exception 'only people with an account have a calendar' using errcode = '42501';
  end if;
  delete from public.calendar_links where profile_id = auth.uid();
end
$$;

CREATE FUNCTION public.stop_pull_sync(p_run uuid, p_status text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$ update public.repository_syncs set status = p_status where run = p_run $$;

CREATE FUNCTION public.submit_access_request(p_full_name text, p_organisation text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  caller constant uuid := auth.uid();
begin
  -- The row lock makes simultaneous requests count one after another.
  perform 1 from public.profiles where id = caller and role = 'pending' for update;
  if not found then
    raise exception 'only a pending user can send an access request' using errcode = '42501';
  end if;

  delete from private.access_request_attempts
    where user_id = caller and attempted_at < now() - interval '1 hour';
  if (select count(*) from private.access_request_attempts where user_id = caller) >= 5 then
    raise exception 'too many requests, try again in an hour' using errcode = 'PT429';
  end if;
  insert into private.access_request_attempts (user_id) values (caller);

  update public.profiles
  set full_name = nullif(btrim(p_full_name), ''),
      organisation = nullif(btrim(p_organisation), ''),
      request_reason = nullif(btrim(p_reason), '')
  where id = caller;
end
$$;

CREATE FUNCTION public.submit_employee_request(p_full_name text, p_project_id uuid, p_employee_id text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  account public.profiles;
begin
  select * into account from public.profiles where id = auth.uid() and role = 'pending' for update;
  if not found then
    raise exception 'only a pending user can ask to be added' using errcode = '42501';
  end if;
  if exists (select 1 from public.employee_requests where profile_id = account.id and status = 'open') then
    raise exception 'a request is already open' using errcode = 'PT409';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such active project' using errcode = '22023';
  end if;

  -- Counted together with admin access requests.
  delete from private.access_request_attempts
    where user_id = account.id and attempted_at < now() - interval '1 hour';
  if (select count(*) from private.access_request_attempts where user_id = account.id) >= 5 then
    raise exception 'too many requests, try again in an hour' using errcode = 'PT429';
  end if;
  insert into private.access_request_attempts (user_id) values (account.id);

  delete from public.employee_requests where profile_id = account.id;
  insert into public.employee_requests (profile_id, email, full_name, employee_id, project_id)
  values (account.id, account.email, btrim(p_full_name), nullif(btrim(p_employee_id), ''), p_project_id);
end
$$;

CREATE FUNCTION public.submit_knowledge_draft(p_draft_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.knowledge_drafts set status = 'submitted', updated_at = now()
  where id = p_draft_id and writer_id = auth.uid() and status in ('draft', 'changes_requested') and private.reads_knowledge(project_id);
  if not found then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
end
$$;

CREATE FUNCTION public.switch_work(p_project_id uuid DEFAULT NULL::uuid, p_label_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  running public.time_entries := private.my_running_entry();
begin
  perform private.check_time_target(p_project_id, p_label_id);
  if running.kind <> 'work' then
    raise exception 'you are on a break' using errcode = 'PT409';
  end if;
  if running.project_id is distinct from p_project_id or running.label_id is distinct from p_label_id then
    perform private.continue_with('work', p_project_id, p_label_id);
  end if;
end
$$;

CREATE FUNCTION public.take_blocker(p_blocker_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  blocker public.blockers := private.lock_blocker(p_blocker_id);
  item_id uuid;
begin
  if blocker.resolved_at is not null or blocker.taken_by is not null then
    raise exception 'Already taken or resolved' using errcode = 'PT409';
  end if;
  if not private.is_assignable(auth.uid(), blocker.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  item_id := private.new_work_item(blocker.project_id, left('Unblock: ' || blocker.what, 200), blocker.why, auth.uid(), null, blocker.id);
  update public.blockers set taken_by = auth.uid(), taken_at = now() where id = blocker.id;
  perform private.blocker_event(blocker.id, 'taken', null, item_id);
  return item_id;
end
$$;

CREATE FUNCTION public.team_report_author(p_report_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.full_name from public.weekly_reports r join public.employees e on e.id = r.employee_id
  where r.id = p_report_id and r.status = 'submitted' and private.is_shared_with_me(e.id)
$$;

CREATE FUNCTION public.team_reports() RETURNS TABLE(report_id uuid, full_name text, week_start date, late boolean, submitted_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.id, e.full_name, r.week_start, r.late, r.submitted_at
  from public.weekly_reports r join public.employees e on e.id = r.employee_id
  where r.status = 'submitted' and e.id <> private.my_employee_id() and private.is_shared_with_me(e.id)
  order by r.week_start desc, lower(e.full_name), r.id limit 500
$$;

CREATE FUNCTION public.timeline(p_from date, p_to date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('timezone', me.zone, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('kind', i.kind, 'id', i.id || case when i.last_day > i.day then ' ' || d.day else '' end,
        'own', i.profile_id is not distinct from me.id,
        'person_id', nullif(i.profile_id, me.id), 'person', case when i.profile_id <> me.id then private.person_name(i.profile_id) end,
        'project_id', i.project_id, 'project', i.project, 'title', i.title, 'start', private.local_text(i.start_at, me.zone),
        'end', private.local_text(i.end_at, me.zone), 'day', d.day, 'note', i.note, 'status', i.status, 'link', i.link, 'location', i.location,
        -- What only its owner may know, for the form that changes it.
        'event', case when e.id is not null then jsonb_build_object('id', e.id, 'starts_on', e.starts_on, 'ends_on', e.ends_on,
          'sharing', e.sharing, 'shared_with', e.shared_with, 'as_busy', e.as_busy) end)
      order by i.start_at nulls first, d.day, i.kind, i.id)
    from private.timeline_items(p_from, p_to) i
    -- Only whole days are spread out. (greatest and least skip a null, so a timed item would otherwise be on every day.)
    left join lateral (select g::date as day from generate_series(greatest(i.day, p_from)::timestamp, least(i.last_day, p_to)::timestamp, interval '1 day') g
      where i.day is not null) d on true
    left join public.events e on i.kind = 'event' and i.profile_id = me.id and e.id::text = i.id), '[]'))
  from (select auth.uid() as id, private.my_zone() as zone
    where private.is_member() and private.check_time_range(p_from, p_to) and p_to - p_from <= 45) as me
$$;

CREATE FUNCTION public.today_meetings() RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'project_id', p.id,
    'project_name', p.name,
    'timezone', p.timezone,
    'day', d.day,
    'start_time', to_char(d.start_time, 'HH24:MI'),
    'meeting_id', d.meeting_id,
    'status', case when d.status = 'held' and m.finished_at is not null then 'done'
      when d.status = 'held' then 'in_progress' else d.status end,
    'cancel_reason', m.cancel_reason,
    'attended', (select count(*) from public.attendance a where a.meeting_id = m.id)
  ) order by d.start_time, p.name, p.id), '[]'::jsonb)
  from public.projects p
  cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
  cross join lateral private.schedule_days(p.id, today, today, today) as d
  left join public.meetings m on m.id = d.meeting_id
  where not p.archived
$$;

CREATE FUNCTION public.unclaim_review_emails(p_request_ids uuid[]) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$ update public.review_requests set email_status = 'skipped' where id = any (p_request_ids) and email_status = 'sending' $$;

CREATE FUNCTION public.unread_items(p_kind text, p_ids uuid[]) RETURNS uuid[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  since timestamptz;
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select s.unread_since into since from public.attention_settings s where s.profile_id = auth.uid();
  if since is null then
    return '{}';
  end if;
  return coalesce((
    select array_agg(id) from unnest(p_ids[1:500]) id
    where private.can_see_item(p_kind, id) and private.is_unread(p_kind, id, since)), '{}');
end
$$;

CREATE FUNCTION public.weekly_report_grid(p_project_id uuid DEFAULT NULL::uuid, p_period text DEFAULT 'all'::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with scope as (
    select p.id, p.name, p.archived, p.weekly_reports, period.*
    from public.projects p
    cross join lateral private.report_period(
      p_period, p_from, p_to, (now() at time zone p.timezone)::date, p.start_date) as period
    where (p_project_id is null or p.id = p_project_id) and private.can_view_project(p.id)
  ),
  -- A week belongs to a period when any of its days do.
  cells as (
    select s.id as project_id, w.* from scope s
    cross join lateral private.report_weeks(s.id) as w
    where (s.from_date is null or w.week_start + 6 >= s.from_date) and (s.to_date is null or w.week_start <= s.to_date)
  ),
  people as (
    select c.project_id, e.id, e.full_name, e.employee_id, e.status, e.moved_to,
      jsonb_object_agg(c.week_start, jsonb_build_object('status', c.status,
        'report_id', case when c.status <> 'draft' then c.report_id end)) as weeks
    from cells c join public.employees e on e.id = c.employee_id
    group by c.project_id, e.id
    -- Someone who left is listed only where there is something to show.
    having e.status = 'active' or bool_or(c.status <> 'optional')
  )
  select jsonb_build_object(
    'from', (select min(from_date) from scope where p_project_id is not null or p_period <> 'project-start'),
    'to', (select max(to_date) from scope),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'weekly_reports', s.weekly_reports and not s.archived,
        'weeks', (select jsonb_agg(distinct c.week_start order by c.week_start) from cells c where c.project_id = s.id),
        'employees', (select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name,
          'employee_id', case when private.is_guest_project(s.id) then null else e.employee_id end, 'archived', e.status = 'archived', 'moved', e.moved_to is not null, 'weeks', e.weeks))
          from people e where e.project_id = s.id)
      ) order by s.name, s.id)
      from scope s where exists (select 1 from people e where e.project_id = s.id)), '[]'::jsonb))
  where private.sees_projects()
$$;

CREATE FUNCTION public.work_history(p_project_id uuid, p_person uuid DEFAULT NULL::uuid, p_state text DEFAULT NULL::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  zone text := (select timezone from public.projects where id = p_project_id);
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(private.work_item_json(i) || jsonb_build_object('events', (select count(*) from public.work_item_events e where e.item_id = i.id))
      order by i.updated_at desc, i.id)
    from public.work_items i
    where i.project_id = p_project_id and private.can_see_work_item(i)
      and (p_person is null or p_person in (i.created_by, i.assignee_id))
      and (p_state is null or p_state = i.state or p_state = 'overdue' and i.state in ('open', 'in_progress') and i.due_on < private.project_today(i.project_id))
      and (p_from is null and p_to is null or exists (
        select 1 from public.work_item_events e where e.item_id = i.id
          and (p_from is null or (e.created_at at time zone zone)::date >= p_from)
          and (p_to is null or (e.created_at at time zone zone)::date <= p_to)))
  ), '[]'::jsonb);
end
$$;

CREATE FUNCTION public.work_item(p_item_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  item public.work_items;
begin
  select * into item from public.work_items where id = p_item_id;
  if item.id is null or not private.can_see_work_item(item) then
    return null;
  end if;
  return private.work_item_json(item) || jsonb_build_object(
    'can_update', auth.uid() in (item.created_by, item.assignee_id),
    'can_change_state', auth.uid() = item.assignee_id and item.state <> 'cancelled',
    'can_reassign', item.state in ('open', 'in_progress') and (auth.uid() = item.created_by or private.can_manage_project(item.project_id)),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'at', e.created_at, 'kind', e.kind, 'state', e.state, 'note', e.note,
        'actor', coalesce(private.person_name(e.actor_id), 'The daily check'),
        'assignee', private.person_name(e.assignee_id)) order by e.created_at, e.id)
      from public.work_item_events e where e.item_id = item.id), '[]'::jsonb));
end
$$;

CREATE FUNCTION public.work_people(p_project_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', who, 'name', private.person_name(who)) order by lower(private.person_name(who)))
    from (select distinct unnest(array[i.created_by, i.assignee_id]) as who
      from public.work_items i where i.project_id = p_project_id and private.can_see_work_item(i)) people
  ), '[]'::jsonb);
end
$$;

CREATE TABLE private.access_request_attempts (
    user_id uuid NOT NULL,
    attempted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE private.former_employee_number
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

CREATE TABLE public.attendance (
    meeting_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    project_id uuid NOT NULL,
    marked_by uuid,
    marked_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor_id uuid,
    action text NOT NULL,
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    related_id uuid,
    before jsonb,
    after jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.blocker_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    blocker_id uuid NOT NULL,
    actor_id uuid,
    kind text NOT NULL,
    note text,
    item_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT blocker_events_kind_check CHECK ((kind = ANY (ARRAY['raised'::text, 'taken'::text, 'released'::text, 'resolved'::text, 'reopened'::text]))),
    CONSTRAINT blocker_events_note_check CHECK (((char_length(note) >= 1) AND (char_length(note) <= 2000)))
);

CREATE TABLE public.calendar_links (
    profile_id uuid NOT NULL,
    token_hash bytea NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.catch_up_marks (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    caught_up_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.dismissed_tips (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    tip text NOT NULL,
    dismissed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dismissed_tips_tip_check CHECK ((tip ~ '^[a-z][a-z0-9-]{0,39}$'::text))
);

CREATE TABLE public.email_conversations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    started_by uuid,
    subject text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_activity_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_conversations_subject_check CHECK ((char_length(subject) <= 998))
);

CREATE TABLE public.email_recipients (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email_id uuid NOT NULL,
    address text NOT NULL,
    employee_id uuid,
    token text,
    resend_id text,
    status text DEFAULT 'sending'::text NOT NULL,
    message_id text,
    released_at timestamp with time zone,
    CONSTRAINT email_recipients_status_check CHECK ((status = ANY (ARRAY['held'::text, 'refused'::text, 'sending'::text, 'sent'::text, 'delivered'::text, 'bounced'::text, 'complaint'::text, 'failed'::text])))
);

CREATE TABLE public.email_reply_addresses (
    token text DEFAULT encode(extensions.gen_random_bytes(16), 'hex'::text) NOT NULL,
    conversation_id uuid NOT NULL,
    profile_id uuid NOT NULL,
    employee_id uuid NOT NULL
);

CREATE TABLE public.email_settings (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    digests boolean DEFAULT true NOT NULL,
    submissions boolean DEFAULT false NOT NULL
);

CREATE TABLE public.emails (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    conversation_id uuid NOT NULL,
    direction text NOT NULL,
    from_address text NOT NULL,
    employee_id uuid,
    subject text NOT NULL,
    happened_at timestamp with time zone DEFAULT now() NOT NULL,
    attachment_names text[] DEFAULT '{}'::text[] NOT NULL,
    received_id text,
    message_ids text[] DEFAULT '{}'::text[] NOT NULL,
    problem text,
    answers uuid,
    CONSTRAINT emails_direction_check CHECK ((direction = ANY (ARRAY['sent'::text, 'received'::text]))),
    CONSTRAINT emails_problem_check CHECK ((problem = ANY (ARRAY['loop'::text, 'sender'::text, 'unproven'::text, 'automatic'::text, 'access'::text, 'person'::text]))),
    CONSTRAINT emails_subject_check CHECK ((char_length(subject) <= 998))
);

CREATE TABLE public.employee_requests (
    profile_id uuid NOT NULL,
    email text NOT NULL,
    full_name text NOT NULL,
    employee_id text,
    project_id uuid NOT NULL,
    status public.employee_request_status DEFAULT 'open'::public.employee_request_status NOT NULL,
    reject_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employee_requests_check CHECK (((reject_reason IS NULL) OR (status = 'rejected'::public.employee_request_status))),
    CONSTRAINT employee_requests_employee_id_check CHECK (((char_length(btrim(employee_id)) >= 1) AND (char_length(btrim(employee_id)) <= 40))),
    CONSTRAINT employee_requests_full_name_check CHECK (((char_length(btrim(full_name)) >= 1) AND (char_length(btrim(full_name)) <= 120))),
    CONSTRAINT employee_requests_reject_reason_check CHECK (((char_length(btrim(reject_reason)) >= 1) AND (char_length(btrim(reject_reason)) <= 300)))
);

CREATE TABLE public.events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    title text NOT NULL,
    start_at timestamp with time zone,
    end_at timestamp with time zone,
    starts_on date,
    ends_on date,
    project_id uuid,
    location text,
    notes text,
    sharing public.sharing_level,
    shared_with uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    as_busy boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT events_busy_check CHECK (((NOT as_busy) OR ((sharing IS NOT NULL) AND (sharing <> 'private'::public.sharing_level)))),
    CONSTRAINT events_location_check CHECK (((char_length(location) >= 1) AND (char_length(location) <= 500))),
    CONSTRAINT events_notes_check CHECK (((char_length(notes) >= 1) AND (char_length(notes) <= 2000))),
    CONSTRAINT events_people_check CHECK (((cardinality(shared_with) <= 50) AND ((NOT (sharing IS DISTINCT FROM 'people'::public.sharing_level)) = (cardinality(shared_with) > 0)))),
    CONSTRAINT events_title_check CHECK (((title = btrim(title)) AND ((char_length(title) >= 1) AND (char_length(title) <= 200)))),
    CONSTRAINT events_when_check CHECK ((((num_nonnulls(start_at, end_at) = 2) AND (num_nonnulls(starts_on, ends_on) = 0) AND (end_at > start_at) AND ((end_at - start_at) <= '60 days'::interval)) OR ((num_nonnulls(start_at, end_at) = 0) AND (num_nonnulls(starts_on, ends_on) = 2) AND ((ends_on >= starts_on) AND (ends_on <= (starts_on + 60))))))
);

CREATE TABLE public.feedback_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    feedback_id uuid NOT NULL,
    actor_id uuid,
    kind text NOT NULL,
    status text,
    note text,
    fixed_in text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feedback_events_check CHECK ((((kind = 'reply'::text) AND (btrim(COALESCE(note, ''::text)) <> ''::text) AND (status IS NULL)) OR ((kind = 'status'::text) AND (status IS NOT NULL)))),
    CONSTRAINT feedback_events_kind_check CHECK ((kind = ANY (ARRAY['reply'::text, 'status'::text]))),
    CONSTRAINT feedback_events_note_check CHECK ((char_length(note) <= 5000)),
    CONSTRAINT feedback_events_status_check CHECK ((status = ANY (ARRAY['new'::text, 'planned'::text, 'in_progress'::text, 'done'::text, 'wont_do'::text])))
);

CREATE TABLE public.github_accounts (
    employee_id uuid NOT NULL,
    github_user_id bigint NOT NULL,
    login text NOT NULL,
    connected_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT github_accounts_login_check CHECK (((char_length(login) >= 1) AND (char_length(login) <= 100)))
);

CREATE TABLE public.hidden_todos (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    key text NOT NULL,
    until date NOT NULL,
    CONSTRAINT hidden_todos_key_check CHECK ((key ~ '^[a-z_]+:[0-9a-f-]{36}$'::text))
);

CREATE TABLE public.knowledge_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    question_id uuid NOT NULL,
    author_id uuid,
    body text NOT NULL,
    accepted_at timestamp with time zone,
    accepted_by uuid,
    folded_version integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT knowledge_answers_body_check CHECK (((btrim(body) <> ''::text) AND (char_length(body) <= 4000)))
);

CREATE TABLE public.knowledge_confirmations (
    page_id uuid NOT NULL,
    profile_id uuid NOT NULL,
    version integer NOT NULL,
    confirmed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.knowledge_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    page_id uuid NOT NULL,
    asker_id uuid,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT knowledge_questions_body_check CHECK (((btrim(body) <> ''::text) AND (char_length(body) <= 2000)))
);

CREATE TABLE public.knowledge_sections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT knowledge_sections_title_check CHECK (((btrim(title) <> ''::text) AND (char_length(title) <= 80)))
);

CREATE TABLE public.knowledge_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    page_id uuid NOT NULL,
    number integer NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    change text NOT NULL,
    note text,
    restored_from integer,
    suggestion_id uuid,
    author_id uuid,
    published_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT knowledge_versions_change_check CHECK ((change = ANY (ARRAY['created'::text, 'small_fix'::text, 'rules_changed'::text]))),
    CONSTRAINT knowledge_versions_note_check CHECK ((char_length(note) <= 500))
);

CREATE TABLE public.leaver_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employee_id uuid,
    profile_id uuid,
    note text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT leaver_notes_note_check CHECK (((char_length(btrim(note)) >= 1) AND (char_length(btrim(note)) <= 1000))),
    CONSTRAINT leaver_notes_one_check CHECK ((num_nonnulls(employee_id, profile_id) = 1))
);

CREATE TABLE public.manager_invite_access (
    invite_id uuid NOT NULL,
    project_id uuid NOT NULL,
    level public.access_level NOT NULL
);

CREATE TABLE public.pr_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pull_request_id uuid NOT NULL,
    github_review_id bigint NOT NULL,
    reviewer_id bigint,
    reviewer_login text NOT NULL,
    state text NOT NULL,
    submitted_at timestamp with time zone NOT NULL,
    CONSTRAINT pr_reviews_state_check CHECK ((state = ANY (ARRAY['approved'::text, 'changes_requested'::text, 'commented'::text, 'dismissed'::text])))
);

CREATE TABLE public.project_access (
    profile_id uuid NOT NULL,
    project_id uuid NOT NULL,
    level public.access_level NOT NULL,
    granted_by uuid,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.project_repositories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    full_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_repositories_full_name_check CHECK (((full_name ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$'::text) AND (full_name !~ '/\.{1,2}$'::text)))
);

CREATE TABLE public.project_schedules (
    project_id uuid NOT NULL,
    effective_from date NOT NULL,
    weekdays smallint[] NOT NULL,
    start_time time without time zone,
    paused boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    CONSTRAINT project_schedules_check CHECK (((cardinality(weekdays) = 0) OR (start_time IS NOT NULL))),
    CONSTRAINT project_schedules_weekdays_check CHECK ((weekdays <@ ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint, (7)::smallint]))
);

CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    timezone text NOT NULL,
    start_date date,
    low_attendance_threshold smallint DEFAULT 75 NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    weekly_reports boolean DEFAULT true NOT NULL,
    report_due_weekday smallint DEFAULT 1 NOT NULL,
    reports_from date DEFAULT CURRENT_DATE NOT NULL,
    share_reports boolean DEFAULT false NOT NULL,
    remind_day_before boolean DEFAULT false NOT NULL,
    last_digest_week date,
    work_due_days smallint DEFAULT 2 NOT NULL,
    CONSTRAINT projects_description_check CHECK (((char_length(description) >= 1) AND (char_length(description) <= 500))),
    CONSTRAINT projects_low_attendance_threshold_check CHECK (((low_attendance_threshold >= 0) AND (low_attendance_threshold <= 100))),
    CONSTRAINT projects_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 120))),
    CONSTRAINT projects_report_due_weekday_check CHECK (((report_due_weekday >= 1) AND (report_due_weekday <= 7))),
    CONSTRAINT projects_work_due_days_check CHECK (((work_due_days >= 1) AND (work_due_days <= 30)))
);

CREATE TABLE public.pull_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    repo text NOT NULL,
    number integer NOT NULL,
    title text NOT NULL,
    url text NOT NULL,
    author_id bigint,
    author_login text NOT NULL,
    state text NOT NULL,
    draft boolean NOT NULL,
    created_at timestamp with time zone NOT NULL,
    merged_at timestamp with time zone,
    merged_by_id bigint,
    merged_by_login text,
    closed_at timestamp with time zone,
    files_changed integer NOT NULL,
    additions integer NOT NULL,
    deletions integer NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT pull_requests_repo_check CHECK ((repo = lower(repo))),
    CONSTRAINT pull_requests_state_check CHECK ((state = ANY (ARRAY['open'::text, 'closed'::text, 'merged'::text]))),
    CONSTRAINT pull_requests_url_check CHECK ((url ~~ 'https://github.com/%'::text))
);

CREATE TABLE public.read_markers (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    kind text NOT NULL,
    item_id uuid NOT NULL,
    read_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT read_markers_kind_check CHECK ((kind = ANY (ARRAY['work_item'::text, 'blocker'::text, 'review_request'::text, 'feedback'::text, 'knowledge_page'::text, 'knowledge_draft'::text, 'weekly_report'::text, 'email_conversation'::text])))
);

CREATE TABLE public.report_activity (
    report_id uuid NOT NULL,
    status public.activity_status DEFAULT 'collecting'::public.activity_status NOT NULL,
    run uuid DEFAULT gen_random_uuid() NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    retries smallint DEFAULT 0 NOT NULL,
    activity jsonb,
    summary jsonb,
    collected_at timestamp with time zone,
    CONSTRAINT report_activity_check CHECK (((status <> 'collected'::public.activity_status) OR ((activity IS NOT NULL) AND (collected_at IS NOT NULL)))),
    CONSTRAINT report_activity_retries_check CHECK (((retries >= 0) AND (retries <= 5)))
);

CREATE TABLE public.repository_syncs (
    repo text NOT NULL,
    status text DEFAULT 'syncing'::text NOT NULL,
    run uuid DEFAULT gen_random_uuid() NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    synced_at timestamp with time zone,
    refreshed_at timestamp with time zone,
    CONSTRAINT repository_syncs_repo_check CHECK ((repo = lower(repo))),
    CONSTRAINT repository_syncs_status_check CHECK ((status = ANY (ARRAY['syncing'::text, 'synced'::text, 'unreadable'::text, 'failed'::text])))
);

CREATE TABLE public.retention_settings (
    id boolean DEFAULT true NOT NULL,
    years integer,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT retention_settings_id_check CHECK (id),
    CONSTRAINT retention_settings_years_check CHECK (((years >= 1) AND (years <= 50)))
);

CREATE TABLE public.sharing_settings (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    kind text NOT NULL,
    sharing public.sharing_level DEFAULT 'private'::public.sharing_level NOT NULL,
    shared_with uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    as_busy boolean DEFAULT false NOT NULL,
    CONSTRAINT sharing_settings_busy_check CHECK (((NOT as_busy) OR (kind = 'event'::text))),
    CONSTRAINT sharing_settings_kind_check CHECK ((kind = ANY (ARRAY['time'::text, 'to_do'::text, 'event'::text]))),
    CONSTRAINT sharing_settings_people_check CHECK (((cardinality(shared_with) <= 50) AND ((sharing = 'people'::public.sharing_level) = (cardinality(shared_with) > 0))))
);

CREATE TABLE public.time_labels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    name text NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT time_labels_name_check CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 60))))
);

CREATE TABLE public.time_settings (
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    timezone text,
    daily_minutes integer,
    weekly_minutes integer,
    CONSTRAINT time_settings_daily_minutes_check CHECK (((daily_minutes >= 1) AND (daily_minutes <= 1440))),
    CONSTRAINT time_settings_weekly_minutes_check CHECK (((weekly_minutes >= 1) AND (weekly_minutes <= 10080)))
);

CREATE TABLE public.to_dos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid DEFAULT auth.uid() NOT NULL,
    title text NOT NULL,
    notes text,
    due_on date,
    project_id uuid,
    done boolean DEFAULT false NOT NULL,
    done_at timestamp with time zone,
    sharing public.sharing_level,
    shared_with uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT to_dos_notes_check CHECK (((char_length(notes) >= 1) AND (char_length(notes) <= 2000))),
    CONSTRAINT to_dos_people_check CHECK (((cardinality(shared_with) <= 50) AND ((NOT (sharing IS DISTINCT FROM 'people'::public.sharing_level)) = (cardinality(shared_with) > 0)))),
    CONSTRAINT to_dos_title_check CHECK (((title = btrim(title)) AND ((char_length(title) >= 1) AND (char_length(title) <= 200))))
);

CREATE TABLE public.weekly_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employee_id uuid NOT NULL,
    week_start date NOT NULL,
    done text DEFAULT ''::text NOT NULL,
    next_steps text DEFAULT ''::text NOT NULL,
    blockers text DEFAULT ''::text NOT NULL,
    status public.report_status DEFAULT 'draft'::public.report_status NOT NULL,
    due_on date,
    late boolean,
    submitted_at timestamp with time zone,
    reopened_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT weekly_reports_blockers_check CHECK ((char_length(blockers) <= 5000)),
    CONSTRAINT weekly_reports_check CHECK (((status = 'draft'::public.report_status) OR ((btrim(done) <> ''::text) AND (due_on IS NOT NULL) AND (late IS NOT NULL) AND (submitted_at IS NOT NULL)))),
    CONSTRAINT weekly_reports_done_check CHECK ((char_length(done) <= 5000)),
    CONSTRAINT weekly_reports_next_steps_check CHECK ((char_length(next_steps) <= 5000)),
    CONSTRAINT weekly_reports_week_start_check CHECK ((EXTRACT(isodow FROM week_start) = (1)::numeric))
);

CREATE TABLE public.work_item_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id uuid NOT NULL,
    actor_id uuid,
    kind text NOT NULL,
    state text,
    assignee_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT work_item_events_kind_check CHECK ((kind = ANY (ARRAY['created'::text, 'update'::text, 'state'::text, 'reassigned'::text, 'cancelled'::text, 'escalated'::text, 'returned'::text]))),
    CONSTRAINT work_item_events_note_check CHECK (((char_length(note) >= 1) AND (char_length(note) <= 2000))),
    CONSTRAINT work_item_events_state_check CHECK ((state = ANY (ARRAY['open'::text, 'in_progress'::text, 'done'::text, 'declined'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_pkey PRIMARY KEY (meeting_id, employee_id);

ALTER TABLE ONLY public.attention_settings
    ADD CONSTRAINT attention_settings_pkey PRIMARY KEY (profile_id);

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.blocker_events
    ADD CONSTRAINT blocker_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.blockers
    ADD CONSTRAINT blockers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.calendar_links
    ADD CONSTRAINT calendar_links_pkey PRIMARY KEY (profile_id);

ALTER TABLE ONLY public.calendar_links
    ADD CONSTRAINT calendar_links_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY public.catch_up_marks
    ADD CONSTRAINT catch_up_marks_pkey PRIMARY KEY (profile_id);

ALTER TABLE ONLY public.dismissed_tips
    ADD CONSTRAINT dismissed_tips_pkey PRIMARY KEY (profile_id, tip);

ALTER TABLE ONLY public.email_conversations
    ADD CONSTRAINT email_conversations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_key_key UNIQUE (key);

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_token_key UNIQUE (token);

ALTER TABLE ONLY public.email_reply_addresses
    ADD CONSTRAINT email_reply_addresses_conversation_id_profile_id_employee_i_key UNIQUE (conversation_id, profile_id, employee_id);

ALTER TABLE ONLY public.email_reply_addresses
    ADD CONSTRAINT email_reply_addresses_pkey PRIMARY KEY (token);

ALTER TABLE ONLY public.email_settings
    ADD CONSTRAINT email_settings_pkey PRIMARY KEY (profile_id);

ALTER TABLE ONLY public.emails
    ADD CONSTRAINT emails_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.employee_requests
    ADD CONSTRAINT employee_requests_pkey PRIMARY KEY (profile_id);

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_id_project_id_key UNIQUE (id, project_id);

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_moved_to_key UNIQUE (moved_to);

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_profile_id_key UNIQUE (profile_id);

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback_events
    ADD CONSTRAINT feedback_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_screenshot_key UNIQUE (screenshot);

ALTER TABLE ONLY public.github_accounts
    ADD CONSTRAINT github_accounts_github_user_id_key UNIQUE (github_user_id);

ALTER TABLE ONLY public.github_accounts
    ADD CONSTRAINT github_accounts_pkey PRIMARY KEY (employee_id);

ALTER TABLE ONLY public.hidden_todos
    ADD CONSTRAINT hidden_todos_pkey PRIMARY KEY (profile_id, key);

ALTER TABLE ONLY public.knowledge_answers
    ADD CONSTRAINT knowledge_answers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.knowledge_confirmations
    ADD CONSTRAINT knowledge_confirmations_pkey PRIMARY KEY (page_id, profile_id, version);

ALTER TABLE ONLY public.knowledge_drafts
    ADD CONSTRAINT knowledge_drafts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.knowledge_pages
    ADD CONSTRAINT knowledge_pages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.knowledge_questions
    ADD CONSTRAINT knowledge_questions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.knowledge_sections
    ADD CONSTRAINT knowledge_sections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.knowledge_versions
    ADD CONSTRAINT knowledge_versions_page_id_number_key UNIQUE (page_id, number);

ALTER TABLE ONLY public.knowledge_versions
    ADD CONSTRAINT knowledge_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.leaver_notes
    ADD CONSTRAINT leaver_notes_employee_id_key UNIQUE (employee_id);

ALTER TABLE ONLY public.leaver_notes
    ADD CONSTRAINT leaver_notes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.leaver_notes
    ADD CONSTRAINT leaver_notes_profile_id_key UNIQUE (profile_id);

ALTER TABLE ONLY public.manager_invite_access
    ADD CONSTRAINT manager_invite_access_pkey PRIMARY KEY (invite_id, project_id);

ALTER TABLE ONLY public.manager_invites
    ADD CONSTRAINT manager_invites_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_id_project_id_key UNIQUE (id, project_id);

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_project_date_time_key UNIQUE (project_id, meeting_date, start_time);

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_project_scheduled_for_key UNIQUE (project_id, scheduled_for);

ALTER TABLE ONLY public.pr_reviews
    ADD CONSTRAINT pr_reviews_github_review_id_key UNIQUE (github_review_id);

ALTER TABLE ONLY public.pr_reviews
    ADD CONSTRAINT pr_reviews_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_email_key UNIQUE (email);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.project_access
    ADD CONSTRAINT project_access_pkey PRIMARY KEY (profile_id, project_id);

ALTER TABLE ONLY public.project_files
    ADD CONSTRAINT project_files_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.project_repositories
    ADD CONSTRAINT project_repositories_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.project_schedules
    ADD CONSTRAINT project_schedules_pkey PRIMARY KEY (project_id, effective_from);

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pull_requests
    ADD CONSTRAINT pull_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pull_requests
    ADD CONSTRAINT pull_requests_repo_number_key UNIQUE (repo, number);

ALTER TABLE ONLY public.read_markers
    ADD CONSTRAINT read_markers_pkey PRIMARY KEY (profile_id, kind, item_id);

ALTER TABLE ONLY public.report_activity
    ADD CONSTRAINT report_activity_pkey PRIMARY KEY (report_id);

ALTER TABLE ONLY public.repository_syncs
    ADD CONSTRAINT repository_syncs_pkey PRIMARY KEY (repo);

ALTER TABLE ONLY public.retention_settings
    ADD CONSTRAINT retention_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.sharing_settings
    ADD CONSTRAINT sharing_settings_pkey PRIMARY KEY (profile_id, kind);

ALTER TABLE ONLY public.time_entries
    ADD CONSTRAINT time_entries_no_overlap EXCLUDE USING gist (profile_id WITH =, tstzrange(started_at, ended_at) WITH &&) DEFERRABLE;

ALTER TABLE ONLY public.time_entries
    ADD CONSTRAINT time_entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.time_labels
    ADD CONSTRAINT time_labels_id_profile_id_key UNIQUE (id, profile_id);

ALTER TABLE ONLY public.time_labels
    ADD CONSTRAINT time_labels_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.time_settings
    ADD CONSTRAINT time_settings_pkey PRIMARY KEY (profile_id);

ALTER TABLE ONLY public.to_dos
    ADD CONSTRAINT to_dos_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_employee_id_week_start_key UNIQUE (employee_id, week_start);

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.work_item_events
    ADD CONSTRAINT work_item_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_pkey PRIMARY KEY (id);

CREATE INDEX access_request_attempts_idx ON private.access_request_attempts USING btree (user_id, attempted_at);

CREATE INDEX attendance_employee_project_idx ON public.attendance USING btree (employee_id, project_id);

CREATE INDEX attendance_marked_by_idx ON public.attendance USING btree (marked_by);

CREATE INDEX attendance_meeting_project_idx ON public.attendance USING btree (meeting_id, project_id);

CREATE INDEX audit_log_actor_idx ON public.audit_log USING btree (actor_id, created_at DESC);

CREATE INDEX audit_log_created_idx ON public.audit_log USING btree (created_at DESC);

CREATE INDEX audit_log_emailed_idx ON public.audit_log USING btree (created_at) WHERE (action ~~ '%.emailed'::text);

CREATE INDEX audit_log_entity_idx ON public.audit_log USING btree (entity, entity_id);

CREATE INDEX audit_log_github_reminded_idx ON public.audit_log USING btree (entity_id, created_at) WHERE (action = 'github.reminded'::text);

CREATE INDEX blocker_events_blocker_idx ON public.blocker_events USING btree (blocker_id, created_at);

CREATE INDEX blocker_events_created_idx ON public.blocker_events USING btree (created_at);

CREATE INDEX blockers_project_idx ON public.blockers USING btree (project_id, created_at DESC);

CREATE INDEX blockers_taken_open_idx ON public.blockers USING btree (taken_by) WHERE (resolved_at IS NULL);

CREATE INDEX email_conversations_project_idx ON public.email_conversations USING btree (project_id, last_activity_at DESC);

CREATE INDEX email_conversations_started_by_idx ON public.email_conversations USING btree (started_by);

CREATE INDEX email_log_started_idx ON public.email_log USING btree (started_at);

CREATE INDEX email_log_waiting_idx ON public.email_log USING btree (created_at) WHERE (status = ANY (ARRAY['queued'::public.email_status, 'failed'::public.email_status]));

CREATE INDEX email_recipients_email_idx ON public.email_recipients USING btree (email_id);

CREATE INDEX email_recipients_employee_idx ON public.email_recipients USING btree (employee_id);

CREATE INDEX email_recipients_held_idx ON public.email_recipients USING btree (released_at) WHERE (status = 'held'::text);

CREATE INDEX email_reply_addresses_employee_idx ON public.email_reply_addresses USING btree (employee_id);

CREATE INDEX email_reply_addresses_profile_idx ON public.email_reply_addresses USING btree (profile_id);

CREATE INDEX emails_answers_idx ON public.emails USING btree (answers);

CREATE INDEX emails_conversation_idx ON public.emails USING btree (conversation_id, happened_at);

CREATE INDEX emails_conversation_received_idx ON public.emails USING btree (conversation_id, happened_at DESC) WHERE (direction = 'received'::text);

CREATE INDEX emails_employee_idx ON public.emails USING btree (employee_id);

CREATE INDEX emails_happened_idx ON public.emails USING btree (happened_at);

CREATE INDEX emails_received_idx ON public.emails USING btree (received_id);

CREATE INDEX employee_requests_project_idx ON public.employee_requests USING btree (project_id);

CREATE UNIQUE INDEX employees_active_email_key ON public.employees USING btree (email) WHERE (status = 'active'::public.employee_status);

CREATE UNIQUE INDEX employees_employee_id_key ON public.employees USING btree (lower(btrim(employee_id))) WHERE (moved_to IS NULL);

CREATE INDEX employees_left_idx ON public.employees USING btree (left_on) WHERE (left_on IS NOT NULL);

CREATE INDEX employees_person_idx ON public.employees USING btree (person_id);

CREATE INDEX employees_project_idx ON public.employees USING btree (project_id);

CREATE INDEX events_day_idx ON public.events USING btree (starts_on);

CREATE INDEX events_person_idx ON public.events USING btree (profile_id);

CREATE INDEX events_project_idx ON public.events USING btree (project_id);

CREATE INDEX events_start_idx ON public.events USING btree (start_at);

CREATE INDEX feedback_created_idx ON public.feedback USING btree (created_at DESC);

CREATE INDEX feedback_events_feedback_idx ON public.feedback_events USING btree (feedback_id, created_at);

CREATE INDEX feedback_sender_idx ON public.feedback USING btree (sender_id, created_at DESC);

CREATE INDEX knowledge_answers_question_idx ON public.knowledge_answers USING btree (question_id, created_at);

CREATE INDEX knowledge_drafts_review_idx ON public.knowledge_drafts USING btree (status, updated_at) WHERE (status = 'submitted'::text);

CREATE INDEX knowledge_drafts_writer_idx ON public.knowledge_drafts USING btree (writer_id, updated_at DESC);

CREATE INDEX knowledge_pages_project_idx ON public.knowledge_pages USING btree (project_id);

CREATE INDEX knowledge_pages_section_idx ON public.knowledge_pages USING btree (section_id, "position");

CREATE INDEX knowledge_questions_page_idx ON public.knowledge_questions USING btree (page_id, created_at);

CREATE INDEX knowledge_versions_page_idx ON public.knowledge_versions USING btree (page_id, created_at DESC);

CREATE INDEX knowledge_versions_recent_idx ON public.knowledge_versions USING btree (created_at DESC);

CREATE INDEX manager_invite_access_project_idx ON public.manager_invite_access USING btree (project_id);

CREATE INDEX manager_invites_invited_by_idx ON public.manager_invites USING btree (invited_by);

CREATE UNIQUE INDEX manager_invites_open_idx ON public.manager_invites USING btree (email) WHERE ((used_at IS NULL) AND (revoked_at IS NULL));

CREATE INDEX manager_invites_used_by_idx ON public.manager_invites USING btree (used_by);

CREATE INDEX meetings_created_by_idx ON public.meetings USING btree (created_by);

CREATE INDEX pr_reviews_pull_request_idx ON public.pr_reviews USING btree (pull_request_id, submitted_at);

CREATE INDEX pr_reviews_reviewer_idx ON public.pr_reviews USING btree (reviewer_id);

CREATE INDEX profiles_decided_by_idx ON public.profiles USING btree (decided_by);

CREATE INDEX profiles_role_created_idx ON public.profiles USING btree (role, created_at);

CREATE UNIQUE INDEX profiles_single_super_admin ON public.profiles USING btree (role) WHERE (role = 'super_admin'::public.user_role);

CREATE INDEX project_access_granted_by_idx ON public.project_access USING btree (granted_by);

CREATE INDEX project_access_project_idx ON public.project_access USING btree (project_id);

CREATE INDEX project_files_project_idx ON public.project_files USING btree (project_id, created_at DESC);

CREATE UNIQUE INDEX project_repositories_name_key ON public.project_repositories USING btree (project_id, lower(full_name));

CREATE INDEX projects_created_by_idx ON public.projects USING btree (created_by);

CREATE INDEX pull_requests_author_idx ON public.pull_requests USING btree (author_id);

CREATE INDEX review_requests_project_idx ON public.review_requests USING btree (project_id);

CREATE INDEX review_requests_pull_request_idx ON public.review_requests USING btree (pull_request_id);

CREATE INDEX review_requests_requested_idx ON public.review_requests USING btree (requested_at);

CREATE INDEX review_requests_requester_idx ON public.review_requests USING btree (requester_id, requested_at);

CREATE INDEX review_requests_reviewer_idx ON public.review_requests USING btree (reviewer_id);

CREATE INDEX review_requests_reviewer_pull_idx ON public.review_requests USING btree (pull_request_id, reviewer_id) WHERE (cancelled_at IS NULL);

CREATE UNIQUE INDEX time_entries_one_running ON public.time_entries USING btree (profile_id) WHERE (ended_at IS NULL);

CREATE INDEX time_entries_person_idx ON public.time_entries USING btree (profile_id, started_at);

CREATE INDEX time_entries_project_idx ON public.time_entries USING btree (project_id, started_at);

CREATE INDEX time_entries_shift_idx ON public.time_entries USING btree (shift_id);

CREATE INDEX time_entries_started_idx ON public.time_entries USING btree (started_at);

CREATE UNIQUE INDEX time_labels_name_key ON public.time_labels USING btree (profile_id, lower(name));

CREATE INDEX to_dos_due_idx ON public.to_dos USING btree (due_on);

CREATE INDEX to_dos_person_idx ON public.to_dos USING btree (profile_id);

CREATE INDEX to_dos_project_idx ON public.to_dos USING btree (project_id);

CREATE INDEX work_item_events_created_idx ON public.work_item_events USING btree (created_at);

CREATE UNIQUE INDEX work_item_events_escalated_key ON public.work_item_events USING btree (item_id) WHERE (kind = 'escalated'::text);

CREATE INDEX work_item_events_item_idx ON public.work_item_events USING btree (item_id, created_at);

CREATE INDEX work_items_assignee_idx ON public.work_items USING btree (assignee_id) WHERE (state = ANY (ARRAY['open'::text, 'in_progress'::text]));

CREATE INDEX work_items_assignee_open_idx ON public.work_items USING btree (assignee_id) WHERE (state = ANY (ARRAY['open'::text, 'in_progress'::text]));

CREATE INDEX work_items_creator_idx ON public.work_items USING btree (created_by) WHERE (state = ANY (ARRAY['open'::text, 'in_progress'::text]));

CREATE INDEX work_items_project_idx ON public.work_items USING btree (project_id, created_at DESC);

CREATE TRIGGER audit_access AFTER INSERT OR DELETE OR UPDATE OF level ON public.project_access FOR EACH ROW EXECUTE FUNCTION private.audit_access();

CREATE TRIGGER audit_attendance AFTER INSERT OR DELETE ON public.attendance FOR EACH ROW EXECUTE FUNCTION private.audit_attendance();

CREATE TRIGGER audit_employee AFTER INSERT OR DELETE OR UPDATE OF full_name, employee_id, email, phone, notes, status, start_date ON public.employees FOR EACH ROW EXECUTE FUNCTION private.audit_employee();

CREATE TRIGGER audit_file_add_delete AFTER INSERT OR DELETE ON public.project_files FOR EACH ROW EXECUTE FUNCTION private.on_file_change();

CREATE TRIGGER audit_file_edit AFTER UPDATE ON public.project_files FOR EACH ROW WHEN (((((old.title IS DISTINCT FROM new.title) OR (old.purpose IS DISTINCT FROM new.purpose)) OR (old.kind IS DISTINCT FROM new.kind)) OR (old.url IS DISTINCT FROM new.url))) EXECUTE FUNCTION private.on_file_change();

CREATE TRIGGER audit_meeting_cancel AFTER INSERT ON public.meetings FOR EACH ROW WHEN ((new.status = 'cancelled'::public.meeting_status)) EXECUTE FUNCTION private.audit_meeting_edit();

CREATE TRIGGER audit_meeting_delete BEFORE DELETE ON public.meetings FOR EACH ROW EXECUTE FUNCTION private.audit_meeting_delete();

CREATE TRIGGER audit_meeting_edit AFTER UPDATE ON public.meetings FOR EACH ROW EXECUTE FUNCTION private.audit_meeting_edit();

CREATE TRIGGER audit_profile_role AFTER UPDATE OF role ON public.profiles FOR EACH ROW WHEN (((old.role IS DISTINCT FROM new.role) AND ((old.role)::text <> 'employee'::text) AND ((new.role)::text <> 'employee'::text))) EXECUTE FUNCTION private.audit_profile_role();

CREATE TRIGGER audit_repository AFTER INSERT OR DELETE ON public.project_repositories FOR EACH ROW EXECUTE FUNCTION private.audit_repository();

CREATE TRIGGER check_project_timezone BEFORE INSERT OR UPDATE OF timezone ON public.projects FOR EACH ROW EXECUTE FUNCTION private.check_project_timezone();

CREATE TRIGGER check_timezone BEFORE INSERT OR UPDATE OF timezone ON public.time_settings FOR EACH ROW WHEN ((new.timezone IS NOT NULL)) EXECUTE FUNCTION private.check_project_timezone();

CREATE TRIGGER close_employee_request AFTER UPDATE OF role ON public.profiles FOR EACH ROW WHEN (((old.role = 'pending'::public.user_role) AND (new.role <> 'pending'::public.user_role))) EXECUTE FUNCTION private.close_employee_request();

CREATE TRIGGER count_notes_version BEFORE UPDATE ON public.meetings FOR EACH ROW WHEN ((old.notes IS DISTINCT FROM new.notes)) EXECUTE FUNCTION private.count_notes_version();

CREATE TRIGGER guard_archiving BEFORE UPDATE ON public.projects FOR EACH ROW WHEN ((old.archived IS DISTINCT FROM new.archived)) EXECUTE FUNCTION private.guard_archiving();

CREATE TRIGGER guard_own_meetings BEFORE DELETE OR UPDATE OF meeting_date ON public.meetings FOR EACH ROW EXECUTE FUNCTION private.guard_own_meetings();

CREATE TRIGGER guard_super_admin BEFORE INSERT OR DELETE OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.guard_super_admin();

CREATE TRIGGER guard_super_admin_truncate BEFORE TRUNCATE ON public.profiles FOR EACH STATEMENT EXECUTE FUNCTION private.guard_super_admin();

CREATE TRIGGER guard_teammates BEFORE INSERT OR UPDATE OF email, status ON public.employees FOR EACH ROW EXECUTE FUNCTION private.guard_teammates();

CREATE TRIGGER keep_started_meetings BEFORE UPDATE ON public.meetings FOR EACH ROW WHEN (((old.status = 'held'::public.meeting_status) AND (new.status = 'cancelled'::public.meeting_status))) EXECUTE FUNCTION private.keep_started_meetings();

CREATE TRIGGER limit_labels BEFORE INSERT ON public.time_labels FOR EACH ROW EXECUTE FUNCTION private.limit_labels();

CREATE TRIGGER limit_repositories BEFORE INSERT ON public.project_repositories FOR EACH ROW EXECUTE FUNCTION private.limit_repositories();

CREATE TRIGGER link_employee AFTER INSERT OR DELETE OR UPDATE OF email, status ON public.employees FOR EACH ROW EXECUTE FUNCTION private.on_employee_change();

CREATE TRIGGER link_to_schedule BEFORE INSERT ON public.meetings FOR EACH ROW EXECUTE FUNCTION private.link_to_schedule();

CREATE TRIGGER pause_schedule AFTER UPDATE ON public.projects FOR EACH ROW WHEN ((old.archived IS DISTINCT FROM new.archived)) EXECUTE FUNCTION private.pause_schedule();

CREATE TRIGGER prepare_attendance BEFORE INSERT ON public.attendance FOR EACH ROW EXECUTE FUNCTION private.prepare_attendance();

CREATE TRIGGER prepare_employee BEFORE INSERT OR UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION private.prepare_employee();

CREATE TRIGGER prepare_to_do BEFORE INSERT OR UPDATE OF project_id, done ON public.to_dos FOR EACH ROW EXECUTE FUNCTION private.prepare_to_do();

CREATE TRIGGER remove_access AFTER UPDATE OF role ON public.profiles FOR EACH ROW WHEN (((old.role = ANY (ARRAY['admin'::public.user_role, 'employee'::public.user_role])) AND (new.role <> old.role))) EXECUTE FUNCTION private.remove_access();

CREATE TRIGGER remove_guest_access AFTER DELETE ON public.project_access FOR EACH ROW EXECUTE FUNCTION private.remove_guest_access();

CREATE TRIGGER remove_lead_level AFTER UPDATE OF status, project_id, profile_id ON public.employees FOR EACH ROW WHEN (((old.profile_id IS NOT NULL) AND ((new.status = 'archived'::public.employee_status) OR (new.project_id <> old.project_id) OR (new.profile_id IS DISTINCT FROM old.profile_id)))) EXECUTE FUNCTION private.remove_lead_level();

CREATE TRIGGER remove_lead_level_on_delete AFTER DELETE ON public.employees FOR EACH ROW WHEN ((old.profile_id IS NOT NULL)) EXECUTE FUNCTION private.remove_lead_level();

CREATE TRIGGER start_weekly_reports BEFORE INSERT OR UPDATE OF weekly_reports, archived ON public.projects FOR EACH ROW EXECUTE FUNCTION private.start_weekly_reports();

CREATE TRIGGER sync_earlier_records AFTER UPDATE OF full_name, employee_id ON public.employees FOR EACH ROW WHEN (((new.moved_to IS NULL) AND ((new.full_name <> old.full_name) OR (new.employee_id IS DISTINCT FROM old.employee_id)))) EXECUTE FUNCTION private.sync_earlier_records();

CREATE TRIGGER touch_file BEFORE UPDATE ON public.project_files FOR EACH ROW EXECUTE FUNCTION private.touch_file();

ALTER TABLE ONLY private.access_request_attempts
    ADD CONSTRAINT access_request_attempts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_employee_id_project_id_fkey FOREIGN KEY (employee_id, project_id) REFERENCES public.employees(id, project_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_marked_by_fkey FOREIGN KEY (marked_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_meeting_id_project_id_fkey FOREIGN KEY (meeting_id, project_id) REFERENCES public.meetings(id, project_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.attention_settings
    ADD CONSTRAINT attention_settings_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.blocker_events
    ADD CONSTRAINT blocker_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.blocker_events
    ADD CONSTRAINT blocker_events_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES public.blockers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.blocker_events
    ADD CONSTRAINT blocker_events_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.work_items(id);

ALTER TABLE ONLY public.blockers
    ADD CONSTRAINT blockers_blocked_item_fkey FOREIGN KEY (blocked_item_id) REFERENCES public.work_items(id);

ALTER TABLE ONLY public.blockers
    ADD CONSTRAINT blockers_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.blockers
    ADD CONSTRAINT blockers_raised_by_fkey FOREIGN KEY (raised_by) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.blockers
    ADD CONSTRAINT blockers_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.blockers
    ADD CONSTRAINT blockers_taken_by_fkey FOREIGN KEY (taken_by) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.blockers
    ADD CONSTRAINT blockers_unblocker_id_fkey FOREIGN KEY (unblocker_id) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.calendar_links
    ADD CONSTRAINT calendar_links_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.catch_up_marks
    ADD CONSTRAINT catch_up_marks_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.dismissed_tips
    ADD CONSTRAINT dismissed_tips_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_conversations
    ADD CONSTRAINT email_conversations_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_conversations
    ADD CONSTRAINT email_conversations_started_by_fkey FOREIGN KEY (started_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.weekly_reports(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_email_id_fkey FOREIGN KEY (email_id) REFERENCES public.emails(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_reply_addresses
    ADD CONSTRAINT email_reply_addresses_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.email_conversations(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_reply_addresses
    ADD CONSTRAINT email_reply_addresses_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_reply_addresses
    ADD CONSTRAINT email_reply_addresses_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.email_settings
    ADD CONSTRAINT email_settings_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.emails
    ADD CONSTRAINT emails_answers_fkey FOREIGN KEY (answers) REFERENCES public.emails(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.emails
    ADD CONSTRAINT emails_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.email_conversations(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.emails
    ADD CONSTRAINT emails_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.employee_requests
    ADD CONSTRAINT employee_requests_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.employee_requests
    ADD CONSTRAINT employee_requests_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_moved_to_fkey FOREIGN KEY (moved_to) REFERENCES public.employees(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.feedback_events
    ADD CONSTRAINT feedback_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.feedback_events
    ADD CONSTRAINT feedback_events_feedback_id_fkey FOREIGN KEY (feedback_id) REFERENCES public.feedback(id);

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.github_accounts
    ADD CONSTRAINT github_accounts_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.hidden_todos
    ADD CONSTRAINT hidden_todos_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.knowledge_answers
    ADD CONSTRAINT knowledge_answers_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_answers
    ADD CONSTRAINT knowledge_answers_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_answers
    ADD CONSTRAINT knowledge_answers_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.knowledge_questions(id);

ALTER TABLE ONLY public.knowledge_confirmations
    ADD CONSTRAINT knowledge_confirmations_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.knowledge_pages(id);

ALTER TABLE ONLY public.knowledge_confirmations
    ADD CONSTRAINT knowledge_confirmations_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.knowledge_drafts
    ADD CONSTRAINT knowledge_drafts_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.knowledge_pages(id);

ALTER TABLE ONLY public.knowledge_drafts
    ADD CONSTRAINT knowledge_drafts_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

ALTER TABLE ONLY public.knowledge_drafts
    ADD CONSTRAINT knowledge_drafts_published_page_id_fkey FOREIGN KEY (published_page_id) REFERENCES public.knowledge_pages(id);

ALTER TABLE ONLY public.knowledge_drafts
    ADD CONSTRAINT knowledge_drafts_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_drafts
    ADD CONSTRAINT knowledge_drafts_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.knowledge_sections(id);

ALTER TABLE ONLY public.knowledge_drafts
    ADD CONSTRAINT knowledge_drafts_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_pages
    ADD CONSTRAINT knowledge_pages_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_pages
    ADD CONSTRAINT knowledge_pages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

ALTER TABLE ONLY public.knowledge_pages
    ADD CONSTRAINT knowledge_pages_required_project_id_fkey FOREIGN KEY (required_project_id) REFERENCES public.projects(id);

ALTER TABLE ONLY public.knowledge_pages
    ADD CONSTRAINT knowledge_pages_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.knowledge_sections(id);

ALTER TABLE ONLY public.knowledge_pages
    ADD CONSTRAINT knowledge_pages_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_questions
    ADD CONSTRAINT knowledge_questions_asker_id_fkey FOREIGN KEY (asker_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_questions
    ADD CONSTRAINT knowledge_questions_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.knowledge_pages(id);

ALTER TABLE ONLY public.knowledge_sections
    ADD CONSTRAINT knowledge_sections_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_versions
    ADD CONSTRAINT knowledge_versions_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.knowledge_versions
    ADD CONSTRAINT knowledge_versions_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.knowledge_pages(id);

ALTER TABLE ONLY public.knowledge_versions
    ADD CONSTRAINT knowledge_versions_published_by_fkey FOREIGN KEY (published_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.leaver_notes
    ADD CONSTRAINT leaver_notes_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.leaver_notes
    ADD CONSTRAINT leaver_notes_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.manager_invite_access
    ADD CONSTRAINT manager_invite_access_invite_id_fkey FOREIGN KEY (invite_id) REFERENCES public.manager_invites(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.manager_invite_access
    ADD CONSTRAINT manager_invite_access_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.manager_invites
    ADD CONSTRAINT manager_invites_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.manager_invites
    ADD CONSTRAINT manager_invites_used_by_fkey FOREIGN KEY (used_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.pr_reviews
    ADD CONSTRAINT pr_reviews_pull_request_id_fkey FOREIGN KEY (pull_request_id) REFERENCES public.pull_requests(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES login."user"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_access
    ADD CONSTRAINT project_access_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.project_access
    ADD CONSTRAINT project_access_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_access
    ADD CONSTRAINT project_access_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_files
    ADD CONSTRAINT project_files_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.project_files
    ADD CONSTRAINT project_files_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_repositories
    ADD CONSTRAINT project_repositories_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_schedules
    ADD CONSTRAINT project_schedules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.project_schedules
    ADD CONSTRAINT project_schedules_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.read_markers
    ADD CONSTRAINT read_markers_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.report_activity
    ADD CONSTRAINT report_activity_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.weekly_reports(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.retention_settings
    ADD CONSTRAINT retention_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_pull_request_id_fkey FOREIGN KEY (pull_request_id) REFERENCES public.pull_requests(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.sharing_settings
    ADD CONSTRAINT sharing_settings_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.time_entries
    ADD CONSTRAINT time_entries_label_id_profile_id_fkey FOREIGN KEY (label_id, profile_id) REFERENCES public.time_labels(id, profile_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.time_entries
    ADD CONSTRAINT time_entries_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.time_entries
    ADD CONSTRAINT time_entries_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.time_labels
    ADD CONSTRAINT time_labels_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.time_settings
    ADD CONSTRAINT time_settings_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.to_dos
    ADD CONSTRAINT to_dos_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.to_dos
    ADD CONSTRAINT to_dos_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.work_item_events
    ADD CONSTRAINT work_item_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.work_item_events
    ADD CONSTRAINT work_item_events_assignee_id_fkey FOREIGN KEY (assignee_id) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.work_item_events
    ADD CONSTRAINT work_item_events_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.work_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_assignee_id_fkey FOREIGN KEY (assignee_id) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES public.blockers(id);

ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE private.access_request_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins and the team read pull requests" ON public.pull_requests FOR SELECT TO authenticated USING ((repo IN ( SELECT private.readable_repositories() AS readable_repositories)));

CREATE POLICY "admins and the team read syncs" ON public.repository_syncs FOR SELECT TO authenticated USING ((repo IN ( SELECT private.readable_repositories() AS readable_repositories)));

CREATE POLICY "admins read requests, employees their own" ON public.review_requests FOR SELECT TO authenticated USING (((project_id IN ( SELECT private.viewable_projects() AS viewable_projects)) OR (requester_id IN ( SELECT private.records_of(( SELECT private.my_employee_id() AS my_employee_id)) AS records_of)) OR (reviewer_id IN ( SELECT private.records_of(( SELECT private.my_employee_id() AS my_employee_id)) AS records_of))));

CREATE POLICY "admins read reviews, employees those they gave or got" ON public.pr_reviews FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.pull_requests p
  WHERE ((p.id = pr_reviews.pull_request_id) AND ((p.repo IN ( SELECT private.viewable_repositories() AS viewable_repositories)) OR ((( SELECT private.my_github_id() AS my_github_id) = pr_reviews.reviewer_id) OR (( SELECT private.my_github_id() AS my_github_id) = p.author_id)))))));

CREATE POLICY "admins read their projects" ON public.projects FOR SELECT TO authenticated USING (private.can_view_project(id));

CREATE POLICY "admins read their projects' activity" ON public.report_activity FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.weekly_reports r
  WHERE ((r.id = report_activity.report_id) AND (r.status <> 'draft'::public.report_status) AND private.can_view_employee(r.employee_id)))));

CREATE POLICY "admins read their projects' attendance" ON public.attendance FOR SELECT TO authenticated USING ((project_id IN ( SELECT private.viewable_projects() AS viewable_projects)));

CREATE POLICY "admins read their projects' email log" ON public.email_log FOR SELECT TO authenticated USING ((project_id IN ( SELECT private.people_projects() AS people_projects)));

CREATE POLICY "admins read their projects' employees" ON public.employees FOR SELECT TO authenticated USING ((project_id IN ( SELECT private.people_projects() AS people_projects)));

CREATE POLICY "admins read their projects' files" ON public.project_files FOR SELECT TO authenticated USING (private.can_view_project(project_id));

CREATE POLICY "admins read their projects' github accounts" ON public.github_accounts FOR SELECT TO authenticated USING (private.can_view_employee(employee_id));

CREATE POLICY "admins read their projects' meetings" ON public.meetings FOR SELECT TO authenticated USING ((project_id IN ( SELECT private.viewable_projects() AS viewable_projects)));

CREATE POLICY "admins read their projects' repositories" ON public.project_repositories FOR SELECT TO authenticated USING (private.can_view_project(project_id));

CREATE POLICY "admins read their projects' schedules" ON public.project_schedules FOR SELECT TO authenticated USING (private.can_view_project(project_id));

CREATE POLICY "admins read their projects' submitted reports" ON public.weekly_reports FOR SELECT TO authenticated USING (((status <> 'draft'::public.report_status) AND private.can_view_employee(employee_id)));

ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.attention_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.blocker_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.blockers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.calendar_links ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.catch_up_marks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.dismissed_tips ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_conversations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_log ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_recipients ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_reply_addresses ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.emails ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.employee_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

CREATE POLICY "employees add files to their project" ON public.project_files FOR INSERT TO authenticated WITH CHECK (((project_id = ( SELECT private.my_project_id() AS my_project_id)) AND (added_by = ( SELECT auth.uid() AS uid))));

CREATE POLICY "employees delete files they added" ON public.project_files FOR DELETE TO authenticated USING (((project_id = ( SELECT private.my_project_id() AS my_project_id)) AND (added_by = ( SELECT auth.uid() AS uid))));

CREATE POLICY "employees edit files they added" ON public.project_files FOR UPDATE TO authenticated USING (((project_id = ( SELECT private.my_project_id() AS my_project_id)) AND (added_by = ( SELECT auth.uid() AS uid)))) WITH CHECK (((project_id = ( SELECT private.my_project_id() AS my_project_id)) AND (added_by = ( SELECT auth.uid() AS uid))));

CREATE POLICY "employees read own activity" ON public.report_activity FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.weekly_reports r
  WHERE ((r.id = report_activity.report_id) AND (r.employee_id IN ( SELECT private.records_of(( SELECT private.my_employee_id() AS my_employee_id)) AS records_of))))));

CREATE POLICY "employees read own github account" ON public.github_accounts FOR SELECT TO authenticated USING ((employee_id = ( SELECT private.my_employee_id() AS my_employee_id)));

CREATE POLICY "employees read own reports" ON public.weekly_reports FOR SELECT TO authenticated USING ((employee_id IN ( SELECT private.records_of(( SELECT private.my_employee_id() AS my_employee_id)) AS records_of)));

CREATE POLICY "employees read shared reports" ON public.weekly_reports FOR SELECT TO authenticated USING (((status = 'submitted'::public.report_status) AND private.is_shared_with_me(employee_id)));

CREATE POLICY "employees read their project's files" ON public.project_files FOR SELECT TO authenticated USING ((project_id = ( SELECT private.my_project_id() AS my_project_id)));

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "everyone in a project sees its blockers" ON public.blockers FOR SELECT TO authenticated USING (private.works_on(project_id));

CREATE POLICY "everyone in a project sees its blockers' history" ON public.blocker_events FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.blockers b
  WHERE ((b.id = blocker_events.blocker_id) AND private.works_on(b.project_id)))));

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.feedback_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.github_accounts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.hidden_todos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_answers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_confirmations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_drafts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_pages ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_questions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_sections ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_versions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.leaver_notes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.manager_invite_access ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.manager_invites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "managers add attendance, never their own" ON public.attendance FOR INSERT TO authenticated WITH CHECK ((private.can_manage_project(project_id) AND (NOT private.is_own_record(employee_id))));

CREATE POLICY "managers add employees" ON public.employees FOR INSERT TO authenticated WITH CHECK (private.can_manage_project(project_id));

CREATE POLICY "managers add files" ON public.project_files FOR INSERT TO authenticated WITH CHECK (private.can_manage_project(project_id));

CREATE POLICY "managers add meetings" ON public.meetings FOR INSERT TO authenticated WITH CHECK (private.can_manage_project(project_id));

CREATE POLICY "managers add repositories" ON public.project_repositories FOR INSERT TO authenticated WITH CHECK (private.can_manage_project(project_id));

CREATE POLICY "managers add schedules from today" ON public.project_schedules FOR INSERT TO authenticated WITH CHECK ((private.can_manage_project(project_id) AND (effective_from >= private.project_today(project_id))));

CREATE POLICY "managers clear attendance, never their own" ON public.attendance FOR DELETE TO authenticated USING ((private.can_manage_project(project_id) AND (NOT private.is_own_record(employee_id))));

CREATE POLICY "managers delete files" ON public.project_files FOR DELETE TO authenticated USING (private.can_manage_project(project_id));

CREATE POLICY "managers delete meetings" ON public.meetings FOR DELETE TO authenticated USING (private.can_manage_project(project_id));

CREATE POLICY "managers edit employees, never themselves" ON public.employees FOR UPDATE TO authenticated USING ((private.can_manage_project(project_id) AND (NOT private.is_own_record(id)))) WITH CHECK ((private.can_manage_project(project_id) AND (NOT private.is_own_record(id))));

CREATE POLICY "managers edit files" ON public.project_files FOR UPDATE TO authenticated USING (private.can_manage_project(project_id)) WITH CHECK (private.can_manage_project(project_id));

CREATE POLICY "managers edit meetings" ON public.meetings FOR UPDATE TO authenticated USING (private.can_manage_project(project_id)) WITH CHECK (private.can_manage_project(project_id));

CREATE POLICY "managers edit projects" ON public.projects FOR UPDATE TO authenticated USING (private.can_manage_project(id)) WITH CHECK (private.can_manage_project(id));

CREATE POLICY "managers read notes about people who left" ON public.leaver_notes FOR SELECT TO authenticated USING ((( SELECT private.is_super_admin() AS is_super_admin) OR ((employee_id IS NOT NULL) AND ( SELECT private.is_admin() AS is_admin) AND private.can_view_employee(employee_id))));

CREATE POLICY "managers read their projects' conversations" ON public.email_conversations FOR SELECT TO authenticated USING (private.can_manage_project(project_id));

CREATE POLICY "managers read their projects' emails" ON public.emails FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.email_conversations c
  WHERE (c.id = emails.conversation_id))));

CREATE POLICY "managers read their projects' recipients" ON public.email_recipients FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.emails e
  WHERE (e.id = email_recipients.email_id))));

CREATE POLICY "managers remove repositories" ON public.project_repositories FOR DELETE TO authenticated USING (private.can_manage_project(project_id));

CREATE POLICY "managers replace schedules from today" ON public.project_schedules FOR DELETE TO authenticated USING ((private.can_manage_project(project_id) AND (effective_from >= private.project_today(project_id))));

ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members read sections" ON public.knowledge_sections FOR SELECT TO authenticated USING (( SELECT private.is_member() AS is_member));

CREATE POLICY "people manage their own email settings" ON public.email_settings TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND (( SELECT private.is_admin() AS is_admin) OR (( SELECT private.my_employee_id() AS my_employee_id) IS NOT NULL)))) WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND (( SELECT private.is_admin() AS is_admin) OR (( SELECT private.my_employee_id() AS my_employee_id) IS NOT NULL))));

CREATE POLICY "people manage their own events" ON public.events TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member))) WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people manage their own labels" ON public.time_labels TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member))) WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people manage their own sharing" ON public.sharing_settings TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member))) WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people manage their own time settings" ON public.time_settings TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member))) WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people manage their own to-dos" ON public.to_dos TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member))) WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people read events that are shared with them in full" ON public.events FOR SELECT TO authenticated USING ((private.is_shared(profile_id, 'event'::text, sharing, shared_with) AND (NOT private.is_only_busy(profile_id, sharing, as_busy))));

CREATE POLICY "people read their own attention settings" ON public.attention_settings FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people read their own dismissed tips" ON public.dismissed_tips FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people read their own hidden entries" ON public.hidden_todos FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people read their own read markers" ON public.read_markers FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people read their own time" ON public.time_entries FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)));

CREATE POLICY "people read to-dos that are shared with them" ON public.to_dos FOR SELECT TO authenticated USING (private.is_shared(profile_id, 'to_do'::text, sharing, shared_with));

CREATE POLICY "people read work time shared with them" ON public.time_entries FOR SELECT TO authenticated USING (((kind = 'work'::text) AND private.is_shared(profile_id, 'time'::text, sharing, shared_with)));

CREATE POLICY "people see the history of items they may see" ON public.work_item_events FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.work_items i
  WHERE ((i.id = work_item_events.item_id) AND private.can_see_work_item(i.*)))));

CREATE POLICY "people see the items they may" ON public.work_items FOR SELECT TO authenticated USING (private.can_see_work_item(work_items.*));

CREATE POLICY "people see their own catch-up mark" ON public.catch_up_marks FOR SELECT TO authenticated USING ((profile_id = auth.uid()));

CREATE POLICY "people see their own confirmations, publishers all" ON public.knowledge_confirmations FOR SELECT TO authenticated USING ((((profile_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.sees_knowledge_page(knowledge_confirmations.page_id) AS sees_knowledge_page)) OR (EXISTS ( SELECT 1
   FROM public.knowledge_pages p
  WHERE ((p.id = knowledge_confirmations.page_id) AND private.publishes_knowledge(p.project_id))))));

ALTER TABLE public.pr_reviews ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.project_access ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.project_files ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.project_repositories ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.project_schedules ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pull_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read own access, super admin reads all" ON public.project_access FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.is_super_admin() AS is_super_admin)));

CREATE POLICY "read own employee request, admins who manage read theirs" ON public.employee_requests FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR private.can_decide_requests(project_id)));

CREATE POLICY "read own profile, super admin reads all" ON public.profiles FOR SELECT TO authenticated USING (((id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.is_super_admin() AS is_super_admin)));

ALTER TABLE public.read_markers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "readers see answers" ON public.knowledge_answers FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.knowledge_questions q
  WHERE ((q.id = knowledge_answers.question_id) AND private.sees_knowledge_page(q.page_id)))));

CREATE POLICY "readers see pages" ON public.knowledge_pages FOR SELECT TO authenticated USING (( SELECT private.sees_knowledge_page(knowledge_pages.id) AS sees_knowledge_page));

CREATE POLICY "readers see questions" ON public.knowledge_questions FOR SELECT TO authenticated USING (( SELECT private.sees_knowledge_page(knowledge_questions.page_id) AS sees_knowledge_page));

CREATE POLICY "readers see versions" ON public.knowledge_versions FOR SELECT TO authenticated USING (( SELECT private.sees_knowledge_page(knowledge_versions.page_id) AS sees_knowledge_page));

ALTER TABLE public.report_activity ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.repository_syncs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.retention_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.review_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "senders and the owner read requests" ON public.feedback FOR SELECT TO authenticated USING ((((sender_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_member() AS is_member)) OR ( SELECT private.is_super_admin() AS is_super_admin)));

CREATE POLICY "senders and the owner read the thread" ON public.feedback_events FOR SELECT TO authenticated USING (( SELECT private.can_read_feedback(feedback_events.feedback_id) AS can_read_feedback));

ALTER TABLE public.sharing_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "super admin adds projects" ON public.projects FOR INSERT TO authenticated WITH CHECK (( SELECT private.is_super_admin() AS is_super_admin));

CREATE POLICY "super admin reads the audit log" ON public.audit_log FOR SELECT TO authenticated USING (( SELECT private.is_super_admin() AS is_super_admin));

CREATE POLICY "the owner deletes employees with no history" ON public.employees FOR DELETE TO authenticated USING ((( SELECT private.is_super_admin() AS is_super_admin) AND (moved_to IS NULL) AND (NOT private.has_history(id))));

CREATE POLICY "the owner reads how long records are kept" ON public.retention_settings FOR SELECT TO authenticated USING (( SELECT private.is_super_admin() AS is_super_admin));

CREATE POLICY "the owner reads invites" ON public.manager_invites FOR SELECT TO authenticated USING (( SELECT private.is_super_admin() AS is_super_admin));

CREATE POLICY "the owner reads what invites give" ON public.manager_invite_access FOR SELECT TO authenticated USING (( SELECT private.is_super_admin() AS is_super_admin));

ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.time_labels ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.time_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.to_dos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.weekly_reports ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.work_item_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.work_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "writers and publishers see drafts" ON public.knowledge_drafts FOR SELECT TO authenticated USING ((((writer_id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.reads_knowledge(knowledge_drafts.project_id) AS reads_knowledge)) OR ((status <> 'draft'::text) AND ( SELECT private.publishes_knowledge(knowledge_drafts.project_id) AS publishes_knowledge))));

GRANT USAGE ON SCHEMA private TO authenticated;

GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.manager_invites TO service_role;
GRANT SELECT ON TABLE public.manager_invites TO authenticated;

REVOKE ALL ON FUNCTION private.accept_manager_invite(p_invite public.manager_invites, p_profile_id uuid) FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.knowledge_pages TO service_role;
GRANT SELECT ON TABLE public.knowledge_pages TO authenticated;

REVOKE ALL ON FUNCTION private.add_knowledge_version(p public.knowledge_pages, p_title text, p_body text, p_change text, p_note text, p_author uuid, p_restored_from integer, p_suggestion uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.add_working_days(p_from date, p_days integer) FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.work_items TO service_role;
GRANT SELECT ON TABLE public.work_items TO authenticated;

REVOKE ALL ON FUNCTION private.after_work_state(p_item public.work_items, p_state text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.answer_problem(p_profile_id uuid, p_employee_id uuid, p_project_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.attendance_percent(p_attended bigint, p_expected bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION private.attendance_percent(p_attended bigint, p_expected bigint) TO authenticated;

REVOKE ALL ON FUNCTION private.attendance_report(p_project_id uuid, p_period text, p_from date, p_to date, p_employee_id uuid, p_include_notes boolean, p_viewer_only boolean) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.attention_counts(p_since timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.attention_news(p_since timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.attention_todo(p_github boolean) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.audit_access() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.audit_attendance() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.audit_employee() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.audit_meeting_delete() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.audit_meeting_edit() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.audit_profile_role() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.audit_repository() FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.time_entries TO service_role;

GRANT SELECT(id) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(profile_id) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(kind) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(project_id) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(label_id) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(started_at) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(ended_at) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(note) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(manual) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(edited_at) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(unlocked_until) ON TABLE public.time_entries TO authenticated;

GRANT SELECT(created_at) ON TABLE public.time_entries TO authenticated;

REVOKE ALL ON FUNCTION private.audit_time(p_action text, p_before public.time_entries, p_after public.time_entries) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.blocker_event(p_blocker_id uuid, p_kind text, p_note text, p_item_id uuid) FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.blockers TO service_role;
GRANT SELECT ON TABLE public.blockers TO authenticated;

REVOKE ALL ON FUNCTION private.blocker_json(p_blocker public.blockers) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.can_decide_requests(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_decide_requests(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.can_manage_employee(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_manage_employee(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.can_manage_project(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_manage_project(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.can_read_feedback(p_feedback_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_read_feedback(p_feedback_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.can_see_item(p_kind text, p_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.can_see_work_item(p_item public.work_items) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_see_work_item(p_item public.work_items) TO authenticated;

REVOKE ALL ON FUNCTION private.can_send_on() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.can_view_employee(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_view_employee(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.can_view_project(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_view_project(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.check_project_timezone() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.check_time_range(p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION private.check_time_range(p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION private.check_time_target(p_project_id uuid, p_label_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.claim_invite_email(p_action text, p_entity text, p_id uuid, p_related uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.clock_limit(p_started_at timestamp with time zone, p_zone text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.close_employee_request() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.continue_with(p_kind text, p_project_id uuid, p_label_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.conversation_admin(p_conversation_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.count_notes_version() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.counts_until(p_entry public.time_entries, p_zone text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.create_profile_for(target_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.email_to_send(p_recipient_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.emails_left_today(p_now timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.emails_used_today(p_now timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.end_of_day(p_day date, p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.end_of_day(p_day date, p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.end_shift(p_shift_id uuid, p_at timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.erase_person(p_employee_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.escalated_to_me() FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.feedback TO service_role;
GRANT SELECT ON TABLE public.feedback TO authenticated;

REVOKE ALL ON FUNCTION private.feedback_json(f public.feedback) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.feedback_unseen(f public.feedback) FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_files TO service_role;
GRANT SELECT,DELETE ON TABLE public.project_files TO authenticated;

GRANT INSERT(project_id) ON TABLE public.project_files TO authenticated;

GRANT INSERT(title),UPDATE(title) ON TABLE public.project_files TO authenticated;

GRANT INSERT(purpose),UPDATE(purpose) ON TABLE public.project_files TO authenticated;

GRANT INSERT(kind),UPDATE(kind) ON TABLE public.project_files TO authenticated;

GRANT INSERT(url),UPDATE(url) ON TABLE public.project_files TO authenticated;

REVOKE ALL ON FUNCTION private.file_details(public.project_files) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.finish_leaving(p_employee_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.finish_manager_leaving(p_profile_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.github_id_of(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.github_id_of(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.guard_archiving() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.guard_own_meetings() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.guard_super_admin() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.guard_teammates() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.guest_level(p_profile_id uuid, p_project_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.has_history(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.has_history(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.has_verified_google(p_user_id uuid, p_email text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.invite_access(p_invite_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_admin() TO authenticated;

REVOKE ALL ON FUNCTION private.is_assignable(p_profile_id uuid, p_project_id uuid) FROM PUBLIC;

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.email_log TO service_role;
GRANT SELECT ON TABLE public.email_log TO authenticated;

REVOKE ALL ON FUNCTION private.is_email_wanted(l public.email_log, p_now timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_escalation_target(p_profile_id uuid, p_project_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_forgotten(p_entry public.time_entries) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_guest_project(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_guest_project(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.is_in_team_of(p_profile_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_member() FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_member() TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.employees TO service_role;
GRANT SELECT,DELETE ON TABLE public.employees TO authenticated;

GRANT INSERT(project_id) ON TABLE public.employees TO authenticated;

GRANT INSERT(full_name),UPDATE(full_name) ON TABLE public.employees TO authenticated;

GRANT INSERT(employee_id),UPDATE(employee_id) ON TABLE public.employees TO authenticated;

GRANT INSERT(email),UPDATE(email) ON TABLE public.employees TO authenticated;

GRANT INSERT(phone),UPDATE(phone) ON TABLE public.employees TO authenticated;

GRANT INSERT(notes),UPDATE(notes) ON TABLE public.employees TO authenticated;

GRANT UPDATE(status) ON TABLE public.employees TO authenticated;

GRANT INSERT(start_date),UPDATE(start_date) ON TABLE public.employees TO authenticated;

REVOKE ALL ON FUNCTION private.is_on_project_today(p_employee public.employees) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_only_busy(p_profile_id uuid, p_sharing public.sharing_level, p_as_busy boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_only_busy(p_profile_id uuid, p_sharing public.sharing_level, p_as_busy boolean) TO authenticated;

REVOKE ALL ON FUNCTION private.is_own_record(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_own_record(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.is_shared(p_profile_id uuid, p_kind text, p_sharing public.sharing_level, p_shared_with uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_shared(p_profile_id uuid, p_kind text, p_sharing public.sharing_level, p_shared_with uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION private.is_shared_with_me(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_shared_with_me(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.is_super_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_super_admin() TO authenticated;

REVOKE ALL ON FUNCTION private.is_time_locked(p_ended_at timestamp with time zone, p_unlocked_until timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_time_locked(p_ended_at timestamp with time zone, p_unlocked_until timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION private.is_unread(p_kind text, p_id uuid, p_since timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_working(p_employee public.employees) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.keep_started_meetings() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.knowledge_audience(p public.knowledge_pages) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.knowledge_confirmed(p public.knowledge_pages, p_profile_id uuid) FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.knowledge_drafts TO service_role;
GRANT SELECT ON TABLE public.knowledge_drafts TO authenticated;

REVOKE ALL ON FUNCTION private.knowledge_draft_json(d public.knowledge_drafts) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.knowledge_image_scope(p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION private.knowledge_image_scope(p_name text) TO authenticated;

REVOKE ALL ON FUNCTION private.knowledge_page_json(p public.knowledge_pages) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.last_change(p_kind text, p_id uuid, p_me uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.leads_now(p_profile_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.like_text(p_search text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.limit_labels() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.limit_repositories() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.link_to_schedule() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.local_text(p_at timestamp with time zone, p_zone text) FROM PUBLIC;
GRANT ALL ON FUNCTION private.local_text(p_at timestamp with time zone, p_zone text) TO authenticated;

REVOKE ALL ON FUNCTION private.lock_blocker(p_blocker_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.lock_feedback(p_feedback_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.lock_knowledge_page(p_page_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.lock_my_time() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.lock_work_item(p_item_id uuid) FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.meetings TO service_role;
GRANT SELECT,DELETE ON TABLE public.meetings TO authenticated;

GRANT INSERT(project_id) ON TABLE public.meetings TO authenticated;

GRANT INSERT(meeting_date),UPDATE(meeting_date) ON TABLE public.meetings TO authenticated;

GRANT INSERT(start_time),UPDATE(start_time) ON TABLE public.meetings TO authenticated;

GRANT INSERT(name),UPDATE(name) ON TABLE public.meetings TO authenticated;

GRANT UPDATE(notes) ON TABLE public.meetings TO authenticated;

GRANT INSERT(status),UPDATE(status) ON TABLE public.meetings TO authenticated;

GRANT INSERT(cancel_reason),UPDATE(cancel_reason) ON TABLE public.meetings TO authenticated;

GRANT UPDATE(finished_at) ON TABLE public.meetings TO authenticated;

REVOKE ALL ON FUNCTION private.meeting_details(public.meetings) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.meeting_name(p_date date, p_time time without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION private.meeting_name(p_date date, p_time time without time zone) TO authenticated;

REVOKE ALL ON FUNCTION private.meeting_register(p_project_id uuid, p_employee_id uuid, p_limit integer) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.meetings_today(p_project_id uuid, p_today date) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.member_level(p_profile_id uuid, p_project_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.minutes_by_day(p_started_at timestamp with time zone, p_ended_at timestamp with time zone, p_zone text) FROM PUBLIC;
GRANT ALL ON FUNCTION private.minutes_by_day(p_started_at timestamp with time zone, p_ended_at timestamp with time zone, p_zone text) TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.attention_settings TO service_role;
GRANT SELECT ON TABLE public.attention_settings TO authenticated;

REVOKE ALL ON FUNCTION private.my_attention_settings() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.my_employee_id() FROM PUBLIC;
GRANT ALL ON FUNCTION private.my_employee_id() TO authenticated;

REVOKE ALL ON FUNCTION private.my_github_id() FROM PUBLIC;
GRANT ALL ON FUNCTION private.my_github_id() TO authenticated;

REVOKE ALL ON FUNCTION private.my_project_id() FROM PUBLIC;
GRANT ALL ON FUNCTION private.my_project_id() TO authenticated;

REVOKE ALL ON FUNCTION private.my_running_entry() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.my_weeks() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.my_zone() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.new_work_item(p_project_id uuid, p_title text, p_details text, p_assignee_id uuid, p_due_on date, p_blocker_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.next_meeting(p_project_id uuid, p_today date) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.on_auth_identity_change() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.on_auth_user_change() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.on_employee_change() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.on_file_change() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.org_today() FROM PUBLIC;
GRANT ALL ON FUNCTION private.org_today() TO authenticated;

REVOKE ALL ON FUNCTION private.pause_schedule() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.people_projects() FROM PUBLIC;
GRANT ALL ON FUNCTION private.people_projects() TO authenticated;

REVOKE ALL ON FUNCTION private.person_name(p_profile_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.person_name(p_profile_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.prepare_attendance() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.prepare_employee() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.prepare_to_do() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.project_day_start(p_project_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.project_level(p_profile_id uuid, p_project_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.project_today(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.project_today(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.publishes_knowledge(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.publishes_knowledge(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.readable_repositories() FROM PUBLIC;
GRANT ALL ON FUNCTION private.readable_repositories() TO authenticated;

REVOKE ALL ON FUNCTION private.reads_knowledge(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.reads_knowledge(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.records_of(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.records_of(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.remove_access() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.remove_guest_access() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.remove_lead_level() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.report_period(p_period text, p_from date, p_to date, p_today date, p_start_date date, OUT from_date date, OUT to_date date) FROM PUBLIC;
GRANT ALL ON FUNCTION private.report_period(p_period text, p_from date, p_to date, p_today date, p_start_date date, OUT from_date date, OUT to_date date) TO authenticated;

REVOKE ALL ON FUNCTION private.report_weeks(p_project_id uuid, p_employee_id uuid, p_now timestamp with time zone) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.return_work_items(p_profile_id uuid, p_last_day date) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.review_requests_left(p_employee_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.save_invite_access(p_invite_id uuid, p_access jsonb) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.save_leaver_note(p_employee_id uuid, p_profile_id uuid, p_note text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.schedule_days(p_project_id uuid, p_from date, p_to date, p_today date) FROM PUBLIC;
GRANT ALL ON FUNCTION private.schedule_days(p_project_id uuid, p_from date, p_to date, p_today date) TO authenticated;

REVOKE ALL ON FUNCTION private.scheduled_dates(p_project_id uuid, p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION private.scheduled_dates(p_project_id uuid, p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION private.sees_knowledge_page(p_page_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.sees_knowledge_page(p_page_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.sees_projects() FROM PUBLIC;
GRANT ALL ON FUNCTION private.sees_projects() TO authenticated;

REVOKE ALL ON FUNCTION private.set_schedule(p_project_id uuid, p_weekdays smallint[], p_start_time time without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION private.set_schedule(p_project_id uuid, p_weekdays smallint[], p_start_time time without time zone) TO authenticated;

REVOKE ALL ON FUNCTION private.start_weekly_reports() FROM PUBLIC;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.review_requests TO service_role;

GRANT SELECT(id) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(project_id) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(pull_request_id) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(requester_id) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(reviewer_id) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(requested_at) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(email_status) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(cancelled_at) ON TABLE public.review_requests TO authenticated;

GRANT SELECT(source) ON TABLE public.review_requests TO authenticated;

REVOKE ALL ON FUNCTION private.still_waiting(p_request public.review_requests) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.super_admin_email() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.sync_earlier_records() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.sync_employee_link(p_profile_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.this_minute() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.timeline_items(p_from date, p_to date, p_kinds text[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.touch_file() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.use_manager_invite(p_profile_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.viewable_projects() FROM PUBLIC;
GRANT ALL ON FUNCTION private.viewable_projects() TO authenticated;

REVOKE ALL ON FUNCTION private.viewable_repositories() FROM PUBLIC;
GRANT ALL ON FUNCTION private.viewable_repositories() TO authenticated;

REVOKE ALL ON FUNCTION private.waiting_requests(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.waiting_requests(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.was_active_on(p_start_date date, p_archived_at timestamp with time zone, p_date date, p_timezone text) FROM PUBLIC;
GRANT ALL ON FUNCTION private.was_active_on(p_start_date date, p_archived_at timestamp with time zone, p_date date, p_timezone text) TO authenticated;

REVOKE ALL ON FUNCTION private.week_of(p_date date) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.work_event(p_item_id uuid, p_kind text, p_state text, p_assignee uuid, p_note text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.work_item_json(p_item public.work_items) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.works_on(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.works_on(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.write_audit(p_action text, p_entity text, p_entity_id uuid, p_related_id uuid, p_before jsonb, p_after jsonb) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.zone_of(p_profile_id uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.accept_knowledge_answer(p_answer_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.accept_knowledge_answer(p_answer_id uuid) TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.profiles TO service_role;
GRANT SELECT ON TABLE public.profiles TO authenticated;

REVOKE ALL ON FUNCTION public.access_ended_on(p public.profiles) FROM PUBLIC;
GRANT ALL ON FUNCTION public.access_ended_on(p public.profiles) TO authenticated;

REVOKE ALL ON FUNCTION public.add_work_update(p_item_id uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_work_update(p_item_id uuid, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.answer_forgotten_clock(p_stopped timestamp without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.answer_forgotten_clock(p_stopped timestamp without time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.answer_knowledge_question(p_question_id uuid, p_body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.answer_knowledge_question(p_question_id uuid, p_body text) TO authenticated;

REVOKE ALL ON FUNCTION public.app_emails(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.app_emails(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.approve_employee_request(p_profile_id uuid, p_full_name text, p_project_id uuid, p_employee_id text, p_start_date date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.approve_employee_request(p_profile_id uuid, p_full_name text, p_project_id uuid, p_employee_id text, p_start_date date) TO authenticated;

REVOKE ALL ON FUNCTION public.ask_knowledge_question(p_page_id uuid, p_body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ask_knowledge_question(p_page_id uuid, p_body text) TO authenticated;

REVOKE ALL ON FUNCTION public.assignable_people(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assignable_people(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.attendance_report(p_project_id uuid, p_period text, p_from date, p_to date, p_employee_id uuid, p_include_notes boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.attendance_report(p_project_id uuid, p_period text, p_from date, p_to date, p_employee_id uuid, p_include_notes boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.attention_panel_opened() FROM PUBLIC;
GRANT ALL ON FUNCTION public.attention_panel_opened() TO authenticated;

REVOKE ALL ON FUNCTION public.begin_activity(p_report_id uuid, p_retry boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.begin_activity(p_report_id uuid, p_retry boolean) TO service_role;

REVOKE ALL ON FUNCTION public.begin_pull_refresh(p_repo text, p_by_button boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.begin_pull_refresh(p_repo text, p_by_button boolean) TO service_role;

REVOKE ALL ON FUNCTION public.begin_pull_sync(p_repo text, p_force boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.begin_pull_sync(p_repo text, p_force boolean) TO service_role;

REVOKE ALL ON FUNCTION public.begin_team_email(p_sender_id uuid, p_project_id uuid, p_subject text, p_employee_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.begin_team_email(p_sender_id uuid, p_project_id uuid, p_subject text, p_employee_ids uuid[]) TO service_role;

REVOKE ALL ON FUNCTION public.blocker(p_blocker_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.blocker(p_blocker_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.calendar_feed(p_token text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.calendar_feed(p_token text) TO service_role;

REVOKE ALL ON FUNCTION public.calendar_link() FROM PUBLIC;
GRANT ALL ON FUNCTION public.calendar_link() TO authenticated;

REVOKE ALL ON FUNCTION public.can_delete_employee(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.can_delete_employee(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_work_item(p_item_id uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_work_item(p_item_id uuid, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.catch_up(p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.catch_up(p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.change_manager_invite(p_invite_id uuid, p_access jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.change_manager_invite(p_invite_id uuid, p_access jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.claim_email(p_report_id uuid, p_now timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_email(p_report_id uuid, p_now timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.claim_feedback_email(p_feedback_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_feedback_email(p_feedback_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.claim_github_reminders(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_github_reminders(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.claim_knowledge_emails(p_page_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_knowledge_emails(p_page_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.claim_request_notification() FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_request_notification() TO authenticated;

REVOKE ALL ON FUNCTION public.claim_sign_in_email(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_sign_in_email(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.clock_in(p_project_id uuid, p_label_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.clock_in(p_project_id uuid, p_label_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.clock_out() FROM PUBLIC;
GRANT ALL ON FUNCTION public.clock_out() TO authenticated;

REVOKE ALL ON FUNCTION public.confirm_knowledge_page(p_page_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.confirm_knowledge_page(p_page_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.connect_github(p_profile_id uuid, p_github_user_id bigint, p_login text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.connect_github(p_profile_id uuid, p_github_user_id bigint, p_login text) TO service_role;

REVOKE ALL ON FUNCTION public.create_knowledge_page(p_section_id uuid, p_project_id uuid, p_title text, p_body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_knowledge_page(p_section_id uuid, p_project_id uuid, p_title text, p_body text) TO authenticated;

REVOKE ALL ON FUNCTION public.create_work_item(p_project_id uuid, p_title text, p_details text, p_assignee_id uuid, p_due_on date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_work_item(p_project_id uuid, p_title text, p_details text, p_assignee_id uuid, p_due_on date) TO authenticated;

REVOKE ALL ON FUNCTION public.decide_access(p_profile_id uuid, p_decision public.access_decision) FROM PUBLIC;
GRANT ALL ON FUNCTION public.decide_access(p_profile_id uuid, p_decision public.access_decision) TO authenticated;

REVOKE ALL ON FUNCTION public.delete_time(p_entry_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_time(p_entry_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.digest_content(p_project_id uuid, p_week_start date, p_now timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.digest_content(p_project_id uuid, p_week_start date, p_now timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.disconnect_github(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.disconnect_github(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.dismiss_tip(p_tip text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.dismiss_tip(p_tip text) TO authenticated;

REVOKE ALL ON FUNCTION public.edit_knowledge_page(p_page_id uuid, p_title text, p_body text, p_change text, p_note text, p_base integer, p_answer uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.edit_knowledge_page(p_page_id uuid, p_title text, p_body text, p_change text, p_note text, p_base integer, p_answer uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.email_list(p_conversation_id uuid, p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.email_list(p_conversation_id uuid, p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.email_review_requests(p_profile_id uuid, p_request_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.email_review_requests(p_profile_id uuid, p_request_ids uuid[]) TO service_role;

REVOKE ALL ON FUNCTION public.emails_left_today() FROM PUBLIC;
GRANT ALL ON FUNCTION public.emails_left_today() TO authenticated;

REVOKE ALL ON FUNCTION public.employee_github(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.employee_github(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.employee_sign_in(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.employee_sign_in(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.end_break(p_project_id uuid, p_label_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.end_break(p_project_id uuid, p_label_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.erase_former_employee(p_employee_id uuid, p_confirm text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.erase_former_employee(p_employee_id uuid, p_confirm text) TO authenticated;

REVOKE ALL ON FUNCTION public.escalate_work_items(p_email boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.escalate_work_items(p_email boolean) TO service_role;

REVOKE ALL ON FUNCTION public.feedback_badges() FROM PUBLIC;
GRANT ALL ON FUNCTION public.feedback_badges() TO authenticated;

REVOKE ALL ON FUNCTION public.feedback_inbox(p_kind text, p_status text, p_impact text, p_sender uuid, p_from date, p_to date, p_search text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.feedback_inbox(p_kind text, p_status text, p_impact text, p_sender uuid, p_from date, p_to date, p_search text) TO authenticated;

REVOKE ALL ON FUNCTION public.feedback_owner_name() FROM PUBLIC;
GRANT ALL ON FUNCTION public.feedback_owner_name() TO authenticated;

REVOKE ALL ON FUNCTION public.feedback_senders() FROM PUBLIC;
GRANT ALL ON FUNCTION public.feedback_senders() TO authenticated;

REVOKE ALL ON FUNCTION public.finish_leavers() FROM PUBLIC;
GRANT ALL ON FUNCTION public.finish_leavers() TO service_role;

REVOKE ALL ON FUNCTION public.former_employees(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.former_employees(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.github_accounts_linked(p_project_id uuid, p_ids bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.github_accounts_linked(p_project_id uuid, p_ids bigint[]) TO authenticated;

REVOKE ALL ON FUNCTION public.github_not_connected(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.github_not_connected(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.hide_todo(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.hide_todo(p_key text) TO authenticated;

REVOKE ALL ON FUNCTION public.hold_email(p_recipient_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.hold_email(p_recipient_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.invite_manager(p_email text, p_full_name text, p_access jsonb, p_confirm boolean, p_email_them boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.invite_manager(p_email text, p_full_name text, p_access jsonb, p_confirm boolean, p_email_them boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_draft(p_draft_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_draft(p_draft_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_history(p_page_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_history(p_page_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_home(p_search text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_home(p_search text) TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_page(p_page_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_page(p_page_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_readers(p_page_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_readers(p_page_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_scopes() FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_scopes() TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_to_review() FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_to_review() TO authenticated;

REVOKE ALL ON FUNCTION public.knowledge_version(p_page_id uuid, p_number integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.knowledge_version(p_page_id uuid, p_number integer) TO authenticated;

REVOKE ALL ON FUNCTION public.leaver_summary(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.leaver_summary(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.leaver_work(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.leaver_work(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.log_sent_email(p_from text, p_to text[], p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_received_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_sent_email(p_from text, p_to text[], p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_received_id text) TO service_role;

REVOKE ALL ON FUNCTION public.make_admin(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.make_admin(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.make_employee(p_profile_id uuid, p_project_id uuid, p_full_name text, p_employee_id text, p_start_date date, p_level public.access_level) FROM PUBLIC;
GRANT ALL ON FUNCTION public.make_employee(p_profile_id uuid, p_project_id uuid, p_full_name text, p_employee_id text, p_start_date date, p_level public.access_level) TO authenticated;

REVOKE ALL ON FUNCTION public.manage_all_projects(p_profile_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.manage_all_projects(p_profile_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_as_left(p_employee_id uuid, p_last_day date, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_as_left(p_employee_id uuid, p_last_day date, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_caught_up() FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_caught_up() TO authenticated;

REVOKE ALL ON FUNCTION public.mark_everyone_attended(p_meeting_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_everyone_attended(p_meeting_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_manager_as_left(p_profile_id uuid, p_last_day date, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_manager_as_left(p_profile_id uuid, p_last_day date, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_read(p_kind text, p_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_read(p_kind text, p_ids uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.meeting_checklist(p_meeting_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.meeting_checklist(p_meeting_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.morning_summaries(p_github boolean, p_now timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.morning_summaries(p_github boolean, p_now timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.move_employee(p_employee_id uuid, p_project_id uuid, p_date date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.move_employee(p_employee_id uuid, p_project_id uuid, p_date date) TO authenticated;

REVOKE ALL ON FUNCTION public.move_knowledge_page(p_page_id uuid, p_step integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.move_knowledge_page(p_page_id uuid, p_step integer) TO authenticated;

REVOKE ALL ON FUNCTION public.move_knowledge_section(p_section_id uuid, p_step integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.move_knowledge_section(p_section_id uuid, p_step integer) TO authenticated;

REVOKE ALL ON FUNCTION public.my_account() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_account() TO authenticated;

REVOKE ALL ON FUNCTION public.my_attendance(p_period text, p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_attendance(p_period text, p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.my_attention(p_github boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_attention(p_github boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.my_clock() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_clock() TO authenticated;

REVOKE ALL ON FUNCTION public.my_feedback() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_feedback() TO authenticated;

REVOKE ALL ON FUNCTION public.my_github() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_github() TO authenticated;

REVOKE ALL ON FUNCTION public.my_knowledge_drafts() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_knowledge_drafts() TO authenticated;

REVOKE ALL ON FUNCTION public.my_project() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_project() TO authenticated;

REVOKE ALL ON FUNCTION public.my_records() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_records() TO authenticated;

REVOKE ALL ON FUNCTION public.my_register() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_register() TO authenticated;

REVOKE ALL ON FUNCTION public.my_report_weeks() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_report_weeks() TO authenticated;

REVOKE ALL ON FUNCTION public.my_review_options() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_review_options() TO authenticated;

REVOKE ALL ON FUNCTION public.my_reviews() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_reviews() TO authenticated;

REVOKE ALL ON FUNCTION public.my_time(p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_time(p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.my_to_dos() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_to_dos() TO authenticated;

REVOKE ALL ON FUNCTION public.my_waiting_review_requests() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_waiting_review_requests() TO authenticated;

REVOKE ALL ON FUNCTION public.my_work() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_work() TO authenticated;

REVOKE ALL ON FUNCTION public.my_work_projects() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_work_projects() TO authenticated;

REVOKE ALL ON FUNCTION public.new_calendar_link() FROM PUBLIC;
GRANT ALL ON FUNCTION public.new_calendar_link() TO authenticated;

REVOKE ALL ON FUNCTION public.open_feedback(p_feedback_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.open_feedback(p_feedback_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.own_project(p public.profiles) FROM PUBLIC;
GRANT ALL ON FUNCTION public.own_project(p public.profiles) TO authenticated;

REVOKE ALL ON FUNCTION public.people_to_share_with() FROM PUBLIC;
GRANT ALL ON FUNCTION public.people_to_share_with() TO authenticated;

REVOKE ALL ON FUNCTION public.project_conversations(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_conversations(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.project_file_list(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_file_list(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.project_meetings(p_project_id uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_meetings(p_project_id uuid, p_limit integer) TO authenticated;

REVOKE ALL ON FUNCTION public.project_people(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_people(p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.project_pull_requests(p_project_id uuid, p_period text, p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_pull_requests(p_project_id uuid, p_period text, p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.project_register(p_project_id uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_register(p_project_id uuid, p_limit integer) TO authenticated;

REVOKE ALL ON FUNCTION public.project_reviews(p_project_id uuid, p_period text, p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_reviews(p_project_id uuid, p_period text, p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.project_work(p_project_id uuid, p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.project_work(p_project_id uuid, p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.projects_overview(p_archived boolean, p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.projects_overview(p_archived boolean, p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.projects_to_join() FROM PUBLIC;
GRANT ALL ON FUNCTION public.projects_to_join() TO authenticated;

REVOKE ALL ON FUNCTION public.queue_report_emails(p_now timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.queue_report_emails(p_now timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.queue_submission_emails(p_report_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.queue_submission_emails(p_report_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.raise_blocker(p_project_id uuid, p_what text, p_why text, p_unblocker_id uuid, p_item_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.raise_blocker(p_project_id uuid, p_what text, p_why text, p_unblocker_id uuid, p_item_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.reassign_work_item(p_item_id uuid, p_assignee_id uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reassign_work_item(p_item_id uuid, p_assignee_id uuid, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.receive_answer(p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_problem text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.receive_answer(p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_problem text) TO service_role;

REVOKE ALL ON FUNCTION public.receive_reply(p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.receive_reply(p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text) TO service_role;

REVOKE ALL ON FUNCTION public.record_delivery(p_recipient_id uuid, p_status text, p_resend_id text, p_message_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.record_delivery(p_recipient_id uuid, p_status text, p_resend_id text, p_message_id text) TO service_role;

REVOKE ALL ON FUNCTION public.reject_employee_request(p_profile_id uuid, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reject_employee_request(p_profile_id uuid, p_reason text) TO authenticated;

REVOKE ALL ON FUNCTION public.release_held_email() FROM PUBLIC;
GRANT ALL ON FUNCTION public.release_held_email() TO service_role;

REVOKE ALL ON FUNCTION public.renew_manager_invite(p_invite_id uuid, p_email_them boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.renew_manager_invite(p_invite_id uuid, p_email_them boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.reopen_blocker(p_blocker_id uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reopen_blocker(p_blocker_id uuid, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.reopen_report(p_report_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reopen_report(p_report_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.reply_address_owner(p_token text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reply_address_owner(p_token text) TO service_role;

REVOKE ALL ON FUNCTION public.reply_feedback(p_feedback_id uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reply_feedback(p_feedback_id uuid, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.report_minutes(p_employee_id uuid, p_week date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.report_minutes(p_employee_id uuid, p_week date) TO authenticated;

REVOKE ALL ON FUNCTION public.repositories_to_sync() FROM PUBLIC;
GRANT ALL ON FUNCTION public.repositories_to_sync() TO service_role;

REVOKE ALL ON FUNCTION public.request_review(p_pull_request_id uuid, p_reviewer_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_review(p_pull_request_id uuid, p_reviewer_ids uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_blocker(p_blocker_id uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolve_blocker(p_blocker_id uuid, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.restore_knowledge_version(p_page_id uuid, p_number integer, p_change text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.restore_knowledge_version(p_page_id uuid, p_number integer, p_change text) TO authenticated;

REVOKE ALL ON FUNCTION public.restore_leaver(p_employee_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.restore_leaver(p_employee_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.restore_manager(p_profile_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.restore_manager(p_profile_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.review_knowledge_draft(p_draft_id uuid, p_decision text, p_note text, p_change text, p_anyway boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_knowledge_draft(p_draft_id uuid, p_decision text, p_note text, p_change text, p_anyway boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_manager_invite(p_invite_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.revoke_manager_invite(p_invite_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.save_attention_settings(p_show_tips boolean, p_morning_email boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_attention_settings(p_show_tips boolean, p_morning_email boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.save_event(p_title text, p_all_day boolean, p_start timestamp without time zone, p_end timestamp without time zone, p_id uuid, p_project_id uuid, p_location text, p_notes text, p_sharing public.sharing_level, p_people uuid[], p_as_busy boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_event(p_title text, p_all_day boolean, p_start timestamp without time zone, p_end timestamp without time zone, p_id uuid, p_project_id uuid, p_location text, p_notes text, p_sharing public.sharing_level, p_people uuid[], p_as_busy boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.save_knowledge_draft(p_draft_id uuid, p_page_id uuid, p_section_id uuid, p_project_id uuid, p_title text, p_body text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_knowledge_draft(p_draft_id uuid, p_page_id uuid, p_section_id uuid, p_project_id uuid, p_title text, p_body text, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.save_knowledge_section(p_section_id uuid, p_title text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_knowledge_section(p_section_id uuid, p_title text) TO authenticated;

REVOKE ALL ON FUNCTION public.save_meeting_notes(p_meeting_id uuid, p_notes text, p_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_meeting_notes(p_meeting_id uuid, p_notes text, p_version integer) TO authenticated;

REVOKE ALL ON FUNCTION public.save_my_report(p_week_start date, p_done text, p_next_steps text, p_blockers text, p_submit boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_my_report(p_week_start date, p_done text, p_next_steps text, p_blockers text, p_submit boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.save_project(p_name text, p_timezone text, p_threshold integer, p_weekdays smallint[], p_start_time time without time zone, p_description text, p_start_date date, p_id uuid, p_weekly_reports boolean, p_report_due_weekday smallint, p_share_reports boolean, p_remind_day_before boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_project(p_name text, p_timezone text, p_threshold integer, p_weekdays smallint[], p_start_time time without time zone, p_description text, p_start_date date, p_id uuid, p_weekly_reports boolean, p_report_due_weekday smallint, p_share_reports boolean, p_remind_day_before boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.save_pull_requests(p_run uuid, p_pulls jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_pull_requests(p_run uuid, p_pulls jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.save_scheduled_meeting(p_project_id uuid, p_date date, p_cancel_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_scheduled_meeting(p_project_id uuid, p_date date, p_cancel_reason text) TO authenticated;

REVOKE ALL ON FUNCTION public.save_time(p_entries jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_time(p_entries jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.send_feedback(p_kind text, p_title text, p_details text, p_impact text, p_page text, p_app_version text, p_time_zone text, p_browser text, p_screenshot text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.send_feedback(p_kind text, p_title text, p_details text, p_impact text, p_page text, p_app_version text, p_time_zone text, p_browser text, p_screenshot text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_attended(p_meeting_id uuid, p_employee_id uuid, p_attended boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_attended(p_meeting_id uuid, p_employee_id uuid, p_attended boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.set_clock_note(p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_clock_note(p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_feedback_status(p_feedback_id uuid, p_status text, p_reason text, p_fixed_in text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_feedback_status(p_feedback_id uuid, p_status text, p_reason text, p_fixed_in text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_knowledge_page_archived(p_page_id uuid, p_archived boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_knowledge_page_archived(p_page_id uuid, p_archived boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.set_knowledge_required(p_page_id uuid, p_required text, p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_knowledge_required(p_page_id uuid, p_required text, p_project_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.set_knowledge_section_archived(p_section_id uuid, p_archived boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_knowledge_section_archived(p_section_id uuid, p_archived boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.set_my_name(p_full_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_my_name(p_full_name text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_project_access(p_profile_id uuid, p_project_id uuid, p_level public.access_level) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_project_access(p_profile_id uuid, p_project_id uuid, p_level public.access_level) TO authenticated;

REVOKE ALL ON FUNCTION public.set_retention(p_years integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_retention(p_years integer) TO authenticated;

REVOKE ALL ON FUNCTION public.set_work_due_days(p_project_id uuid, p_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_work_due_days(p_project_id uuid, p_days integer) TO authenticated;

REVOKE ALL ON FUNCTION public.set_work_state(p_item_id uuid, p_state text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_work_state(p_item_id uuid, p_state text, p_note text) TO authenticated;

REVOKE ALL ON FUNCTION public.share_time(p_entry_id uuid, p_sharing public.sharing_level, p_people uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.share_time(p_entry_id uuid, p_sharing public.sharing_level, p_people uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.shared_time(p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.shared_time(p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.shared_to_dos() FROM PUBLIC;
GRANT ALL ON FUNCTION public.shared_to_dos() TO authenticated;

REVOKE ALL ON FUNCTION public.signed_in(p public.employees) FROM PUBLIC;
GRANT ALL ON FUNCTION public.signed_in(p public.employees) TO authenticated;

REVOKE ALL ON FUNCTION public.start_break() FROM PUBLIC;
GRANT ALL ON FUNCTION public.start_break() TO authenticated;

REVOKE ALL ON FUNCTION public.stop_calendar_link() FROM PUBLIC;
GRANT ALL ON FUNCTION public.stop_calendar_link() TO authenticated;

REVOKE ALL ON FUNCTION public.stop_pull_sync(p_run uuid, p_status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.stop_pull_sync(p_run uuid, p_status text) TO service_role;

REVOKE ALL ON FUNCTION public.submit_access_request(p_full_name text, p_organisation text, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.submit_access_request(p_full_name text, p_organisation text, p_reason text) TO authenticated;

REVOKE ALL ON FUNCTION public.submit_employee_request(p_full_name text, p_project_id uuid, p_employee_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.submit_employee_request(p_full_name text, p_project_id uuid, p_employee_id text) TO authenticated;

REVOKE ALL ON FUNCTION public.submit_knowledge_draft(p_draft_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.submit_knowledge_draft(p_draft_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.switch_work(p_project_id uuid, p_label_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.switch_work(p_project_id uuid, p_label_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.take_blocker(p_blocker_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.take_blocker(p_blocker_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.team_report_author(p_report_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_report_author(p_report_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.team_reports() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_reports() TO authenticated;

REVOKE ALL ON FUNCTION public.timeline(p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.timeline(p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.today_meetings() FROM PUBLIC;
GRANT ALL ON FUNCTION public.today_meetings() TO authenticated;

REVOKE ALL ON FUNCTION public.unclaim_review_emails(p_request_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unclaim_review_emails(p_request_ids uuid[]) TO service_role;

REVOKE ALL ON FUNCTION public.unread_items(p_kind text, p_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unread_items(p_kind text, p_ids uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.weekly_report_grid(p_project_id uuid, p_period text, p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.weekly_report_grid(p_project_id uuid, p_period text, p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.work_history(p_project_id uuid, p_person uuid, p_state text, p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.work_history(p_project_id uuid, p_person uuid, p_state text, p_from date, p_to date) TO authenticated;

REVOKE ALL ON FUNCTION public.work_item(p_item_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.work_item(p_item_id uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.work_people(p_project_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.work_people(p_project_id uuid) TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.attendance TO service_role;
GRANT SELECT,DELETE ON TABLE public.attendance TO authenticated;

GRANT INSERT(meeting_id) ON TABLE public.attendance TO authenticated;

GRANT INSERT(employee_id) ON TABLE public.attendance TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.audit_log TO service_role;
GRANT SELECT ON TABLE public.audit_log TO authenticated;

GRANT UPDATE ON SEQUENCE public.audit_log_id_seq TO service_role;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.blocker_events TO service_role;
GRANT SELECT ON TABLE public.blocker_events TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.calendar_links TO service_role;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.catch_up_marks TO service_role;
GRANT SELECT ON TABLE public.catch_up_marks TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.dismissed_tips TO service_role;
GRANT SELECT ON TABLE public.dismissed_tips TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.email_conversations TO service_role;
GRANT SELECT ON TABLE public.email_conversations TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.email_recipients TO service_role;

GRANT SELECT(id) ON TABLE public.email_recipients TO authenticated;

GRANT SELECT(email_id) ON TABLE public.email_recipients TO authenticated;

GRANT SELECT(address) ON TABLE public.email_recipients TO authenticated;

GRANT SELECT(employee_id) ON TABLE public.email_recipients TO authenticated;

GRANT SELECT(status) ON TABLE public.email_recipients TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.email_reply_addresses TO service_role;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.email_settings TO service_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.email_settings TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.emails TO service_role;

GRANT SELECT(id) ON TABLE public.emails TO authenticated;

GRANT SELECT(conversation_id) ON TABLE public.emails TO authenticated;

GRANT SELECT(direction) ON TABLE public.emails TO authenticated;

GRANT SELECT(from_address) ON TABLE public.emails TO authenticated;

GRANT SELECT(employee_id) ON TABLE public.emails TO authenticated;

GRANT SELECT(subject) ON TABLE public.emails TO authenticated;

GRANT SELECT(happened_at) ON TABLE public.emails TO authenticated;

GRANT SELECT(attachment_names) ON TABLE public.emails TO authenticated;

GRANT SELECT(problem) ON TABLE public.emails TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.employee_requests TO service_role;
GRANT SELECT ON TABLE public.employee_requests TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.events TO service_role;
GRANT DELETE ON TABLE public.events TO authenticated;

GRANT SELECT(id) ON TABLE public.events TO authenticated;

GRANT SELECT(profile_id) ON TABLE public.events TO authenticated;

GRANT SELECT(title) ON TABLE public.events TO authenticated;

GRANT SELECT(start_at) ON TABLE public.events TO authenticated;

GRANT SELECT(end_at) ON TABLE public.events TO authenticated;

GRANT SELECT(starts_on) ON TABLE public.events TO authenticated;

GRANT SELECT(ends_on) ON TABLE public.events TO authenticated;

GRANT SELECT(project_id) ON TABLE public.events TO authenticated;

GRANT SELECT(location) ON TABLE public.events TO authenticated;

GRANT SELECT(notes) ON TABLE public.events TO authenticated;

GRANT SELECT(created_at) ON TABLE public.events TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.feedback_events TO service_role;
GRANT SELECT ON TABLE public.feedback_events TO authenticated;

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.github_accounts TO service_role;
GRANT SELECT ON TABLE public.github_accounts TO authenticated;

GRANT UPDATE(login) ON TABLE public.github_accounts TO service_role;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.hidden_todos TO service_role;
GRANT SELECT ON TABLE public.hidden_todos TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.knowledge_answers TO service_role;
GRANT SELECT ON TABLE public.knowledge_answers TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.knowledge_confirmations TO service_role;
GRANT SELECT ON TABLE public.knowledge_confirmations TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.knowledge_questions TO service_role;
GRANT SELECT ON TABLE public.knowledge_questions TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.knowledge_sections TO service_role;
GRANT SELECT ON TABLE public.knowledge_sections TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.knowledge_versions TO service_role;
GRANT SELECT ON TABLE public.knowledge_versions TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.leaver_notes TO service_role;

GRANT SELECT(id) ON TABLE public.leaver_notes TO authenticated;

GRANT SELECT(employee_id) ON TABLE public.leaver_notes TO authenticated;

GRANT SELECT(profile_id) ON TABLE public.leaver_notes TO authenticated;

GRANT SELECT(note) ON TABLE public.leaver_notes TO authenticated;

GRANT SELECT(created_at) ON TABLE public.leaver_notes TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.manager_invite_access TO service_role;
GRANT SELECT ON TABLE public.manager_invite_access TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.pr_reviews TO service_role;
GRANT SELECT ON TABLE public.pr_reviews TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_access TO service_role;
GRANT SELECT ON TABLE public.project_access TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_repositories TO service_role;
GRANT SELECT,DELETE ON TABLE public.project_repositories TO authenticated;

GRANT INSERT(project_id) ON TABLE public.project_repositories TO authenticated;

GRANT INSERT(full_name) ON TABLE public.project_repositories TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_schedules TO service_role;
GRANT SELECT,DELETE ON TABLE public.project_schedules TO authenticated;

GRANT INSERT(project_id) ON TABLE public.project_schedules TO authenticated;

GRANT INSERT(effective_from) ON TABLE public.project_schedules TO authenticated;

GRANT INSERT(weekdays) ON TABLE public.project_schedules TO authenticated;

GRANT INSERT(start_time) ON TABLE public.project_schedules TO authenticated;

GRANT INSERT(paused) ON TABLE public.project_schedules TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.projects TO service_role;
GRANT SELECT ON TABLE public.projects TO authenticated;

GRANT INSERT(name),UPDATE(name) ON TABLE public.projects TO authenticated;

GRANT INSERT(description),UPDATE(description) ON TABLE public.projects TO authenticated;

GRANT INSERT(timezone),UPDATE(timezone) ON TABLE public.projects TO authenticated;

GRANT INSERT(start_date),UPDATE(start_date) ON TABLE public.projects TO authenticated;

GRANT INSERT(low_attendance_threshold),UPDATE(low_attendance_threshold) ON TABLE public.projects TO authenticated;

GRANT UPDATE(archived) ON TABLE public.projects TO authenticated;

GRANT INSERT(weekly_reports),UPDATE(weekly_reports) ON TABLE public.projects TO authenticated;

GRANT INSERT(report_due_weekday),UPDATE(report_due_weekday) ON TABLE public.projects TO authenticated;

GRANT INSERT(share_reports),UPDATE(share_reports) ON TABLE public.projects TO authenticated;

GRANT INSERT(remind_day_before),UPDATE(remind_day_before) ON TABLE public.projects TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.pull_requests TO service_role;
GRANT SELECT ON TABLE public.pull_requests TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.read_markers TO service_role;
GRANT SELECT ON TABLE public.read_markers TO authenticated;

GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.report_activity TO service_role;
GRANT SELECT ON TABLE public.report_activity TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.repository_syncs TO service_role;

GRANT SELECT(repo) ON TABLE public.repository_syncs TO authenticated;

GRANT SELECT(status) ON TABLE public.repository_syncs TO authenticated;

GRANT SELECT(started_at) ON TABLE public.repository_syncs TO authenticated;

GRANT SELECT(synced_at) ON TABLE public.repository_syncs TO authenticated;

GRANT SELECT(refreshed_at) ON TABLE public.repository_syncs TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.retention_settings TO service_role;

GRANT SELECT(years) ON TABLE public.retention_settings TO authenticated;

GRANT SELECT(updated_at) ON TABLE public.retention_settings TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.sharing_settings TO service_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.sharing_settings TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.time_labels TO service_role;
GRANT SELECT ON TABLE public.time_labels TO authenticated;

GRANT INSERT(name),UPDATE(name) ON TABLE public.time_labels TO authenticated;

GRANT UPDATE(archived) ON TABLE public.time_labels TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.time_settings TO service_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.time_settings TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.to_dos TO service_role;
GRANT DELETE ON TABLE public.to_dos TO authenticated;

GRANT SELECT(id) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(profile_id) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(title),INSERT(title),UPDATE(title) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(notes),INSERT(notes),UPDATE(notes) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(due_on),INSERT(due_on),UPDATE(due_on) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(project_id),INSERT(project_id),UPDATE(project_id) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(done),UPDATE(done) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(done_at) ON TABLE public.to_dos TO authenticated;

GRANT INSERT(sharing),UPDATE(sharing) ON TABLE public.to_dos TO authenticated;

GRANT INSERT(shared_with),UPDATE(shared_with) ON TABLE public.to_dos TO authenticated;

GRANT SELECT(created_at) ON TABLE public.to_dos TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.weekly_reports TO service_role;
GRANT SELECT ON TABLE public.weekly_reports TO authenticated;

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.work_item_events TO service_role;
GRANT SELECT ON TABLE public.work_item_events TO authenticated;

