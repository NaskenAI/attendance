-- Where the app's functions met Supabase's sign-in and storage, they now meet login and storage.objects.

-- A Google account whose email Google has verified. A password would mean the account was not created by Google sign-in.
create or replace function private.has_verified_google(p_user_id uuid, p_email text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from login."user" u
    join login.account a on a."userId" = u.id and a."providerId" = 'google'
    where u.id = p_user_id and u."emailVerified" and coalesce(a.password, '') = '' and lower(u.email) = p_email
  )
$$;

create or replace function private.create_profile_for(target_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  select u.id, lower(u.email), nullif(left(btrim(u.name), 120), ''),
    case when lower(u.email) = private.super_admin_email() then 'super_admin' else 'pending' end::public.user_role
  from login."user" u
  where u.id = target_id and private.has_verified_google(u.id, lower(u.email))
  on conflict do nothing;
end
$$;

CREATE OR REPLACE FUNCTION private.erase_person(p_employee_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    delete from login.session where "userId" = person.profile_id;
    delete from login.account where "userId" = person.profile_id;
    update login."user" set name = label, image = null, "emailVerified" = false,
      email = lower(regexp_replace(label, '[^A-Za-z0-9]+', '-', 'g')) || '@erased.invalid'
    where id = person.profile_id;
  end if;
  perform private.write_audit('employee.erased', 'employee', person.id, person.project_id, null, jsonb_build_object('name', label));
end
$function$;

CREATE OR REPLACE FUNCTION public.send_feedback(p_kind text, p_title text, p_details text, p_impact text, p_page text, p_app_version text, p_time_zone text, p_browser text, p_screenshot text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Without metadata, the app has not seen the file arrive.
    if shot.id is null or shot.metadata is null or (storage.foldername(shot.name))[1] <> me::text or shot.owner_id is distinct from me::text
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
$function$;

-- Every sign-in updates the account, so access is checked again each time, as on Supabase.
create trigger create_profile_on_user after insert or update on login."user"
  for each row execute function private.on_auth_user_change();
create or replace function private.on_auth_identity_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile_for(new."userId");
  perform private.sync_employee_link(new."userId");
  perform private.use_manager_invite(new."userId");
  return null;
end
$$;
create trigger create_profile_on_identity after insert or update on login.account
  for each row execute function private.on_auth_identity_change();

-- The app never calls Google as the person, so their Google tokens are never kept.
create function private.forget_google_tokens() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new."accessToken" := null;
  new."refreshToken" := null;
  new."idToken" := null;
  return new;
end
$$;
create trigger forget_google_tokens before insert or update on login.account
  for each row execute function private.forget_google_tokens();

-- Files -----------------------------------------------------------------------
create policy "feedback screenshots go in the sender's own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()));
create policy "feedback screenshots are read by the sender and the owner" on storage.objects for select to authenticated
  using (bucket_id = 'feedback' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member())) or (select private.is_super_admin())));
create policy "knowledge images go in the writer's own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'knowledge' and (storage.foldername(name))[2] = (select auth.uid())::text and private.knowledge_image_scope(name));
create policy "knowledge images are read by whoever reads that scope" on storage.objects for select to authenticated
  using (bucket_id = 'knowledge' and private.knowledge_image_scope(name));

-- Runs as the caller, so the rules above decide. The app signs an upload link only after this succeeds.
create function public.reserve_upload(p_bucket text, p_name text) returns void
language sql set search_path = ''
as $$ insert into storage.objects (bucket_id, name, owner, owner_id) values (p_bucket, p_name, auth.uid(), auth.uid()::text) $$;

-- The files among these the caller may read. The app signs links to no others.
create function public.readable_files(p_bucket text, p_names text[]) returns setof text
language sql stable set search_path = ''
as $$ select o.name from storage.objects o where o.bucket_id = p_bucket and o.name = any (p_names) $$;

-- Records what arrived, once. Only the server calls it, after asking the bucket.
create function public.confirm_upload(p_bucket text, p_name text, p_size bigint, p_type text) returns void
language sql security definer set search_path = ''
as $$
  update storage.objects set metadata = jsonb_build_object('size', p_size, 'mimetype', p_type)
  where bucket_id = p_bucket and name = p_name and metadata is null
$$;
grant execute on function public.reserve_upload(text, text), public.readable_files(text, text[]) to authenticated;
grant execute on function public.confirm_upload(text, text, bigint, text) to service_role;

-- The server --------------------------------------------------------------------
-- On Supabase service_role skips Row Level Security. Here it gets these three tables and its functions, and nothing else.
create policy "the server records emails" on public.email_log for all to service_role using (true) with check (true);
create policy "the server records activity" on public.report_activity for all to service_role using (true) with check (true);
create policy "the server keeps usernames current" on public.github_accounts for all to service_role using (true) with check (true);
