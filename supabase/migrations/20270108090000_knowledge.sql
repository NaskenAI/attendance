-- Knowledge: the company's rules, best practices and how-tos. Pages are for everyone ("Company") or for one project.
-- Every published version is kept. Employees write drafts and suggest edits; the Owner, managers and a project's tech
-- leads publish. Nothing here is ever deleted, and nothing is seeded.

-- Who reads: a company page, anyone who still works here; a project page, that project's people, its managers and
-- tech leads, and the Owner. People who have left lose access on their last working day, through these helpers.
create function private.reads_knowledge(p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when p_project_id is null then private.is_member()
    else private.can_view_project(p_project_id)
      or exists (select 1 from public.employees e where e.id = private.my_employee_id() and e.project_id = p_project_id)
  end
$$;

-- Who publishes: company pages, the Owner and managers; a project's pages, the Owner, the managers with access to it
-- and its tech leads. A manager of another project neither publishes there nor sees its drafts.
create function private.publishes_knowledge(p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select case when p_project_id is null then private.is_admin() else private.can_view_project(p_project_id) end $$;

create table public.knowledge_sections (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> '' and char_length(title) <= 80),
  position integer not null default 0,
  archived boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.knowledge_pages (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.knowledge_sections (id),
  -- Empty: a company page.
  project_id uuid references public.projects (id),
  title text not null check (btrim(title) <> '' and char_length(title) <= 150),
  body text not null default '' check (char_length(body) <= 100000),
  version integer not null default 1,
  -- The version people confirm against. "Changed the rules" moves it; a small fix doesn't.
  rules_version integer not null default 1,
  emailed_rules_version integer not null default 0,
  archived boolean not null default false,
  position integer not null default 0,
  required text check (required in ('everyone', 'project')),
  required_project_id uuid references public.projects (id),
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((required = 'project') = (required_project_id is not null)),
  check (project_id is null or required_project_id is null or required_project_id = project_id)
);
create index knowledge_pages_section_idx on public.knowledge_pages (section_id, position);
create index knowledge_pages_project_idx on public.knowledge_pages (project_id);

create table public.knowledge_versions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.knowledge_pages (id),
  number integer not null,
  title text not null,
  body text not null,
  change text not null check (change in ('created', 'small_fix', 'rules_changed')),
  note text check (char_length(note) <= 500),
  restored_from integer,
  suggestion_id uuid,
  -- Who wrote it, and who published it: the same person unless it came from a suggestion.
  author_id uuid references public.profiles (id) on delete set null,
  published_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (page_id, number)
);
create index knowledge_versions_recent_idx on public.knowledge_versions (created_at desc);

create table public.knowledge_drafts (
  id uuid primary key default gen_random_uuid(),
  -- Empty: a new page. Otherwise a suggested edit, a full copy of that page with the writer's changes.
  page_id uuid references public.knowledge_pages (id),
  base_version integer,
  section_id uuid not null references public.knowledge_sections (id),
  project_id uuid references public.projects (id),
  title text not null check (btrim(title) <> '' and char_length(title) <= 150),
  body text not null default '' check (char_length(body) <= 100000),
  note text check (char_length(note) <= 1000),
  writer_id uuid references public.profiles (id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'changes_requested', 'published', 'declined')),
  review_note text check (char_length(review_note) <= 1000),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  published_page_id uuid references public.knowledge_pages (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'declined' or btrim(coalesce(review_note, '')) <> '')
);
create index knowledge_drafts_writer_idx on public.knowledge_drafts (writer_id, updated_at desc);
create index knowledge_drafts_review_idx on public.knowledge_drafts (status, updated_at) where status = 'submitted';

create table public.knowledge_confirmations (
  page_id uuid not null references public.knowledge_pages (id),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  version integer not null,
  confirmed_at timestamptz not null default now(),
  primary key (page_id, profile_id, version)
);

create table public.knowledge_questions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.knowledge_pages (id),
  asker_id uuid references public.profiles (id) on delete set null,
  body text not null check (btrim(body) <> '' and char_length(body) <= 2000),
  created_at timestamptz not null default now()
);
create index knowledge_questions_page_idx on public.knowledge_questions (page_id, created_at);

create table public.knowledge_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.knowledge_questions (id),
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (btrim(body) <> '' and char_length(body) <= 4000),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  -- The page version the answer was folded into.
  folded_version integer,
  created_at timestamptz not null default now()
);
create index knowledge_answers_question_idx on public.knowledge_answers (question_id, created_at);

create function private.sees_knowledge_page(p_page_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.knowledge_pages p
    where p.id = p_page_id and private.reads_knowledge(p.project_id) and (not p.archived or private.publishes_knowledge(p.project_id))
  )
$$;

alter table public.knowledge_sections enable row level security;
alter table public.knowledge_pages enable row level security;
alter table public.knowledge_versions enable row level security;
alter table public.knowledge_drafts enable row level security;
alter table public.knowledge_confirmations enable row level security;
alter table public.knowledge_questions enable row level security;
alter table public.knowledge_answers enable row level security;
revoke all on public.knowledge_sections, public.knowledge_pages, public.knowledge_versions, public.knowledge_drafts,
  public.knowledge_confirmations, public.knowledge_questions, public.knowledge_answers from anon, authenticated;
-- Reading only. Every change goes through the functions below.
grant select on public.knowledge_sections, public.knowledge_pages, public.knowledge_versions, public.knowledge_drafts,
  public.knowledge_confirmations, public.knowledge_questions, public.knowledge_answers to authenticated;

create policy "members read sections" on public.knowledge_sections for select to authenticated
  using ((select private.is_member()));
create policy "readers see pages" on public.knowledge_pages for select to authenticated
  using ((select private.sees_knowledge_page(id)));
create policy "readers see versions" on public.knowledge_versions for select to authenticated
  using ((select private.sees_knowledge_page(page_id)));
-- A draft is the writer's own until they send it; then the people who can publish there see it too.
create policy "writers and publishers see drafts" on public.knowledge_drafts for select to authenticated
  using (writer_id = (select auth.uid()) and (select private.reads_knowledge(project_id))
    or status <> 'draft' and (select private.publishes_knowledge(project_id)));
create policy "people see their own confirmations, publishers all" on public.knowledge_confirmations for select to authenticated
  using (profile_id = (select auth.uid()) and (select private.sees_knowledge_page(page_id))
    or exists (select 1 from public.knowledge_pages p where p.id = page_id and private.publishes_knowledge(p.project_id)));
create policy "readers see questions" on public.knowledge_questions for select to authenticated
  using ((select private.sees_knowledge_page(page_id)));
create policy "readers see answers" on public.knowledge_answers for select to authenticated
  using (exists (select 1 from public.knowledge_questions q where q.id = question_id and private.sees_knowledge_page(q.page_id)));

-- Images: PNG or JPEG up to 5 MB, in a private bucket, under "company/<writer>/" or "<project>/<writer>/". Read by
-- whoever reads that scope, through short-lived signed links. Nobody changes or deletes them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('knowledge', 'knowledge', false, 5242880, array['image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/png', 'image/jpeg'];

create function private.knowledge_image_scope(p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when (storage.foldername(p_name))[1] = 'company' then private.is_member()
    when (storage.foldername(p_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.reads_knowledge((storage.foldername(p_name))[1]::uuid)
    else false
  end
$$;
create policy "knowledge images go in the writer's own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'knowledge' and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.knowledge_image_scope(name));
create policy "knowledge images are read by whoever reads that scope" on storage.objects for select to authenticated
  using (bucket_id = 'knowledge' and private.knowledge_image_scope(name));

-- Who must confirm a required page: everyone still here with an account for a company-wide one (managers and the
-- Owner too), or the employees of one project.
create function private.knowledge_audience(p public.knowledge_pages) returns table (profile_id uuid)
language sql stable security definer set search_path = ''
as $$
  select distinct e.profile_id from public.employees e
  where p.required is not null and e.profile_id is not null and e.status = 'active'
    and (e.left_on is null or e.left_on >= private.org_today())
    and (case when p.required = 'project' then e.project_id = p.required_project_id
              when p.project_id is not null then e.project_id = p.project_id
              else true end)
  union
  select r.id from public.profiles r
  where p.required = 'everyone' and p.project_id is null and r.role in ('admin', 'super_admin')
    and (r.left_on is null or r.left_on >= private.org_today())
$$;

create function private.knowledge_confirmed(p public.knowledge_pages, p_profile_id uuid) returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select max(c.confirmed_at) from public.knowledge_confirmations c
  where c.page_id = p.id and c.profile_id = p_profile_id and c.version >= p.rules_version
$$;

create function private.knowledge_page_json(p public.knowledge_pages) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'section_id', p.section_id, 'section', s.title, 'project_id', p.project_id,
    'project', pr.name, 'version', p.version, 'archived', p.archived, 'position', p.position, 'required', p.required,
    'required_project_id', p.required_project_id, 'author', private.person_name(p.created_by),
    'updated_by', private.person_name(p.updated_by), 'updated_at', p.updated_at, 'created_at', p.created_at,
    'must_confirm', exists (select 1 from private.knowledge_audience(p) a where a.profile_id = auth.uid()),
    'confirmed_at', private.knowledge_confirmed(p, auth.uid())
  )
  from public.knowledge_sections s left join public.projects pr on pr.id = p.project_id
  where s.id = p.section_id
$$;

create function private.like_text(p_search text) returns text
language sql immutable set search_path = ''
as $$ select '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' $$;

-- /knowledge: required reading still to confirm, the sections in order with their company pages, each project's
-- pages under its name, and the last ten changes. With a search, only pages whose title or text matches.
create function public.knowledge_home(p_search text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  term text := nullif(btrim(p_search), '');
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'archived', s.archived, 'pages', coalesce((
        select jsonb_agg(private.knowledge_page_json(p) order by p.position, p.title)
        from public.knowledge_pages p
        where p.section_id = s.id and p.project_id is null and private.sees_knowledge_page(p.id)
          and (term is null or p.title ilike private.like_text(term) or p.body ilike private.like_text(term))
      ), '[]'::jsonb)) order by s.position, s.title)
      from public.knowledge_sections s where not s.archived or private.publishes_knowledge(null)
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'pages', pages) order by pr.name)
      from public.projects pr,
      lateral (
        select jsonb_agg(private.knowledge_page_json(p) order by s.position, p.position, p.title) as pages
        from public.knowledge_pages p join public.knowledge_sections s on s.id = p.section_id
        where p.project_id = pr.id and private.sees_knowledge_page(p.id)
          and (term is null or p.title ilike private.like_text(term) or p.body ilike private.like_text(term))
      ) found
      where pages is not null
    ), '[]'::jsonb),
    'required', coalesce((
      select jsonb_agg(private.knowledge_page_json(p) order by p.updated_at desc)
      from public.knowledge_pages p
      where p.required is not null and not p.archived and private.sees_knowledge_page(p.id)
        and exists (select 1 from private.knowledge_audience(p) a where a.profile_id = auth.uid())
        and private.knowledge_confirmed(p, auth.uid()) is null
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(r order by r->>'at' desc) from (
        select jsonb_build_object('page_id', v.page_id, 'title', p.title, 'project', pr.name, 'number', v.number,
          'change', v.change, 'by', private.person_name(coalesce(v.published_by, v.author_id)), 'at', v.created_at) as r
        from public.knowledge_versions v join public.knowledge_pages p on p.id = v.page_id
        left join public.projects pr on pr.id = p.project_id
        where not p.archived and private.sees_knowledge_page(p.id)
        order by v.created_at desc limit 10
      ) recent
    ), '[]'::jsonb),
    'manages_sections', private.publishes_knowledge(null),
    'publishes', private.publishes_knowledge(null) or exists (select 1 from public.projects pr where private.can_view_project(pr.id)),
    'to_review', (select count(*) from public.knowledge_drafts d where d.status = 'submitted' and private.publishes_knowledge(d.project_id))
  );
end
$$;

-- Where the viewer can write: company pages, and each project they read. And whether they publish there directly.
create function public.knowledge_scopes() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title) order by position, title)
      from public.knowledge_sections where not archived and private.is_member()), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'publishes', private.publishes_knowledge(p.id)) order by p.name)
      from public.projects p where not p.archived and private.reads_knowledge(p.id)), '[]'::jsonb),
    'publishes_company', private.publishes_knowledge(null)
  )
$$;

create function public.knowledge_page(p_page_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id;
  if p.id is null or not private.sees_knowledge_page(p.id) then
    return null;
  end if;
  return private.knowledge_page_json(p) || jsonb_build_object(
    'body', p.body,
    'can_publish', private.publishes_knowledge(p.project_id),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'by', private.person_name(q.asker_id), 'at', q.created_at,
        'answers', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'body', a.body, 'by', private.person_name(a.author_id),
          'at', a.created_at, 'accepted', a.accepted_at is not null, 'folded_version', a.folded_version) order by a.created_at)
          from public.knowledge_answers a where a.question_id = q.id), '[]'::jsonb)) order by q.created_at)
      from public.knowledge_questions q where q.page_id = p.id
    ), '[]'::jsonb)
  );
end
$$;

-- Every version, without the text; and one version with its text, for comparing.
create function public.knowledge_history(p_page_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when private.sees_knowledge_page(p_page_id) then coalesce((
    select jsonb_agg(jsonb_build_object('number', v.number, 'title', v.title, 'change', v.change, 'note', v.note,
      'restored_from', v.restored_from, 'from_suggestion', v.suggestion_id is not null,
      'author', private.person_name(v.author_id), 'published_by', private.person_name(v.published_by), 'at', v.created_at)
      order by v.number desc)
    from public.knowledge_versions v where v.page_id = p_page_id
  ), '[]'::jsonb) end
$$;

create function public.knowledge_version(p_page_id uuid, p_number integer) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('number', v.number, 'title', v.title, 'body', v.body, 'author', private.person_name(v.author_id), 'at', v.created_at)
  from public.knowledge_versions v where v.page_id = p_page_id and v.number = p_number and private.sees_knowledge_page(p_page_id)
$$;

create function private.lock_knowledge_page(p_page_id uuid) returns public.knowledge_pages
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id for update;
  if p.id is null or not private.sees_knowledge_page(p.id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if not private.publishes_knowledge(p.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return p;
end
$$;

-- Sections: the Owner and managers.
create function public.save_knowledge_section(p_section_id uuid, p_title text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  id uuid;
begin
  if not private.publishes_knowledge(null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_section_id is null then
    insert into public.knowledge_sections (title, position, created_by)
    values (btrim(p_title), coalesce((select max(position) + 1 from public.knowledge_sections), 0), auth.uid())
    returning knowledge_sections.id into id;
    return id;
  end if;
  update public.knowledge_sections set title = btrim(p_title), updated_at = now() where knowledge_sections.id = p_section_id
  returning knowledge_sections.id into id;
  if id is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

create function public.set_knowledge_section_archived(p_section_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.publishes_knowledge(null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.knowledge_sections set archived = p_archived, updated_at = now() where id = p_section_id;
  if not found then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
end
$$;

-- Moves a section, or a page within its section, one place up (-1) or down (1).
create function public.move_knowledge_section(p_section_id uuid, p_step integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  ids uuid[];
  at integer;
begin
  if not private.publishes_knowledge(null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('knowledge-sections'));
  select array_agg(id order by position, title) into ids from public.knowledge_sections;
  at := array_position(ids, p_section_id);
  if at is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if at + sign(p_step) between 1 and cardinality(ids) then
    ids[at] := ids[at + sign(p_step)];
    ids[at + sign(p_step)] := p_section_id;
  end if;
  update public.knowledge_sections s set position = o.n - 1 from unnest(ids) with ordinality as o(id, n) where s.id = o.id;
end
$$;

create function public.move_knowledge_page(p_page_id uuid, p_step integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  ids uuid[];
  at integer;
begin
  select array_agg(id order by position, title) into ids from public.knowledge_pages
  where section_id = p.section_id and project_id is not distinct from p.project_id;
  at := array_position(ids, p.id);
  if at + sign(p_step) between 1 and cardinality(ids) then
    ids[at] := ids[at + sign(p_step)];
    ids[at + sign(p_step)] := p.id;
  end if;
  update public.knowledge_pages k set position = o.n - 1 from unnest(ids) with ordinality as o(id, n) where k.id = o.id;
end
$$;

create function private.add_knowledge_version(
  p public.knowledge_pages, p_title text, p_body text, p_change text, p_note text, p_author uuid,
  p_restored_from integer default null, p_suggestion uuid default null
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  new_number integer := p.version + 1;
begin
  if p_change not in ('small_fix', 'rules_changed') then
    raise exception 'Choose small fix or changed the rules' using errcode = '22023';
  end if;
  insert into public.knowledge_versions (page_id, number, title, body, change, note, restored_from, suggestion_id, author_id, published_by)
  values (p.id, new_number, btrim(p_title), p_body, p_change, nullif(btrim(p_note), ''), p_restored_from, p_suggestion, p_author, auth.uid());
  update public.knowledge_pages set title = btrim(p_title), body = p_body, version = new_number,
    rules_version = case when p_change = 'rules_changed' then new_number else rules_version end,
    updated_by = p_author, updated_at = now()
  where id = p.id;
  return new_number;
end
$$;

-- A new page, published at once by someone who publishes there.
create function public.create_knowledge_page(p_section_id uuid, p_project_id uuid, p_title text, p_body text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  id uuid;
begin
  if not private.publishes_knowledge(p_project_id) or not private.reads_knowledge(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.knowledge_sections where knowledge_sections.id = p_section_id and not archived) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_pages (section_id, project_id, title, body, position, created_by, updated_by)
  values (p_section_id, p_project_id, btrim(p_title), coalesce(p_body, ''),
    coalesce((select max(position) + 1 from public.knowledge_pages where section_id = p_section_id), 0), auth.uid(), auth.uid())
  returning knowledge_pages.id into id;
  insert into public.knowledge_versions (page_id, number, title, body, change, author_id, published_by)
  values (id, 1, btrim(p_title), coalesce(p_body, ''), 'created', auth.uid(), auth.uid());
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

-- An edit by someone who publishes there. p_base is the version they started from, so two editors never overwrite
-- each other. p_answer marks a question's answer as folded into this version.
create function public.edit_knowledge_page(
  p_page_id uuid, p_title text, p_body text, p_change text, p_note text default null, p_base integer default null,
  p_answer uuid default null
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  new_number integer;
begin
  if p_base is not null and p_base <> p.version then
    raise exception 'Changed since you opened it' using errcode = 'PT409';
  end if;
  new_number := private.add_knowledge_version(p, p_title, coalesce(p_body, ''), p_change, p_note, auth.uid());
  if p_answer is not null then
    update public.knowledge_answers a set folded_version = new_number
    from public.knowledge_questions q where a.id = p_answer and q.id = a.question_id and q.page_id = p.id;
  end if;
  return new_number;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

-- Restoring makes a new version with the old text; nothing is overwritten.
create function public.restore_knowledge_version(p_page_id uuid, p_number integer, p_change text) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  old public.knowledge_versions;
begin
  select * into old from public.knowledge_versions where page_id = p.id and number = p_number;
  if old.id is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return private.add_knowledge_version(p, old.title, old.body, p_change, format('Restored version %s', p_number), auth.uid(), p_number);
end
$$;

create function public.set_knowledge_page_archived(p_page_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
begin
  update public.knowledge_pages set archived = p_archived, updated_by = auth.uid(), updated_at = now() where id = p.id;
end
$$;

-- Required reading for everyone, or for one project's people. Becoming required asks everyone to confirm the
-- current version.
create function public.set_knowledge_required(p_page_id uuid, p_required text, p_project_id uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  project uuid := case when p_required = 'project' then coalesce(p.project_id, p_project_id) end;
begin
  if p_required = 'project' and (project is null or not private.publishes_knowledge(project)) then
    raise exception 'Choose a project you publish for' using errcode = '22023';
  end if;
  update public.knowledge_pages set required = p_required, required_project_id = project,
    rules_version = case when p_required is not null and (p.required is distinct from p_required or p.required_project_id is distinct from project)
      then p.version else rules_version end,
    updated_at = now()
  where id = p.id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

create function public.confirm_knowledge_page(p_page_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id;
  if p.id is null or not private.sees_knowledge_page(p.id) or p.archived then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_confirmations (page_id, profile_id, version) values (p.id, auth.uid(), p.version)
  on conflict do nothing;
end
$$;

-- For people who publish there: who has confirmed the current rules and who hasn't.
create function public.knowledge_readers(p_page_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  p public.knowledge_pages;
begin
  select * into p from public.knowledge_pages where id = p_page_id;
  if p.id is null or not private.sees_knowledge_page(p.id) or not private.publishes_knowledge(p.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.profile_id, 'name', private.person_name(a.profile_id),
      'confirmed_at', private.knowledge_confirmed(p, a.profile_id)) order by private.person_name(a.profile_id))
    from private.knowledge_audience(p) a
  ), '[]'::jsonb);
end
$$;

-- Drafts and suggestions, by anyone who reads that scope.
create function public.save_knowledge_draft(
  p_draft_id uuid, p_page_id uuid, p_section_id uuid, p_project_id uuid, p_title text, p_body text, p_note text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d public.knowledge_drafts;
  p public.knowledge_pages;
  id uuid;
begin
  if p_draft_id is not null then
    select * into d from public.knowledge_drafts where knowledge_drafts.id = p_draft_id for update;
    if d.id is null or d.writer_id is distinct from auth.uid() or not private.reads_knowledge(d.project_id) then
      raise exception 'Not found' using errcode = 'P0002';
    end if;
    if d.status not in ('draft', 'changes_requested') then
      raise exception 'Already sent' using errcode = 'PT409';
    end if;
    update public.knowledge_drafts set title = btrim(p_title), body = coalesce(p_body, ''), note = nullif(btrim(p_note), ''),
      section_id = case when d.page_id is null then coalesce(p_section_id, section_id) else section_id end, updated_at = now()
    where knowledge_drafts.id = d.id;
    return d.id;
  end if;
  if p_page_id is not null then
    select * into p from public.knowledge_pages where knowledge_pages.id = p_page_id;
    if p.id is null or not private.sees_knowledge_page(p.id) then
      raise exception 'Not found' using errcode = 'P0002';
    end if;
  elsif not private.reads_knowledge(p_project_id) or not private.is_member()
    or not exists (select 1 from public.knowledge_sections where knowledge_sections.id = p_section_id and not archived) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.knowledge_drafts (page_id, base_version, section_id, project_id, title, body, note, writer_id)
  values (p.id, p.version, coalesce(p.section_id, p_section_id), case when p.id is null then p_project_id else p.project_id end,
    btrim(p_title), coalesce(p_body, ''), nullif(btrim(p_note), ''), auth.uid())
  returning knowledge_drafts.id into id;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

create function public.submit_knowledge_draft(p_draft_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.knowledge_drafts set status = 'submitted', updated_at = now()
  where id = p_draft_id and writer_id = auth.uid() and status in ('draft', 'changes_requested') and private.reads_knowledge(project_id);
  if not found then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
end
$$;

-- Publish, ask for changes, or decline with a reason. Publishing a suggestion makes a new version credited to its
-- writer; publishing a new page creates it. A suggestion written on an older version than the page's current one is
-- published only when the reviewer says "Publish anyway", so a newer edit is never overwritten unnoticed.
create function public.review_knowledge_draft(
  p_draft_id uuid, p_decision text, p_note text default null, p_change text default 'small_fix', p_anyway boolean default false
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d public.knowledge_drafts;
  p public.knowledge_pages;
  page uuid;
begin
  select * into d from public.knowledge_drafts where id = p_draft_id for update;
  if d.id is null or d.status <> 'submitted' or not private.publishes_knowledge(d.project_id) or not private.reads_knowledge(d.project_id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if p_decision in ('changes', 'decline') and btrim(coalesce(p_note, '')) = '' then
    raise exception 'Say why' using errcode = '22023';
  end if;
  if p_decision = 'publish' then
    if d.page_id is null then
      insert into public.knowledge_pages (section_id, project_id, title, body, position, created_by, updated_by)
      values (d.section_id, d.project_id, d.title, d.body,
        coalesce((select max(position) + 1 from public.knowledge_pages where section_id = d.section_id), 0), d.writer_id, d.writer_id)
      returning id into page;
      insert into public.knowledge_versions (page_id, number, title, body, change, suggestion_id, author_id, published_by)
      values (page, 1, d.title, d.body, 'created', d.id, d.writer_id, auth.uid());
    else
      select * into p from public.knowledge_pages where id = d.page_id for update;
      if d.base_version < p.version and not coalesce(p_anyway, false) then
        raise exception 'The page changed since this suggestion was written' using errcode = 'PT409';
      end if;
      perform private.add_knowledge_version(p, d.title, d.body, p_change, d.note, d.writer_id, null, d.id);
      page := p.id;
    end if;
  elsif p_decision not in ('changes', 'decline') then
    raise exception 'Not valid' using errcode = '22023';
  end if;
  update public.knowledge_drafts set
    status = case p_decision when 'publish' then 'published' when 'changes' then 'changes_requested' else 'declined' end,
    review_note = nullif(btrim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now(), published_page_id = page, updated_at = now()
  where id = d.id;
  return page;
end
$$;

create function private.knowledge_draft_json(d public.knowledge_drafts) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', d.id, 'page_id', d.page_id, 'base_version', d.base_version, 'section_id', d.section_id,
    'section', (select title from public.knowledge_sections where id = d.section_id), 'project_id', d.project_id,
    'project', (select name from public.projects where id = d.project_id), 'title', d.title, 'note', d.note,
    'status', d.status, 'review_note', d.review_note, 'reviewed_by', private.person_name(d.reviewed_by),
    'reviewed_at', d.reviewed_at, 'writer', private.person_name(d.writer_id), 'mine', d.writer_id = auth.uid(),
    'published_page_id', d.published_page_id, 'created_at', d.created_at, 'updated_at', d.updated_at)
$$;

create function public.knowledge_draft(p_draft_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.knowledge_draft_json(d) || jsonb_build_object(
    'body', d.body,
    'can_review', d.status = 'submitted' and private.publishes_knowledge(d.project_id),
    -- What it changes: the page as it is now.
    'current', (select jsonb_build_object('title', p.title, 'body', p.body, 'version', p.version) from public.knowledge_pages p where p.id = d.page_id))
  from public.knowledge_drafts d
  where d.id = p_draft_id and (d.writer_id = auth.uid() and private.reads_knowledge(d.project_id)
    or d.status <> 'draft' and private.publishes_knowledge(d.project_id))
$$;

create function public.my_knowledge_drafts() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(private.knowledge_draft_json(d) order by d.updated_at desc), '[]'::jsonb)
  from public.knowledge_drafts d where d.writer_id = auth.uid() and private.reads_knowledge(d.project_id)
$$;

create function public.knowledge_to_review() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(private.knowledge_draft_json(d) order by d.updated_at), '[]'::jsonb)
  from public.knowledge_drafts d where d.status = 'submitted' and private.publishes_knowledge(d.project_id) and private.reads_knowledge(d.project_id)
$$;

-- Questions: anyone who sees the page asks and answers; people who publish there accept an answer.
create function public.ask_knowledge_question(p_page_id uuid, p_body text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  id uuid;
begin
  if not private.sees_knowledge_page(p_page_id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_questions (page_id, asker_id, body) values (p_page_id, auth.uid(), btrim(p_body))
  returning knowledge_questions.id into id;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

create function public.answer_knowledge_question(p_question_id uuid, p_body text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  id uuid;
begin
  if not exists (select 1 from public.knowledge_questions q where q.id = p_question_id and private.sees_knowledge_page(q.page_id)) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  insert into public.knowledge_answers (question_id, author_id, body) values (p_question_id, auth.uid(), btrim(p_body))
  returning knowledge_answers.id into id;
  return id;
exception
  when check_violation then raise exception 'Not valid' using errcode = '22023';
end
$$;

create function public.accept_knowledge_answer(p_answer_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  page uuid;
begin
  select q.page_id into page from public.knowledge_answers a join public.knowledge_questions q on q.id = a.question_id where a.id = p_answer_id;
  if page is null or not private.sees_knowledge_page(page) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  perform private.lock_knowledge_page(page);
  update public.knowledge_answers set accepted_at = coalesce(accepted_at, now()), accepted_by = coalesce(accepted_by, auth.uid())
  where id = p_answer_id;
end
$$;

-- After a required page is published or its rules change, once per such version: the people to email, within what
-- is left of today's limit, each recorded so the limit counts it. Not the person publishing.
create function public.claim_knowledge_emails(p_page_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p public.knowledge_pages := private.lock_knowledge_page(p_page_id);
  people jsonb;
begin
  if p.required is null or p.archived or p.emailed_rules_version >= p.rules_version then
    return '[]'::jsonb;
  end if;
  perform pg_advisory_xact_lock(hashtext('knowledge-emails'));
  update public.knowledge_pages set emailed_rules_version = p.rules_version where id = p.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'email', r.email)), '[]'::jsonb) into people
  from (
    select r.id, r.email from private.knowledge_audience(p) a join public.profiles r on r.id = a.profile_id
    where r.email is not null and r.id <> auth.uid()
    order by r.id limit greatest(private.emails_left_today(), 0)
  ) r;
  insert into public.audit_log (actor_id, action, entity, entity_id, related_id)
  select auth.uid(), 'knowledge.emailed', 'knowledge_page', p.id, (x->>'id')::uuid from jsonb_array_elements(people) x;
  return people;
end
$$;

-- Every kind of email counts against the daily limit. The same text as the work items and feedback changes.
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

revoke execute on function private.reads_knowledge(uuid), private.publishes_knowledge(uuid), private.sees_knowledge_page(uuid),
  private.knowledge_image_scope(text), private.knowledge_audience(public.knowledge_pages),
  private.knowledge_confirmed(public.knowledge_pages, uuid), private.knowledge_page_json(public.knowledge_pages),
  private.like_text(text), private.lock_knowledge_page(uuid),
  private.add_knowledge_version(public.knowledge_pages, text, text, text, text, uuid, integer, uuid),
  private.knowledge_draft_json(public.knowledge_drafts),
  public.knowledge_home(text), public.knowledge_scopes(), public.knowledge_page(uuid), public.knowledge_history(uuid),
  public.knowledge_version(uuid, integer), public.save_knowledge_section(uuid, text), public.set_knowledge_section_archived(uuid, boolean),
  public.move_knowledge_section(uuid, integer), public.move_knowledge_page(uuid, integer),
  public.create_knowledge_page(uuid, uuid, text, text), public.edit_knowledge_page(uuid, text, text, text, text, integer, uuid),
  public.restore_knowledge_version(uuid, integer, text), public.set_knowledge_page_archived(uuid, boolean),
  public.set_knowledge_required(uuid, text, uuid), public.confirm_knowledge_page(uuid), public.knowledge_readers(uuid),
  public.save_knowledge_draft(uuid, uuid, uuid, uuid, text, text, text), public.submit_knowledge_draft(uuid),
  public.review_knowledge_draft(uuid, text, text, text, boolean), public.knowledge_draft(uuid), public.my_knowledge_drafts(),
  public.knowledge_to_review(), public.ask_knowledge_question(uuid, text), public.answer_knowledge_question(uuid, text),
  public.accept_knowledge_answer(uuid), public.claim_knowledge_emails(uuid)
  from public, anon;
-- The row and storage policies call these as the reader.
grant execute on function private.reads_knowledge(uuid), private.publishes_knowledge(uuid), private.sees_knowledge_page(uuid),
  private.knowledge_image_scope(text) to authenticated;
grant execute on function public.knowledge_home(text), public.knowledge_scopes(), public.knowledge_page(uuid), public.knowledge_history(uuid),
  public.knowledge_version(uuid, integer), public.save_knowledge_section(uuid, text), public.set_knowledge_section_archived(uuid, boolean),
  public.move_knowledge_section(uuid, integer), public.move_knowledge_page(uuid, integer),
  public.create_knowledge_page(uuid, uuid, text, text), public.edit_knowledge_page(uuid, text, text, text, text, integer, uuid),
  public.restore_knowledge_version(uuid, integer, text), public.set_knowledge_page_archived(uuid, boolean),
  public.set_knowledge_required(uuid, text, uuid), public.confirm_knowledge_page(uuid), public.knowledge_readers(uuid),
  public.save_knowledge_draft(uuid, uuid, uuid, uuid, text, text, text), public.submit_knowledge_draft(uuid),
  public.review_knowledge_draft(uuid, text, text, text, boolean), public.knowledge_draft(uuid), public.my_knowledge_drafts(),
  public.knowledge_to_review(), public.ask_knowledge_question(uuid, text), public.answer_knowledge_question(uuid, text),
  public.accept_knowledge_answer(uuid), public.claim_knowledge_emails(uuid)
  to authenticated;
