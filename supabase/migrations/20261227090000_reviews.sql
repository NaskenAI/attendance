-- Pull requests and reviews, copied from GitHub, and requests for a review.
-- Details only: there is nowhere here to put code, a diff or a comment.

-- How far each repository has been read. Two projects can share a repository.
create table public.repository_syncs (
  repo text primary key check (repo = lower(repo)),
  status text not null default 'syncing' check (status in ('syncing', 'synced', 'unreadable', 'failed')),
  -- Changes with every attempt, so a slow old one cannot overwrite a newer one.
  run uuid not null default gen_random_uuid(),
  started_at timestamptz not null default now(),
  -- When the last attempt that worked began: everything before this has been read.
  synced_at timestamptz
);

-- People are kept by their GitHub account number. The username is for anyone who is not an employee here.
create table public.pull_requests (
  id uuid primary key default gen_random_uuid(),
  repo text not null check (repo = lower(repo)),
  number integer not null,
  title text not null,
  url text not null check (url like 'https://github.com/%'),
  author_id bigint,
  author_login text not null,
  state text not null check (state in ('open', 'closed', 'merged')),
  draft boolean not null,
  created_at timestamptz not null,
  merged_at timestamptz,
  merged_by_id bigint,
  merged_by_login text,
  closed_at timestamptz,
  files_changed integer not null,
  additions integer not null,
  deletions integer not null,
  updated_at timestamptz not null,
  unique (repo, number)
);
create index pull_requests_author_idx on public.pull_requests (author_id);

create table public.pr_reviews (
  id uuid primary key default gen_random_uuid(),
  pull_request_id uuid not null references public.pull_requests (id) on delete cascade,
  github_review_id bigint not null unique,
  reviewer_id bigint,
  reviewer_login text not null,
  state text not null check (state in ('approved', 'changes_requested', 'commented', 'dismissed')),
  submitted_at timestamptz not null
);
create index pr_reviews_pull_request_idx on public.pr_reviews (pull_request_id, submitted_at);
create index pr_reviews_reviewer_idx on public.pr_reviews (reviewer_id);

-- One row for each person asked. The note goes in the email and is not kept.
create table public.review_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  pull_request_id uuid not null references public.pull_requests (id) on delete cascade,
  requester_id uuid not null references public.employees (id) on delete cascade,
  reviewer_id uuid not null references public.employees (id) on delete cascade,
  requested_at timestamptz not null default now(),
  email_status text not null default 'sending'
    check (email_status in ('sending', 'sent', 'delivered', 'bounced', 'complaint', 'failed')),
  resend_id text,
  check (requester_id <> reviewer_id)
);
create index review_requests_project_idx on public.review_requests (project_id);
create index review_requests_pull_request_idx on public.review_requests (pull_request_id);
create index review_requests_requester_idx on public.review_requests (requester_id, requested_at);
create index review_requests_reviewer_idx on public.review_requests (reviewer_id);
create index review_requests_requested_idx on public.review_requests (requested_at);

-- Who can read them --------------------------------------------------------------

-- Repositories of projects the caller manages.
create function private.managed_repositories() returns setof text
language sql stable security definer set search_path = ''
as $$ select lower(full_name) from public.project_repositories where private.can_manage_project(project_id) $$;

-- The same, and those of the employee's own project.
create function private.readable_repositories() returns setof text
language sql stable security definer set search_path = ''
as $$
  select private.managed_repositories()
  union
  select lower(r.full_name) from public.project_repositories r
  join public.employees e on e.project_id = r.project_id where e.id = private.my_employee_id()
$$;

create function private.my_github_id() returns bigint
language sql stable security definer set search_path = ''
as $$ select github_user_id from public.github_accounts where employee_id = private.my_employee_id() $$;

alter table public.repository_syncs enable row level security;
alter table public.pull_requests enable row level security;
alter table public.pr_reviews enable row level security;
alter table public.review_requests enable row level security;
revoke all on public.repository_syncs, public.pull_requests, public.pr_reviews, public.review_requests from anon, authenticated;
grant select (repo, status, started_at, synced_at) on public.repository_syncs to authenticated;
grant select on public.pull_requests, public.pr_reviews to authenticated;
grant select (id, project_id, pull_request_id, requester_id, reviewer_id, requested_at, email_status)
  on public.review_requests to authenticated;

create policy "managers and the team read syncs" on public.repository_syncs for select to authenticated
  using (repo in (select private.readable_repositories()));
create policy "managers and the team read pull requests" on public.pull_requests for select to authenticated
  using (repo in (select private.readable_repositories()));
-- An employee who could read every review could work out who reviews whom, which is for managers.
create policy "managers read reviews, employees those they gave or got" on public.pr_reviews for select to authenticated
  using (exists (
    select 1 from public.pull_requests p where p.id = pull_request_id
      and (p.repo in (select private.managed_repositories())
        or (select private.my_github_id()) in (reviewer_id, p.author_id))));
create policy "managers read requests, employees their own" on public.review_requests for select to authenticated
  using (private.can_manage_project(project_id) or (select private.my_employee_id()) in (requester_id, reviewer_id));

-- The daily email limit ------------------------------------------------------------

-- The same as before, with review requests.
create or replace function private.emails_used_today(p_now timestamptz default now()) returns integer
language sql stable security definer set search_path = ''
as $$
  with today as (select date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC' as starts)
  select (
    (select count(*) from public.email_log, today where started_at >= starts)
    + (select count(*) from public.profiles, today where request_notified_at >= starts)
    + (select count(*) from public.email_recipients r join public.emails e on e.id = r.email_id, today
       where e.happened_at >= starts and r.status <> 'failed' and (e.direction = 'received' or r.token is not null))
    + (select count(distinct e.received_id) from public.emails e, today where e.happened_at >= starts)
    + (select count(*) from public.review_requests, today where requested_at >= starts and email_status <> 'failed')
  )::integer
$$;

-- How many more people this employee can ask today, by the same UTC day.
create function private.review_requests_left(p_employee_id uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select greatest(0, 10 - count(*))::integer from public.review_requests
  where requester_id = p_employee_id and email_status <> 'failed'
    and requested_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
$$;

-- For the server only ---------------------------------------------------------------

create function public.repositories_to_sync() returns setof text
language sql stable security definer set search_path = ''
as $$
  select distinct lower(r.full_name) from public.project_repositories r
  join public.projects p on p.id = r.project_id where not p.archived
$$;

-- Starts a sync and says how far back to read, or null when one is running or the
-- last attempt is recent. The first reads 90 days. Later ones overlap a little,
-- because GitHub's clock is not ours.
create function public.begin_pull_sync(p_repo text, p_force boolean) returns jsonb
language sql security definer set search_path = ''
as $$
  insert into public.repository_syncs as s (repo) values (lower(p_repo))
  on conflict (repo) do update set status = 'syncing', run = gen_random_uuid(), started_at = now()
    -- One that has run for two minutes has died.
    where (s.status <> 'syncing' or s.started_at < now() - interval '2 minutes')
      and (p_force or s.started_at < now() - interval '15 minutes')
  returning jsonb_build_object('run', run,
    'since', coalesce(synced_at - interval '5 minutes', now() - interval '90 days'))
$$;

-- Saves what a sync found, all or nothing. Saving the same again changes nothing.
create function public.save_pull_requests(p_run uuid, p_pulls jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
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

  update public.repository_syncs set status = 'synced', synced_at = started_at where run = p_run;
end
$$;

create function public.stop_pull_sync(p_run uuid, p_status text) returns void
language sql security definer set search_path = ''
as $$ update public.repository_syncs set status = p_status where run = p_run $$;

-- Records requests that are about to be emailed, after checking every rule. The
-- server says who is asking, from their own session.
create function public.begin_review_requests(p_profile_id uuid, p_pull_request_id uuid, p_reviewer_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$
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
    where e.profile_id = p_profile_id and e.status = 'active' and not p.archived;
  if not found then
    raise exception 'only an employee can ask for a review' using errcode = '42501';
  end if;
  select p.* into pull from public.pull_requests p
    join public.github_accounts g on g.employee_id = me.id and g.github_user_id = p.author_id
    where p.id = p_pull_request_id and p.state = 'open';
  select r.full_name into full_repo from public.project_repositories r
    where r.project_id = me.project_id and lower(r.full_name) = pull.repo;
  if full_repo is null then
    raise exception 'this is not your own open pull request' using errcode = '22023';
  end if;
  if people not between 1 and 3 or people <> (
    select count(*) from public.employees e where e.id = any (p_reviewer_ids) and e.id <> me.id
      and e.project_id = me.project_id and e.status = 'active' and e.email is not null)
  then
    raise exception 'someone chosen cannot be asked' using errcode = '22023';
  end if;

  -- The same lock as every other email, so the limits hold when two are sent at once.
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  select jsonb_agg(e.full_name order by lower(e.full_name)) into asked from public.employees e
    where e.id = any (p_reviewer_ids) and exists (
      select 1 from public.review_requests q where q.reviewer_id = e.id and q.pull_request_id = pull.id
        and q.email_status <> 'failed' and q.requested_at > now() - interval '24 hours');
  if asked is not null then
    return jsonb_build_object('problem', 'asked', 'names', asked);
  elsif people > private.review_requests_left(me.id) then
    return jsonb_build_object('problem', 'requests', 'left', private.review_requests_left(me.id));
  elsif people > private.emails_left_today() then
    return jsonb_build_object('problem', 'emails', 'left', private.emails_left_today());
  end if;

  with added as (
    insert into public.review_requests (project_id, pull_request_id, requester_id, reviewer_id)
    select me.project_id, pull.id, me.id, e.id from public.employees e where e.id = any (p_reviewer_ids)
    returning id, reviewer_id)
  select jsonb_agg(jsonb_build_object('id', a.id, 'address', e.email) order by e.email) into saved
  from added a join public.employees e on e.id = a.reviewer_id;
  return jsonb_build_object('requester', me.full_name,
    'reply_to', (select email from public.profiles where id = p_profile_id), 'repo', full_repo, 'number', pull.number,
    'title', pull.title, 'url', pull.url, 'files_changed', pull.files_changed, 'additions', pull.additions,
    'deletions', pull.deletions, 'recipients', saved);
end
$$;

-- The same as before, and for a review request when the id is one.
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
end
$$;

-- For the pages ---------------------------------------------------------------------

-- Who still has to review what, and since when. Someone asked twice has waited since
-- the first time, unless they reviewed in between. Runs with the caller's access.
create function private.waiting_requests(p_project_id uuid)
returns table (pull_request_id uuid, requester_id uuid, reviewer_id uuid, since timestamptz)
language sql stable set search_path = ''
as $$
  select q.pull_request_id, q.requester_id, q.reviewer_id, min(q.requested_at)
  from public.review_requests q
  join public.pull_requests p on p.id = q.pull_request_id and p.state = 'open'
  where q.project_id = p_project_id and q.email_status <> 'failed' and not exists (
    select 1 from public.pr_reviews v join public.github_accounts g on g.github_user_id = v.reviewer_id
    where v.pull_request_id = p.id and g.employee_id = q.reviewer_id and v.submitted_at >= q.requested_at)
  group by 1, 2, 3
$$;

-- What the request form needs: their own open pull requests, and who they can ask.
create function public.my_review_options() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'connected', private.my_github_id() is not null,
    'requests_left', private.review_requests_left(me.id),
    'pulls', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'repo', r.full_name, 'number', p.number, 'title', p.title, 'draft', p.draft,
        'files_changed', p.files_changed, 'additions', p.additions, 'deletions', p.deletions,
        -- Nobody can be asked about the same pull request twice in 24 hours.
        'asked', coalesce((select jsonb_agg(distinct q.reviewer_id) from public.review_requests q
          where q.pull_request_id = p.id and q.email_status <> 'failed' and q.requested_at > now() - interval '24 hours'), '[]'::jsonb))
        order by p.created_at desc)
      from public.pull_requests p
      join public.project_repositories r on lower(r.full_name) = p.repo and r.project_id = me.project_id
      where p.state = 'open' and p.author_id = private.my_github_id()), '[]'::jsonb),
    'teammates', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'has_email', e.email is not null,
        'connected', exists (select 1 from public.github_accounts g where g.employee_id = e.id)) order by lower(e.full_name), e.id)
      from public.employees e where e.project_id = me.project_id and e.status = 'active' and e.id <> me.id), '[]'::jsonb))
  from public.employees me where me.id = private.my_employee_id()
$$;

-- The employee's own reviews page.
create function public.my_reviews() returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (
    select e.id, e.project_id, private.my_github_id() as github_id, p.timezone,
      (private.project_today(p.id) - 29)::timestamp at time zone p.timezone as starts
    from public.employees e join public.projects p on p.id = e.project_id where e.id = private.my_employee_id()
  ), pulls as (
    select p.*, r.full_name from me
    join public.project_repositories r on r.project_id = me.project_id
    join public.pull_requests p on p.repo = lower(r.full_name)
  ), asked as (
    select distinct on (q.pull_request_id, q.reviewer_id) q.* from me join public.review_requests q on q.requester_id = me.id
    where q.email_status <> 'failed' order by q.pull_request_id, q.reviewer_id, q.requested_at desc
  ), mine as (
    select q.pull_request_id, max(q.requested_at) as last_asked,
      jsonb_agg(jsonb_build_object('name', e.full_name, 'requested_at', q.requested_at, 'email_status', q.email_status,
        'state', v.state, 'reviewed_at', v.submitted_at) order by lower(e.full_name)) as reviewers
    from asked q join public.employees e on e.id = q.reviewer_id
    -- Their latest decision since they were asked. A comment counts only when there is no decision.
    left join lateral (
      select r.state, r.submitted_at from public.pr_reviews r join public.github_accounts g on g.github_user_id = r.reviewer_id
      where r.pull_request_id = q.pull_request_id and g.employee_id = q.reviewer_id and r.submitted_at >= q.requested_at
      order by r.state = 'commented', r.submitted_at desc limit 1) as v on true
    group by q.pull_request_id
  )
  select jsonb_build_object(
    'connected', me.github_id is not null, 'timezone', me.timezone,
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object('repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url,
        'from', e.full_name, 'since', w.since) order by w.since, p.number)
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

-- The numbers for a project, for people who manage it. Null for anyone else.
-- GitHub makes a "commented" review when an author answers a comment on their own
-- pull request, so an author's own reviews are never counted.
create function public.project_reviews(p_project_id uuid, p_period text, p_from date default null, p_to date default null)
returns jsonb
language sql stable set search_path = ''
as $$
  with project as (
    select p.id, p.timezone, private.project_today(p.id) as today, p.start_date
    from public.projects p where p.id = p_project_id and private.can_manage_project(p.id)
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
    join public.github_accounts g on g.employee_id = q.reviewer_id
    cross join lateral (select min(submitted_at) as first_at from reviews r
      where r.pull_request_id = q.pull_request_id and r.reviewer_id = g.github_user_id and r.submitted_at >= q.requested_at) as v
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
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'archived', e.status = 'archived', 'github_id', g.github_user_id,
        'waiting', (select count(*) from waiting w where w.reviewer_id = e.id),
        'response_seconds', (select percentile_cont(0.5) within group (order by extract(epoch from a.first_at - a.since))
          from answered a where a.reviewer_id = e.id)))
      from public.employees e left join public.github_accounts g on g.employee_id = e.id where e.project_id = range.id), '[]'::jsonb),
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

revoke execute on function
  private.managed_repositories(), private.readable_repositories(), private.my_github_id(), private.review_requests_left(uuid),
  private.waiting_requests(uuid), public.repositories_to_sync(), public.begin_pull_sync(text, boolean),
  public.save_pull_requests(uuid, jsonb), public.stop_pull_sync(uuid, text), public.begin_review_requests(uuid, uuid, uuid[]),
  public.my_review_options(), public.my_reviews(), public.project_reviews(uuid, text, date, date)
  from public, anon, authenticated;
grant execute on function
  private.managed_repositories(), private.readable_repositories(), private.my_github_id(), private.waiting_requests(uuid),
  public.my_review_options(), public.my_reviews(), public.project_reviews(uuid, text, date, date)
  to authenticated;
grant execute on function
  public.repositories_to_sync(), public.begin_pull_sync(text, boolean), public.save_pull_requests(uuid, jsonb),
  public.stop_pull_sync(uuid, text), public.begin_review_requests(uuid, uuid, uuid[])
  to service_role;
