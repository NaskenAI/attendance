-- Admins who can view a project see everything on its Reviews page. Only those who
-- manage it can start a sync, which the server checks.

-- project_reviews runs with the caller's own rights, so the tables have to allow it too.
create or replace function private.readable_repositories() returns setof text
language sql stable security definer set search_path = ''
as $$
  select private.viewable_repositories()
  union
  select lower(r.full_name) from public.project_repositories r
  join public.employees e on e.project_id = r.project_id where e.id = private.my_employee_id()
$$;
-- The rule for the team now covers viewers as well.
drop policy "viewers read syncs" on public.repository_syncs;
alter policy "managers and the team read syncs" on public.repository_syncs rename to "admins and the team read syncs";
alter policy "managers and the team read pull requests" on public.pull_requests rename to "admins and the team read pull requests";

-- Employees still see only their own, so that they can't work out who reviews whom.
alter policy "managers read reviews, employees those they gave or got" on public.pr_reviews
  using (exists (
    select 1 from public.pull_requests p where p.id = pull_request_id
      and (p.repo in (select private.viewable_repositories())
        or (select private.my_github_id()) in (reviewer_id, p.author_id))));
alter policy "managers read reviews, employees those they gave or got" on public.pr_reviews
  rename to "admins read reviews, employees those they gave or got";
alter policy "managers read requests, employees their own" on public.review_requests
  using (project_id in (select private.viewable_projects()) or (select private.my_employee_id()) in (requester_id, reviewer_id));
alter policy "managers read requests, employees their own" on public.review_requests
  rename to "admins read requests, employees their own";
drop function private.managed_repositories();

-- The same as before, for anyone who can view the project.
create or replace function public.project_reviews(p_project_id uuid, p_period text, p_from date default null, p_to date default null)
returns jsonb
language sql stable set search_path = ''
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
