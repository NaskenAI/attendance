-- Bug reports and feature requests from anyone using the app, to the owner, with a short thread and a status.
-- Nothing here is ever deleted. Screenshots live in a private bucket, read only through short-lived signed links.

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  -- Kept when the sender leaves. Their name is never put in what the owner copies out.
  sender_id uuid references public.profiles (id) on delete set null,
  sender_role text not null check (sender_role in ('employee', 'manager')),
  kind text not null check (kind in ('bug', 'idea')),
  title text not null check (btrim(title) <> '' and char_length(title) <= 150),
  details text check (char_length(details) <= 5000),
  impact text not null check (impact in ('blocks', 'slows', 'nice')),
  -- A path on this site, never a full address.
  page text check (char_length(page) <= 200 and page ~ '^/([A-Za-z0-9._~!$&''()*+,;=:@%-][A-Za-z0-9._~!$&''()*+,;=:@%/-]*)?$'),
  app_version text check (app_version ~ '^[0-9a-f]{7}$'),
  time_zone text check (char_length(time_zone) <= 64 and time_zone ~ '^[A-Za-z0-9_+/-]+$'),
  browser text check (char_length(browser) <= 120),
  screenshot text unique,
  status text not null default 'new' check (status in ('new', 'planned', 'in_progress', 'done', 'wont_do')),
  status_reason text check (char_length(status_reason) <= 2000),
  fixed_in text check (char_length(fixed_in) <= 300 and fixed_in ~ '^https://[^/?#@\\[:space:]]+/[^[:space:]]*$'),
  fixed_on date,
  -- When the sender last opened it. Anything newer from someone else shows a dot on "Send feedback".
  sender_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'wont_do' or btrim(coalesce(status_reason, '')) <> ''),
  check ((fixed_in is null and fixed_on is null) or status = 'done')
);
create index feedback_sender_idx on public.feedback (sender_id, created_at desc);
create index feedback_created_idx on public.feedback (created_at desc);

create table public.feedback_events (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.feedback (id),
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('reply', 'status')),
  status text check (status in ('new', 'planned', 'in_progress', 'done', 'wont_do')),
  note text check (char_length(note) <= 5000),
  fixed_in text,
  created_at timestamptz not null default now(),
  check ((kind = 'reply' and btrim(coalesce(note, '')) <> '' and status is null) or (kind = 'status' and status is not null))
);
create index feedback_events_feedback_idx on public.feedback_events (feedback_id, created_at);

-- The sender while they still work here, and the owner always.
create function private.can_read_feedback(p_feedback_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_super_admin() or exists (
    select 1 from public.feedback f where f.id = p_feedback_id and f.sender_id = auth.uid() and private.is_member()
  )
$$;

alter table public.feedback enable row level security;
alter table public.feedback_events enable row level security;
revoke all on public.feedback, public.feedback_events from anon, authenticated;
-- Reading only. Every change goes through the functions below.
grant select on public.feedback, public.feedback_events to authenticated;
create policy "senders and the owner read requests" on public.feedback for select to authenticated
  using (sender_id = (select auth.uid()) and (select private.is_member()) or (select private.is_super_admin()));
create policy "senders and the owner read the thread" on public.feedback_events for select to authenticated
  using ((select private.can_read_feedback(feedback_id)));

-- Screenshots: one PNG or JPEG up to 5 MB, uploaded by the sender into a folder named after them. No one changes or
-- deletes them, and the bucket is private, so they are read only through signed links made for the sender or owner.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 5242880, array['image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/png', 'image/jpeg'];
create policy "feedback screenshots go in the sender's own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()));
create policy "feedback screenshots are read by the sender and the owner" on storage.objects for select to authenticated
  using (bucket_id = 'feedback' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member())) or (select private.is_super_admin())
  ));

create function private.feedback_unseen(f public.feedback) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.feedback_events e
    where e.feedback_id = f.id and e.actor_id is distinct from f.sender_id and e.created_at > f.sender_seen_at
  )
$$;

create function private.feedback_json(f public.feedback) returns jsonb
language sql stable security definer set search_path = ''
as $$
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

-- Who "Sent to" names: the owner's first name, read from their profile so it is never written into the code.
create function public.feedback_owner_name() returns text
language sql stable security definer set search_path = ''
as $$
  select case when private.is_member() then (
    select split_part(btrim(private.person_name(p.id)), ' ', 1) from public.profiles p
    where p.role = 'super_admin' order by p.created_at limit 1
  ) end
$$;

create function public.send_feedback(
  p_kind text, p_title text, p_details text, p_impact text, p_page text, p_app_version text, p_time_zone text,
  p_browser text, p_screenshot text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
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

create function private.lock_feedback(p_feedback_id uuid) returns public.feedback
language plpgsql security definer set search_path = ''
as $$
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

-- The sender and the owner can write back and forth.
create function public.reply_feedback(p_feedback_id uuid, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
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

create function public.set_feedback_status(p_feedback_id uuid, p_status text, p_reason text default null, p_fixed_in text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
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

-- Opening a request clears its dot for the sender.
create function public.open_feedback(p_feedback_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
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

-- "My feedback": the viewer's own requests, newest first.
create function public.my_feedback() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(private.feedback_json(f) order by f.created_at desc), '[]'::jsonb)
  from public.feedback f where f.sender_id = auth.uid() and private.is_member()
$$;

-- The dot on "Send feedback", and for the owner the count of new requests.
create function public.feedback_badges() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'unseen', (select count(*) from public.feedback f where f.sender_id = auth.uid() and private.is_member() and private.feedback_unseen(f)),
    'new', case when private.is_super_admin() then (select count(*) from public.feedback where status = 'new') else 0 end
  )
$$;

-- The owner's inbox, with filters. Days are in the organization's time zone.
create function public.feedback_inbox(
  p_kind text default null, p_status text default null, p_impact text default null, p_sender uuid default null,
  p_from date default null, p_to date default null, p_search text default null
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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

create function public.feedback_senders() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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

-- Before the owner's reply or status change is emailed: the sender's address, if they still work here, it isn't the
-- owner writing to themselves, and today's limit has room. Recorded so the limit counts it.
create function public.claim_feedback_email(p_feedback_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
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

-- Every kind of email counts against the daily limit. The same as the work items change: it keeps the GitHub
-- reminders and counts any audited action ending in ".emailed".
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

revoke execute on function private.can_read_feedback(uuid), private.feedback_unseen(public.feedback),
  private.feedback_json(public.feedback), private.lock_feedback(uuid),
  public.feedback_owner_name(), public.send_feedback(text, text, text, text, text, text, text, text, text),
  public.reply_feedback(uuid, text), public.set_feedback_status(uuid, text, text, text), public.open_feedback(uuid),
  public.my_feedback(), public.feedback_badges(),
  public.feedback_inbox(text, text, text, uuid, date, date, text), public.feedback_senders(), public.claim_feedback_email(uuid)
  from public, anon;
-- The row policies call this as the reader.
grant execute on function private.can_read_feedback(uuid) to authenticated;
grant execute on function public.feedback_owner_name(), public.send_feedback(text, text, text, text, text, text, text, text, text),
  public.reply_feedback(uuid, text), public.set_feedback_status(uuid, text, text, text), public.open_feedback(uuid),
  public.my_feedback(), public.feedback_badges(),
  public.feedback_inbox(text, text, text, uuid, date, date, text), public.feedback_senders(), public.claim_feedback_email(uuid)
  to authenticated;
