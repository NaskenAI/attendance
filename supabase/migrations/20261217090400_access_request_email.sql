-- Lets the app email the super admin once about each new access request.

alter table public.profiles add column request_notified_at timestamptz;

-- Returns what the email needs the first time a pending user calls it, and
-- nothing after that, so one person cannot cause repeated emails.
create function public.claim_request_notification()
returns table (recipient text, requester_email text, requester_name text)
language sql security definer set search_path = ''
as $$
  update public.profiles
  set request_notified_at = now()
  where id = auth.uid() and role = 'pending' and request_notified_at is null
  returning private.super_admin_email(), email, full_name
$$;

revoke execute on function public.claim_request_notification() from public, anon;
grant execute on function public.claim_request_notification() to authenticated;
