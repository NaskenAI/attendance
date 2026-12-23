-- What Supabase provided around the app's own schema: roles, the signed-in user, sign-in tables and file records.
-- Neon's Data API creates authenticator, anonymous and authenticated when it is turned on, so turn it on first.

-- Nothing is reachable through the API unless a migration grants it.
alter default privileges revoke execute on functions from public;

do $$
declare
  name text;
begin
  foreach name in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = name) then
      execute format('create role %I nologin', name);
    end if;
  end loop;
end
$$;
-- On Supabase it skips Row Level Security. The functions it may call are security definer, and 0003 covers the tables.
grant service_role to authenticator;

create schema extensions;
create extension btree_gist with schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema extensions, public to authenticated, service_role;

-- The signed-in user ----------------------------------------------------------
-- The same functions as Supabase's. They read a setting, which calendar_feed and morning_summaries change to read as one person.
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.jwt() returns jsonb
language sql stable set search_path = ''
as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid
language sql stable set search_path = ''
as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;

-- Sign-in ---------------------------------------------------------------------
-- Better Auth's tables (`better-auth` 1.7). Not reachable through the API. People keep the ids they had on Supabase.
create schema login;
create table login."user" (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique check (email = lower(email)),
  "emailVerified" boolean not null,
  image text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
create table login.session (
  id uuid primary key default gen_random_uuid(),
  "expiresAt" timestamptz not null,
  token text not null unique,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" uuid not null references login."user" (id) on delete cascade
);
create index "session_userId_idx" on login.session ("userId");
create table login.account (
  id uuid primary key default gen_random_uuid(),
  "accountId" text not null,
  "providerId" text not null,
  "userId" uuid not null references login."user" (id) on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  unique ("providerId", "accountId")
);
create index "account_userId_idx" on login.account ("userId");
create table login.verification (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  value text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
create index verification_identifier_idx on login.verification (identifier);

-- Files -----------------------------------------------------------------------
-- One row for each file in the private buckets, so the rules on who may add and read them stay here.
create schema storage;
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null check (bucket_id in ('feedback', 'knowledge')),
  name text not null,
  owner uuid,
  owner_id text,
  metadata jsonb,
  created_at timestamptz not null default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[]
language sql immutable set search_path = ''
as $$ select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated;
grant execute on function storage.foldername(text) to authenticated;
grant select, insert on storage.objects to authenticated;

-- The access rules are many small functions, and compiling them takes seconds where running them takes milliseconds.
do $$ begin execute format('alter database %I set jit = off', current_database()); end $$;
