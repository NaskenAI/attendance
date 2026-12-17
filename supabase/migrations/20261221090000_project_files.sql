-- Links to files that belong to a project. Only the link is kept, never the file.

create type public.file_kind as enum ('spec', 'design', 'meeting_notes', 'data', 'contract', 'other');
create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (btrim(title) <> '' and char_length(title) <= 150),
  purpose text not null check (btrim(purpose) <> '' and char_length(purpose) <= 500),
  kind public.file_kind not null,
  -- https only, with no user name before the domain, which could disguise it.
  url text not null check (char_length(url) <= 2000 and url ~ '^https://[^/?#@\\[:space:]]+([/?#][^\\[:space:]]*)?$'),
  added_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index project_files_project_idx on public.project_files (project_id, created_at desc);
alter table public.project_files enable row level security;
revoke all on public.project_files from anon, authenticated;
grant select, insert (project_id, title, purpose, kind, url), update (title, purpose, kind, url), delete
  on public.project_files to authenticated;

create function private.my_project_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select project_id from public.employees where id = private.my_employee_id() $$;

create policy "admins manage files" on public.project_files for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "employees read their project's files" on public.project_files for select to authenticated
  using (project_id = (select private.my_project_id()));
create policy "employees add files to their project" on public.project_files for insert to authenticated
  with check (project_id = (select private.my_project_id()) and added_by = (select auth.uid()));
create policy "employees edit files they added" on public.project_files for update to authenticated
  using (project_id = (select private.my_project_id()) and added_by = (select auth.uid()))
  with check (project_id = (select private.my_project_id()) and added_by = (select auth.uid()));
create policy "employees delete files they added" on public.project_files for delete to authenticated
  using (project_id = (select private.my_project_id()) and added_by = (select auth.uid()));

-- What a link is for stays out of the log, like other free text.
create function private.file_details(public.project_files) returns jsonb
language sql stable set search_path = ''
as $$ select jsonb_build_object('title', $1.title, 'kind', $1.kind, 'url', $1.url) $$;

create function private.on_file_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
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
create trigger audit_file_add_delete after insert or delete on public.project_files
  for each row execute function private.on_file_change();
create trigger audit_file_edit after update on public.project_files
  for each row when ((old.title, old.purpose, old.kind, old.url) is distinct from (new.title, new.purpose, new.kind, new.url))
  execute function private.on_file_change();

create function private.touch_file() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;
create trigger touch_file before update on public.project_files
  for each row execute function private.touch_file();

-- The list with names. Employees cannot read profiles or other employees, so this
-- adds only the name of whoever added each link. An employee always gets their own
-- project, whatever they ask for.
create function public.project_file_list(p_project_id uuid default null)
returns table (id uuid, title text, purpose text, kind public.file_kind, url text, added_by_name text,
  created_at timestamptz, can_edit boolean)
language sql stable security definer set search_path = ''
as $$
  select f.id, f.title, f.purpose, f.kind, f.url,
    coalesce((select e.full_name from public.employees e where e.profile_id = f.added_by limit 1), p.full_name),
    f.created_at, private.is_admin() or f.added_by = auth.uid()
  from public.project_files f left join public.profiles p on p.id = f.added_by
  where f.project_id = case when private.is_admin() then p_project_id else private.my_project_id() end
  order by f.created_at desc, f.id
$$;

revoke execute on function private.my_project_id(), private.file_details(public.project_files),
  private.on_file_change(), private.touch_file(), public.project_file_list(uuid) from public, anon;
grant execute on function private.my_project_id(), public.project_file_list(uuid) to authenticated;

-- The same as before, with the project's id.
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', e.employee_id, 'email', e.email,
    'start_date', e.start_date, 'project_id', p.id, 'project_name', p.name)
  from public.employees e join public.projects p on p.id = e.project_id
  where e.id = private.my_employee_id()
$$;
