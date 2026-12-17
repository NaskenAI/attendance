-- Whole email conversations, the pull request list, and the app's own emails.
-- Still details only: there is nowhere here to put what an email said.

-- Answers from Gmail ---------------------------------------------------------------

-- Where an admin answers one person in one conversation. Nobody signed in can read
-- this table: whoever knows an address can write to it.
create table public.email_reply_addresses (
  token text primary key default encode(extensions.gen_random_bytes(16), 'hex'),
  conversation_id uuid not null references public.email_conversations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  unique (conversation_id, profile_id, employee_id)
);
create index email_reply_addresses_profile_idx on public.email_reply_addresses (profile_id);
create index email_reply_addresses_employee_idx on public.email_reply_addresses (employee_id);
alter table public.email_reply_addresses enable row level security;
revoke all on public.email_reply_addresses from anon, authenticated;

alter table public.emails
  -- Why an answer was not sent on. Null for every other email.
  add column problem text check (problem in ('loop', 'sender', 'unproven', 'automatic', 'access', 'person')),
  -- The reply that this one answers.
  add column answers uuid references public.emails (id) on delete set null;
create index emails_answers_idx on public.emails (answers);
grant select (problem) on public.emails to authenticated;

alter table public.email_recipients
  -- The id this person's own copy has in their mailbox.
  add column message_id text,
  -- When an email that was held left. It counts on that day, not on the day it came.
  add column released_at timestamptz,
  drop constraint email_recipients_status_check,
  add constraint email_recipients_status_check
    check (status in ('held', 'refused', 'sending', 'sent', 'delivered', 'bounced', 'complaint', 'failed'));
create index email_recipients_held_idx on public.email_recipients (released_at) where status = 'held';

-- What became of the app's own emails, once the email service says so.
alter table public.email_log add column delivery text
  check (delivery in ('sent', 'delivered', 'bounced', 'complaint', 'failed'));
alter table public.profiles add column request_delivery text
  check (request_delivery in ('sent', 'delivered', 'bounced', 'complaint', 'failed'));

-- The same as before, without emails that were held or not sent on.
create or replace function private.emails_used_today(p_now timestamptz default now()) returns integer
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
  )::integer
$$;

-- Emails that are part of a conversation may use the ten that new ones leave free.
create function private.can_send_on() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.emails_used_today() < 100 $$;

-- Who gets the replies. Someone who lost the project gets no more of its email. The super admin does instead.
create function private.conversation_admin(p_conversation_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select case when private.project_level(c.started_by, c.project_id) = 'manage' then c.started_by
    else (select id from public.profiles where role = 'super_admin') end
  from public.email_conversations c where c.id = p_conversation_id
$$;

-- Everything the server needs to send one email on, apart from what it says.
create function private.email_to_send(p_recipient_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- Whose reply address this is: the team member's, the admin's, or nobody's.
create function public.reply_address_owner(p_token text) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.email_recipients where token = p_token) then 'person'
    when exists (select 1 from public.email_reply_addresses where token = p_token) then 'admin' end
$$;

-- The same as before, with an address for the admin to answer to, and held at the daily limit.
create or replace function public.receive_reply(
  p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- Records an admin's answer and says who to send it on to, or null when the address
-- is not one of ours. The server has read who really sent it: p_problem is what it
-- found wrong. An answer that may not be sent on is recorded with the reason.
create function public.receive_answer(
  p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text,
  p_answers text[], p_problem text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- Whether this admin may still write to this person in this project. Null when they may.
create function private.answer_problem(p_profile_id uuid, p_employee_id uuid, p_project_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when private.project_level(p_profile_id, p_project_id) is distinct from 'manage' then 'access'
    when not exists (select 1 from public.employees e where e.id = p_employee_id and e.project_id = p_project_id
      and e.status = 'active' and e.email is not null) then 'person' end
$$;

-- The next email that was held, marked as being sent, or null when there is none or
-- today's limit is reached. Access is checked again, because it can have changed.
create function public.release_held_email() returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- Puts back one that certainly did not leave.
create function public.hold_email(p_recipient_id uuid) returns void
language sql security definer set search_path = ''
as $$ update public.email_recipients set status = 'held' where id = p_recipient_id and status = 'sending' $$;

-- The same as before. It also keeps the id of each person's copy, and follows the app's own emails.
create or replace function public.record_delivery(
  p_recipient_id uuid, p_status text, p_resend_id text default null, p_message_id text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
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

-- The same as before, with emails that are held, and without counting those as sent.
create or replace function public.project_conversations(p_project_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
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

-- The same as before, with why an answer was not sent on.
create or replace function public.email_list(p_conversation_id uuid default null, p_employee_id uuid default null) returns jsonb
language sql stable set search_path = ''
as $$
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

-- The app's own emails ---------------------------------------------------------------

-- The newest 200 emails the app sent by itself for a project, for people who manage
-- it. An access request belongs to a project only once the person asks to join it.
create function public.app_emails(p_project_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(list) order by list.at desc, list.id), '[]'::jsonb) from (
    select l.id, l.kind::text as kind, l.recipient as address, coalesce(e.full_name, p.full_name) as name,
      coalesce(l.sent_at, l.started_at, l.created_at) as at,
      case when l.status = 'sent' then coalesce(l.delivery, 'sent') else l.status::text end as status
    from public.email_log l left join public.employees e on e.id = l.employee_id left join public.profiles p on p.id = l.profile_id
    where l.project_id = p_project_id and l.status <> 'skipped'
    union all
    select q.id, 'review', coalesce(e.email, ''), e.full_name, q.requested_at, q.email_status
    from public.review_requests q join public.employees e on e.id = q.reviewer_id where q.project_id = p_project_id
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

-- Pull requests ----------------------------------------------------------------------

-- Every pull request that something happened to in the period, newest activity first,
-- for anyone who can view the project. Null for anyone else. GitHub accounts come
-- with their number, and the page matches them to people.
create function public.project_pull_requests(p_project_id uuid, p_period text, p_from date default null, p_to date default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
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
        coalesce(jsonb_agg(jsonb_build_object('employee_id', reviewer_id, 'requested_at', requested_at, 'email_status', email_status)
          order by requested_at) filter (where place = 1), '[]'::jsonb) as requests
      from (
        select x.*, row_number() over (partition by x.reviewer_id order by x.requested_at desc) as place
        from public.review_requests x where x.pull_request_id = p.id and x.project_id = range.id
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
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'archived', e.status = 'archived', 'github_id', g.github_user_id))
      from public.employees e left join public.github_accounts g on g.employee_id = e.id where e.project_id = range.id), '[]'::jsonb),
    'pulls', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url,
        'author_id', p.author_id, 'author_login', p.author_login, 'state', p.state, 'draft', p.draft, 'created_at', p.created_at,
        'merged_at', p.merged_at, 'merged_by_id', p.merged_by_id, 'merged_by_login', p.merged_by_login,
        'merged_in_period', coalesce(p.merged_at >= range.starts and p.merged_at < range.ends, false),
        'activity_at', m.activity_at, 'reviews', p.reviews, 'requests', p.requests) order by m.activity_at desc, p.id)
      from pulls p join moments m on m.id = p.id where m.in_period), '[]'::jsonb))
  from range
$$;

-- Anyone who can view a project can see how fresh its copy is.
create function private.viewable_repositories() returns setof text
language sql stable security definer set search_path = ''
as $$ select lower(full_name) from public.project_repositories where project_id in (select private.viewable_projects()) $$;
create policy "viewers read syncs" on public.repository_syncs for select to authenticated
  using (repo in (select private.viewable_repositories()));

-- When someone last pressed Refresh.
alter table public.repository_syncs add column refreshed_at timestamptz;
grant select (refreshed_at) on public.repository_syncs to authenticated;

-- Starts a sync that someone is waiting for, sooner than begin_pull_sync would. The
-- Refresh button works once in 10 minutes for each repository. Opening the request
-- page works again after 30 seconds. Null when it is too soon, or one is running.
create function public.begin_pull_refresh(p_repo text, p_by_button boolean) returns jsonb
language sql security definer set search_path = ''
as $$
  insert into public.repository_syncs as s (repo, refreshed_at) values (lower(p_repo), case when p_by_button then now() end)
  on conflict (repo) do update set status = 'syncing', run = gen_random_uuid(), started_at = now(),
      refreshed_at = case when p_by_button then now() else s.refreshed_at end
    where (s.status <> 'syncing' or s.started_at < now() - interval '2 minutes')
      and case when p_by_button then coalesce(s.refreshed_at < now() - interval '10 minutes', true)
        -- After a failure the page says so and offers Retry, so it does not try by itself.
        else s.started_at < now() - case s.status when 'failed' then interval '15 minutes' else interval '30 seconds' end end
  returning jsonb_build_object('run', run, 'since', coalesce(synced_at - interval '5 minutes', now() - interval '90 days'))
$$;

revoke execute on function
  private.can_send_on(), private.conversation_admin(uuid), private.email_to_send(uuid), private.answer_problem(uuid, uuid, uuid),
  private.viewable_repositories(), public.reply_address_owner(text),
  public.receive_answer(text, text, text, text, text[], text, text[], text), public.release_held_email(), public.hold_email(uuid),
  public.app_emails(uuid), public.project_pull_requests(uuid, text, date, date), public.begin_pull_refresh(text, boolean)
  from public, anon, authenticated;
grant execute on function
  private.viewable_repositories(), public.app_emails(uuid), public.project_pull_requests(uuid, text, date, date)
  to authenticated;
grant execute on function
  public.reply_address_owner(text), public.receive_answer(text, text, text, text, text[], text, text[], text),
  public.release_held_email(), public.hold_email(uuid), public.begin_pull_refresh(text, boolean)
  to service_role;
