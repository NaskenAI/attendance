-- What needs each person's attention: unread items in bold, "Needs your attention" with To do and New for you, tips
-- each person dismissed, their settings, and the morning summary email. Runs after 20270108090000_knowledge.

-- Each person's own settings for this feature.
create table public.attention_settings (
  profile_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  show_tips boolean not null default true,
  morning_email boolean not null default false,
  -- Changes from before this moment are not unread: the feature starts from a clean slate for each person.
  unread_since timestamptz not null default now(),
  -- The sign-in session that already opened the panel by itself.
  panel_session text check (char_length(panel_session) <= 100),
  morning_sent_on date
);
alter table public.attention_settings enable row level security;
revoke all on public.attention_settings from anon, authenticated;
grant select on public.attention_settings to authenticated;
create policy "people read their own attention settings" on public.attention_settings for select to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()));

-- When each person last opened each item.
create table public.read_markers (
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'work_item', 'blocker', 'review_request', 'feedback', 'knowledge_page', 'knowledge_draft', 'weekly_report', 'email_conversation')),
  item_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (profile_id, kind, item_id)
);
alter table public.read_markers enable row level security;
revoke all on public.read_markers from anon, authenticated;
grant select on public.read_markers to authenticated;
create policy "people read their own read markers" on public.read_markers for select to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()));

-- First-visit tips each person dismissed.
create table public.dismissed_tips (
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  tip text not null check (tip ~ '^[a-z][a-z0-9-]{0,39}$'),
  dismissed_at timestamptz not null default now(),
  primary key (profile_id, tip)
);
alter table public.dismissed_tips enable row level security;
revoke all on public.dismissed_tips from anon, authenticated;
grant select on public.dismissed_tips to authenticated;
create policy "people read their own dismissed tips" on public.dismissed_tips for select to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()));

-- To-do entries hidden until a day, such as "work_item:<id>".
create table public.hidden_todos (
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  key text not null check (key ~ '^[a-z_]+:[0-9a-f-]{36}$'),
  until date not null,
  primary key (profile_id, key)
);
alter table public.hidden_todos enable row level security;
revoke all on public.hidden_todos from anon, authenticated;
grant select on public.hidden_todos to authenticated;
create policy "people read their own hidden entries" on public.hidden_todos for select to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()));

-- Lookups the counts use.
create index if not exists work_item_events_item_idx on public.work_item_events (item_id, created_at desc);
create index if not exists blocker_events_blocker_idx on public.blocker_events (blocker_id, created_at desc);
create index if not exists feedback_events_feedback_idx on public.feedback_events (feedback_id, created_at desc);
create index if not exists knowledge_versions_page_idx on public.knowledge_versions (page_id, created_at desc);
create index if not exists emails_conversation_received_idx on public.emails (conversation_id, happened_at desc) where direction = 'received';
create index if not exists work_items_assignee_open_idx on public.work_items (assignee_id) where state in ('open', 'in_progress');
create index if not exists blockers_taken_open_idx on public.blockers (taken_by) where resolved_at is null;

-- A person's own time zone: theirs on My time, else their project's.
create function private.zone_of(p_profile_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select t.timezone from public.time_settings t where t.profile_id = p_profile_id),
    (select p.timezone from public.employees e join public.projects p on p.id = e.project_id
     where e.profile_id = p_profile_id and e.left_on is null order by e.created_at desc limit 1),
    'Asia/Kolkata')
$$;

-- The viewer's settings row, made on first use. Its unread_since starts the clean slate.
create function private.my_attention_settings() returns public.attention_settings
language plpgsql security definer set search_path = ''
as $$
declare
  row public.attention_settings;
begin
  insert into public.attention_settings (profile_id) values (auth.uid()) on conflict (profile_id) do nothing;
  select * into row from public.attention_settings where profile_id = auth.uid();
  return row;
end
$$;

-- Whether the viewer can see an item at all. Unread state is only told about items the viewer can see.
create function private.can_see_item(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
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

-- When someone other than p_me last changed an item. Changes a person makes themselves never make it unread for them.
create function private.last_change(p_kind text, p_id uuid, p_me uuid) returns timestamptz
language sql stable security definer set search_path = ''
as $$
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

-- Whether an item is unread for the viewer: changed by someone else since they last opened it.
create function private.is_unread(p_kind text, p_id uuid, p_since timestamptz) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.last_change(p_kind, p_id, auth.uid()) > greatest(p_since, coalesce((
    select m.read_at from public.read_markers m
    where m.profile_id = auth.uid() and m.kind = p_kind and m.item_id = p_id), '-infinity')), false)
$$;

-- Which of these items are unread for the viewer. Lists ask about the rows they show.
create function public.unread_items(p_kind text, p_ids uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = ''
as $$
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

-- Opening an item, or "Mark all as read" on a list: the viewer's own markers only.
create function public.mark_read(p_kind text, p_ids uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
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

-- "To do": what the viewer hasn't done yet, from the current state. Entries leave only when done.
-- Each entry: key, kind, title, detail, href, at, overdue, days, hideable.
create function private.attention_todo(p_github boolean) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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

-- "New for you": what happened to the viewer since they last looked, cleared by opening it. Newest first.
create function private.attention_news(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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

-- Unread counts for the sidebar, without loading the lists.
create function private.attention_counts(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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

-- Everything the sidebar, the bell, the panel, the tab title and the tips need, in one call per page load.
-- Only ever about the viewer.
create function public.my_attention(p_github boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- The viewer's review requests still waiting for them, so Reviews can show which are new. The review itself is on GitHub.
create function public.my_waiting_review_requests() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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

-- The panel opened by itself in this session; it won't again until the next sign-in.
create function public.attention_panel_opened() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.my_attention_settings();
  update public.attention_settings set panel_session = left(auth.jwt() ->> 'session_id', 100) where profile_id = auth.uid();
end
$$;

-- "Hide until tomorrow" on a To-do entry. Never for overdue entries or required reading.
create function public.hide_todo(p_key text) returns void
language plpgsql security definer set search_path = ''
as $$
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

create function public.dismiss_tip(p_tip text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.dismissed_tips (profile_id, tip) values (auth.uid(), p_tip) on conflict do nothing;
end
$$;

create function public.save_attention_settings(p_show_tips boolean, p_morning_email boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.my_attention_settings();
  update public.attention_settings set show_tips = coalesce(p_show_tips, show_tips), morning_email = coalesce(p_morning_email, morning_email)
  where profile_id = auth.uid();
end
$$;

-- The same daily-limit count as every other email kind. Identical text in every migration that touches it.
create or replace function private.emails_used_today(p_now timestamp with time zone default now()) returns integer
language sql stable security definer set search_path = ''
as $$
  with today as (select date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC' as starts)
  select (
    (select count(*) from public.email_log, today where started_at >= starts)
    + (select count(*) from public.profiles, today where request_notified_at >= starts)
    + (select count(*) from public.email_recipients r join public.emails e on e.id = r.email_id, today
       where coalesce(r.released_at, e.happened_at) >= starts and r.status not in ('failed', 'held', 'refused')
         and (e.direction = 'received' or r.token is not null))
    + (select count(distinct e.received_id) from public.emails e, today where e.happened_at >= starts)
    + (select count(*) from public.review_requests, today where requested_at >= starts and email_status <> 'failed')
    + (select count(*) from public.audit_log, today
       where (action = 'github.reminded' or action like '%.emailed') and created_at >= starts)
  )::integer
$$;
create index if not exists audit_log_emailed_idx on public.audit_log (created_at) where action like '%.emailed';

-- For the daily job: people who asked for a morning summary, whose local time is morning (6 to 11), who haven't had
-- one today, and who have something in To do. Each is claimed before sending, within the daily email limit.
create function public.morning_summaries(p_github boolean default false, p_now timestamptz default now())
returns table (profile_id uuid, email text, name text, todo jsonb)
language plpgsql security definer set search_path = ''
as $$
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

revoke all on function private.zone_of(uuid), private.my_attention_settings(), private.can_see_item(text, uuid),
  private.last_change(text, uuid, uuid), private.is_unread(text, uuid, timestamptz), private.attention_todo(boolean),
  private.attention_news(timestamptz), private.attention_counts(timestamptz) from public, anon;
grant execute on function private.zone_of(uuid), private.my_attention_settings(), private.can_see_item(text, uuid),
  private.last_change(text, uuid, uuid), private.is_unread(text, uuid, timestamptz), private.attention_todo(boolean),
  private.attention_news(timestamptz), private.attention_counts(timestamptz) to authenticated;
revoke all on function public.my_waiting_review_requests(), public.unread_items(text, uuid[]), public.mark_read(text, uuid[]), public.my_attention(boolean),
  public.attention_panel_opened(), public.hide_todo(text), public.dismiss_tip(text), public.save_attention_settings(boolean, boolean),
  public.morning_summaries(boolean, timestamptz) from public, anon;
grant execute on function public.my_waiting_review_requests(), public.unread_items(text, uuid[]), public.mark_read(text, uuid[]), public.my_attention(boolean),
  public.attention_panel_opened(), public.hide_todo(text), public.dismiss_tip(text), public.save_attention_settings(boolean, boolean)
  to authenticated;
grant execute on function public.morning_summaries(boolean, timestamptz) to service_role;
