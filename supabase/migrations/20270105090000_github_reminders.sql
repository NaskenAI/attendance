-- Who hasn't connected GitHub yet, reminders to them, and whether a GitHub account is anyone's here.
-- Functions only: no table changes.

-- Active means on the project today: not archived, not moved away, and not past their last working day.
create function private.is_on_project_today(p_employee public.employees) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_employee.status = 'active' and p_employee.moved_to is null
    and (p_employee.left_on is null or p_employee.left_on >= private.project_today(p_employee.project_id))
$$;

-- When the project's day started, in its timezone.
create function private.project_day_start(p_project_id uuid) returns timestamptz
language sql stable security definer set search_path = ''
as $$ select (private.project_today(p_project_id)::timestamp at time zone p.timezone) from public.projects p where p.id = p_project_id $$;

-- The project's active employees with no GitHub account, for everyone who can see the project.
create function public.github_not_connected(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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

-- Which of these GitHub accounts are linked to anyone in the app. Only ids seen on the project are asked about,
-- and the answer is only yes or no: no names.
create function public.github_accounts_linked(p_project_id uuid, p_ids bigint[]) returns bigint[]
language plpgsql stable security definer set search_path = ''
as $$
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

-- For someone who can edit the project: takes the people to remind now, at most one reminder each per project day,
-- and no more than the day's emails left. Each one is written to the audit log before the server sends it.
create function public.claim_github_reminders(p_project_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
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

-- Reminders count towards the day's emails.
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
    + (select count(*) from public.audit_log, today where action = 'github.reminded' and created_at >= starts)
  )::integer
$$;

create index audit_log_github_reminded_idx on public.audit_log (entity_id, created_at) where action = 'github.reminded';

revoke execute on function private.is_on_project_today(public.employees), private.project_day_start(uuid),
  public.github_not_connected(uuid), public.github_accounts_linked(uuid, bigint[]), public.claim_github_reminders(uuid)
  from public, anon;
grant execute on function public.github_not_connected(uuid), public.github_accounts_linked(uuid, bigint[]),
  public.claim_github_reminders(uuid) to authenticated;
