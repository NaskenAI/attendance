-- Emails to a project's team, and the replies to them. Only details are kept:
-- there is nowhere here to put what an email said or what was attached.

create table public.email_conversations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  started_by uuid references public.profiles (id) on delete set null,
  subject text not null check (char_length(subject) <= 998),
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);
create index email_conversations_project_idx on public.email_conversations (project_id, last_activity_at desc);
create index email_conversations_started_by_idx on public.email_conversations (started_by);

create table public.emails (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.email_conversations (id) on delete cascade,
  direction text not null check (direction in ('sent', 'received')),
  from_address text not null,
  -- Who a received email came from: the person whose reply address was used.
  employee_id uuid references public.employees (id) on delete cascade,
  subject text not null check (char_length(subject) <= 998),
  happened_at timestamptz not null default now(),
  attachment_names text[] not null default '{}',
  -- Set for an email that reached us: a reply, or one an admin copied to the log address.
  received_id text,
  -- The ids mail programs use to tell which email is being answered.
  message_ids text[] not null default '{}'
);
create index emails_conversation_idx on public.emails (conversation_id, happened_at);
create index emails_employee_idx on public.emails (employee_id);
create index emails_received_idx on public.emails (received_id);
create index emails_happened_idx on public.emails (happened_at);

-- One row for each person an email went to. For a reply, that is the admin it was forwarded to.
create table public.email_recipients (
  id uuid primary key default gen_random_uuid(),
  email_id uuid not null references public.emails (id) on delete cascade,
  address text not null,
  employee_id uuid references public.employees (id) on delete cascade,
  -- Makes the reply address, so nobody can read it, not even admins.
  token text unique,
  resend_id text,
  status text not null default 'sending'
    check (status in ('sending', 'sent', 'delivered', 'bounced', 'complaint', 'failed'))
);
create index email_recipients_email_idx on public.email_recipients (email_id);
create index email_recipients_employee_idx on public.email_recipients (employee_id);

alter table public.email_conversations enable row level security;
alter table public.emails enable row level security;
alter table public.email_recipients enable row level security;
revoke all on public.email_conversations, public.emails, public.email_recipients from anon, authenticated;
grant select on public.email_conversations to authenticated;
grant select (id, conversation_id, direction, from_address, employee_id, subject, happened_at, attachment_names)
  on public.emails to authenticated;
grant select (id, email_id, address, employee_id, status) on public.email_recipients to authenticated;

create policy "managers read their projects' conversations" on public.email_conversations for select to authenticated
  using (private.can_manage_project(project_id));
-- These two follow the rule above.
create policy "managers read their projects' emails" on public.emails for select to authenticated
  using (exists (select 1 from public.email_conversations c where c.id = conversation_id));
create policy "managers read their projects' recipients" on public.email_recipients for select to authenticated
  using (exists (select 1 from public.emails e where e.id = email_id));

-- The daily limit --------------------------------------------------------------

-- Everything that counts towards the email service's 100 a day, by its UTC day:
-- each person an email goes to, and each email received.
create function private.emails_used_today(p_now timestamptz default now()) returns integer
language sql stable security definer set search_path = ''
as $$
  with today as (select date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC' as starts)
  select (
    (select count(*) from public.email_log, today where started_at >= starts)
    + (select count(*) from public.profiles, today where request_notified_at >= starts)
    + (select count(*) from public.email_recipients r join public.emails e on e.id = r.email_id, today
       where e.happened_at >= starts and r.status <> 'failed' and (e.direction = 'received' or r.token is not null))
    + (select count(distinct e.received_id) from public.emails e, today where e.happened_at >= starts)
  )::integer
$$;

-- Ten of the 100 are kept for replies and access requests.
create function private.emails_left_today(p_now timestamptz default now()) returns integer
language sql stable security definer set search_path = ''
as $$ select greatest(0, 90 - private.emails_used_today(p_now)) $$;

create function public.emails_left_today() returns integer
language sql stable security definer set search_path = ''
as $$
  select private.emails_left_today()
  where exists (select 1 from public.profiles where id = auth.uid() and role in ('super_admin', 'admin', 'employee'))
$$;

-- The same as before, with one count for every kind of email.
create or replace function public.claim_email(p_report_id uuid default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- For the server only ------------------------------------------------------------

-- Records an email that is about to be sent, and gives each person a reply address.
-- The server says who is asking, after checking their session.
create function public.begin_team_email(p_sender_id uuid, p_project_id uuid, p_subject text, p_employee_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- What became of one email. Events can arrive in any order, and before the answer
-- to the request that sent it, so a status never goes back to an earlier one.
create function public.record_delivery(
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
    status = case when array_position(steps, p_status) > array_position(steps, status) then p_status else status end
  where id = p_recipient_id returning email_id into saved;
  if p_message_id is not null then
    update public.emails set message_ids = message_ids || p_message_id
    where id = saved and not p_message_id = any (message_ids);
  end if;
end
$$;

-- Records a reply and says who to forward it to, or null when the reply address
-- is not one of ours. Asking again about the same email gives the same answer.
create function public.receive_reply(
  p_token text, p_received_id text, p_from text, p_subject text, p_attachment_names text[], p_message_id text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  answered public.email_recipients;
  conversation public.email_conversations;
  saved uuid;
  admin uuid;
begin
  select * into answered from public.email_recipients where token = p_token;
  if not found then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('receive ' || p_received_id));
  select c.* into conversation from public.emails e join public.email_conversations c on c.id = e.conversation_id
    where e.id = answered.email_id;
  select id into saved from public.emails where received_id = p_received_id and conversation_id = conversation.id;
  if saved is null then
    insert into public.emails (conversation_id, direction, from_address, employee_id, subject, attachment_names, received_id, message_ids)
    values (conversation.id, 'received', p_from, answered.employee_id, left(p_subject, 998), p_attachment_names, p_received_id,
      array_remove(array[nullif(p_message_id, '')], null))
    returning id into saved;
    update public.email_conversations set last_activity_at = now() where id = conversation.id;
    -- Someone who lost the project gets no more of its email. The super admin does instead.
    admin := case when private.project_level(conversation.started_by, conversation.project_id) = 'manage' then conversation.started_by
      else (select id from public.profiles where role = 'super_admin') end;
    insert into public.email_recipients (email_id, address) select saved, p.email from public.profiles p where p.id = admin;
  end if;
  return (
    select jsonb_build_object('recipient_id', r.id, 'address', r.address, 'waiting', r.status = 'sending',
      'person', (select full_name from public.employees where id = answered.employee_id),
      'project_name', (select name from public.projects where id = conversation.project_id))
    from public.email_recipients r where r.email_id = saved);
end
$$;

-- Records an email an admin wrote in Gmail and copied to the log address. The
-- server has checked that it really came from this address. It goes under each
-- project the admin manages that has one of the people in it, and only those
-- people are listed there. Returns how many projects that was.
create function public.log_sent_email(
  p_from text, p_to text[], p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_received_id text)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  admin public.profiles;
  project uuid;
  conversation uuid;
  saved uuid;
  logged integer := 0;
begin
  select * into admin from public.profiles where email = p_from and role in ('admin', 'super_admin');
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

-- For the pages ------------------------------------------------------------------

-- These run with the reader's own access, so the rules above decide what they see.
create function public.project_conversations(p_project_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'subject', c.subject, 'last_activity_at', c.last_activity_at,
      'sent', totals.sent, 'received', totals.received, 'problems', totals.problems, 'people', totals.people)
    order by c.last_activity_at desc, c.id), '[]'::jsonb)
  from public.email_conversations c
  cross join lateral (
    select count(distinct e.id) filter (where e.direction = 'sent') as sent,
      count(distinct e.id) filter (where e.direction = 'received') as received,
      count(*) filter (where r.status in ('bounced', 'complaint', 'failed')) as problems,
      coalesce(jsonb_agg(distinct p.full_name) filter (where p.id is not null), '[]'::jsonb) as people
    from public.emails e
    left join public.email_recipients r on r.email_id = e.id
    left join public.employees p on p.id = coalesce(e.employee_id, r.employee_id)
    where e.conversation_id = c.id
  ) as totals
  where c.project_id = p_project_id
$$;

-- One conversation's emails, oldest first, or one person's, newest first.
create function public.email_list(p_conversation_id uuid default null, p_employee_id uuid default null) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'conversation_id', e.conversation_id, 'direction', e.direction,
      'from', coalesce(sender.full_name, e.from_address), 'from_address', e.from_address,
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

revoke execute on function
  private.emails_used_today(timestamptz), private.emails_left_today(timestamptz), public.emails_left_today(),
  public.begin_team_email(uuid, uuid, text, uuid[]), public.record_delivery(uuid, text, text, text),
  public.receive_reply(text, text, text, text, text[], text),
  public.log_sent_email(text, text[], text, text[], text, text[], text),
  public.project_conversations(uuid), public.email_list(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.emails_left_today(), public.project_conversations(uuid), public.email_list(uuid, uuid)
  to authenticated;
grant execute on function
  public.begin_team_email(uuid, uuid, text, uuid[]), public.record_delivery(uuid, text, text, text),
  public.receive_reply(text, text, text, text, text[], text),
  public.log_sent_email(text, text[], text, text[], text, text[], text)
  to service_role;
