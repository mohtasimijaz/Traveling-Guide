-- Google Places as a gap-filler. Phones never hold the Google key: they call the `google-places`
-- Edge Function, which checks the daily cap below before every call to Google. Run once in the
-- Supabase SQL editor after 20261102000000_cities.sql. Safe to run again.

-- On/off switch and daily cap, changed from the admin website (Settings).
insert into public.app_settings (key, value) values ('google', jsonb_build_object('enabled', true, 'daily_cap', 150))
on conflict (key) do nothing;

-- One row per day (Pakistan time) with the number of Google calls made.
create table if not exists public.google_usage (
  day date primary key,
  calls integer not null default 0 check (calls >= 0)
);

alter table public.google_usage enable row level security;
drop policy if exists google_usage_admin_read on public.google_usage;
create policy google_usage_admin_read on public.google_usage for select using (public.is_admin());
grant select on public.google_usage to authenticated;

-- Takes one call from today's allowance. Returns false (and takes nothing) when Google is switched
-- off or today's cap is used up. Atomic, so many phones at once can't overshoot the cap.
create or replace function public.google_usage_take()
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  s jsonb;
  cap integer;
  today date := (now() at time zone 'Asia/Karachi')::date;
  used integer;
begin
  select value into s from app_settings where key = 'google';
  if s is null or coalesce((s->>'enabled')::boolean, false) is not true then
    return false;
  end if;
  cap := least(greatest(coalesce((s->>'daily_cap')::integer, 0), 0), 100000);
  insert into google_usage (day, calls) values (today, 0) on conflict (day) do nothing;
  update google_usage set calls = calls + 1 where day = today and calls < cap returning calls into used;
  return used is not null;
end;
$$;

revoke execute on function public.google_usage_take from public, anon, authenticated;
grant execute on function public.google_usage_take to service_role;
