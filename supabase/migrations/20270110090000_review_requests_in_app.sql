-- Review requests that don't depend on email: asking in the app makes the request at once, and
-- reviewers asked on GitHub count too. Email, when it's set up, is only a second way to hear of it.

-- Where a request came from, and "skipped" for one nobody was emailed about.
alter table public.review_requests add column source text not null default 'app' check (source in ('app', 'github'));
alter table public.review_requests drop constraint review_requests_email_status_check;
alter table public.review_requests add constraint review_requests_email_status_check
  check (email_status in ('sending', 'sent', 'delivered', 'bounced', 'complaint', 'failed', 'skipped'));
grant select (source) on public.review_requests to authenticated;
create index review_requests_reviewer_pull_idx on public.review_requests (pull_request_id, reviewer_id) where cancelled_at is null;

-- The same daily-limit count as every other email kind. Identical text in every migration that touches it,
-- except that a review request nobody was emailed about is not an email.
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
    + (select count(*) from public.review_requests, today where requested_at >= starts and email_status not in ('failed', 'skipped'))
    + (select count(*) from public.audit_log, today
       where (action = 'github.reminded' or action like '%.emailed') and created_at >= starts)
  )::integer
$$;
create index if not exists audit_log_emailed_idx on public.audit_log (created_at) where action like '%.emailed';

-- Ten a day for each employee, counting only those they asked here. GitHub's own don't count.
create or replace function private.review_requests_left(p_employee_id uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select greatest(0, 10 - count(*))::integer from public.review_requests
  where requester_id in (select private.records_of(p_employee_id)) and email_status <> 'failed' and source = 'app'
    and requested_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
$$;

-- Whether someone still has to answer a request: not taken back, and no review from them since.
create function private.still_waiting(p_request public.review_requests) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_request.cancelled_at is null and p_request.email_status <> 'failed' and not exists (
    select 1 from public.pr_reviews v
    where v.pull_request_id = p_request.pull_request_id and v.reviewer_id = private.github_id_of(p_request.reviewer_id)
      and v.submitted_at >= p_request.requested_at)
$$;

-- An active employee whose last working day isn't over.
create function private.is_working(p_employee public.employees) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_employee.status = 'active' and (p_employee.left_on is null or p_employee.left_on >= private.project_today(p_employee.project_id))
$$;

-- Asking in the app -------------------------------------------------------------------

-- Asks one to three teammates to review the caller's own open pull request. The requests are made
-- at once, not emailed: the server emails them afterwards when email is set up. Checks every rule
-- itself, because anyone signed in can call it.
create function public.request_review(p_pull_request_id uuid, p_reviewer_ids uuid[]) returns jsonb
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

-- For the server only, right after request_review: claims the emails for requests that person just made, within the
-- site's daily limit, and says what to put in them. Null when there is nobody to email.
create function public.email_review_requests(p_profile_id uuid, p_request_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- For the server only: an email that certainly didn't go out. The request stays, as one nobody was emailed about.
create function public.unclaim_review_emails(p_request_ids uuid[]) returns void
language sql security definer set search_path = ''
as $$ update public.review_requests set email_status = 'skipped' where id = any (p_request_ids) and email_status = 'sending' $$;

drop function public.begin_review_requests(uuid, uuid, uuid[]);

-- Who can be asked: teammates without an email address too, since the request is in the app.
create or replace function public.my_review_options() returns jsonb
language sql stable security definer set search_path = ''
as $$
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

-- Reviewers asked on GitHub ----------------------------------------------------------------

-- Saves what a sync found, all or nothing, as before. Then, for each pull request read with its requested
-- reviewers (people only, not teams), makes a request from the author to each one who is an active employee
-- on a project with the repository, unless one already waits, and takes back GitHub requests for people no
-- longer asked there and for pull requests that closed. Only from the copy that was kept, never an older one.
create or replace function public.save_pull_requests(p_run uuid, p_pulls jsonb) returns void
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

-- Lists show where each request was made ------------------------------------------------------

create or replace function public.my_reviews() returns jsonb
language sql stable security definer set search_path = ''
as $$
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

create or replace function public.project_pull_requests(p_project_id uuid, p_period text, p_from date default null, p_to date default null)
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

-- The emails sent for a project: a review request nobody was emailed about isn't one.
create or replace function public.app_emails(p_project_id uuid) returns jsonb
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

revoke execute on function private.still_waiting(public.review_requests), private.is_working(public.employees),
  public.request_review(uuid, uuid[]), public.email_review_requests(uuid, uuid[]), public.unclaim_review_emails(uuid[])
  from public, anon, authenticated;
grant execute on function private.still_waiting(public.review_requests), private.is_working(public.employees),
  public.request_review(uuid, uuid[]) to authenticated;
grant execute on function public.email_review_requests(uuid, uuid[]), public.unclaim_review_emails(uuid[]) to service_role;
