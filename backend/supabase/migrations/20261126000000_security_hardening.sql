-- Security hardening from the 26 Nov 2026 audit. Run once in the Supabase SQL editor after the
-- earlier migrations. Safe to run again. Nothing here removes places, reviews, photos or reports.

-- ---------------------------------------------------------------------------
-- 1. A price is confirmed by three different PEOPLE, not three reports.
--    Before: one user could report the same price on three different days and confirm it alone.
--    Now each user's latest report from the last 180 days counts once.
-- ---------------------------------------------------------------------------

create or replace function public.recompute_place_price(p_place_id text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_median double precision;
  v_agree integer;
  v_lo double precision;
  v_hi double precision;
  v_category text;
  v_locked boolean;
begin
  select category, price_locked into v_category, v_locked from places where id = p_place_id;
  if v_category is null or v_locked then
    return;
  end if;

  -- Each person's latest report counts once.
  with latest as (
    select distinct on (user_id) amount
    from price_reports
    where place_id = p_place_id and status <> 'rejected' and created_at > now() - interval '180 days'
    order by user_id, created_at desc, id desc
  )
  select percentile_cont(0.5) within group (order by amount) into v_median from latest;
  if v_median is null then
    return;
  end if;

  with latest as (
    select distinct on (user_id) amount
    from price_reports
    where place_id = p_place_id and status <> 'rejected' and created_at > now() - interval '180 days'
    order by user_id, created_at desc, id desc
  )
  select count(*),
         percentile_cont(0.25) within group (order by amount),
         percentile_cont(0.75) within group (order by amount)
    into v_agree, v_lo, v_hi
  from latest
  where abs(amount - v_median) <= v_median * 0.35;

  if v_agree >= 3 then
    update places set
      price_min = (round(v_lo / 50) * 50)::integer,
      price_max = (round(v_hi / 50) * 50)::integer,
      price_band = band_of(v_median::integer, v_category),
      price_status = 'confirmed',
      price_confirmations = v_agree
    where id = p_place_id;
  end if;
end;
$$;

revoke execute on function public.recompute_place_price from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Profiles: public names are no longer the start of people's email addresses, and who is an
--    admin is no longer public.
-- ---------------------------------------------------------------------------

-- Only the id and the display name can be read through the API (reviews show the author's name).
-- is_admin stays private: the app and admin site ask public.is_admin() instead.
revoke select on public.profiles from anon, authenticated;
grant select (id, display_name) on public.profiles to anon, authenticated;

-- New sign-ups are shown as "Visitor" instead of the part of their email before the @.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, 'Visitor')
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Existing users whose public name is still their email prefix (nobody can change it in the app)
-- become "Visitor" too. Names set by hand in the SQL editor are kept.
update public.profiles p
set display_name = 'Visitor'
from auth.users u
where u.id = p.id
  and p.display_name = left(split_part(coalesce(u.email, 'Visitor'), '@', 1), 60);

-- The admin website's "User activity" page shows who did what: admins get the emails from here.
create or replace function public.admin_user_emails(p_ids uuid[])
returns table (id uuid, email text)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text
    from auth.users u
    where u.id = any (p_ids[1:500]);
end;
$$;

revoke execute on function public.admin_user_emails from public, anon;
grant execute on function public.admin_user_emails to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Daily limits on what one signed-in account can send, so a single account cannot flood the
--    review queue or the storage bucket. Admins are not limited.
-- ---------------------------------------------------------------------------

create or replace function public.limit_per_user_per_day()
returns trigger
language plpgsql
as $$
declare
  cap integer := tg_argv[0]::integer;
  sent integer;
begin
  if current_user not in ('anon', 'authenticated') or public.is_admin() then
    return new;
  end if;
  -- Table and schema names come from the trigger itself, never from the caller.
  execute format('select count(*) from %I.%I where user_id = $1 and created_at > now() - interval ''1 day''',
                 tg_table_schema, tg_table_name)
    into sent using auth.uid();
  if sent >= cap then
    raise exception 'daily limit reached, try again tomorrow' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists photos_daily_limit on public.photos;
create trigger photos_daily_limit before insert on public.photos
  for each row execute function public.limit_per_user_per_day(30);

drop trigger if exists feedback_daily_limit on public.place_feedback;
create trigger feedback_daily_limit before insert on public.place_feedback
  for each row execute function public.limit_per_user_per_day(30);

drop trigger if exists submissions_daily_limit on public.place_submissions;
create trigger submissions_daily_limit before insert on public.place_submissions
  for each row execute function public.limit_per_user_per_day(20);

drop trigger if exists price_reports_daily_limit on public.price_reports;
create trigger price_reports_daily_limit before insert on public.price_reports
  for each row execute function public.limit_per_user_per_day(100);

-- Activity tracking is open to phones that are not signed in, so it is limited per device:
-- far more than a person tapping around (300 a minute), far less than a script flooding the table.
create or replace function public.activity_rate_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  recent integer;
begin
  select count(*) into recent
  from activity_events
  where device_id = new.device_id and created_at > now() - interval '1 minute';
  if recent >= 300 then
    raise exception 'too many events from this device' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.activity_rate_limit from public, anon, authenticated;

drop trigger if exists activity_events_rate on public.activity_events;
create trigger activity_events_rate before insert on public.activity_events
  for each row execute function public.activity_rate_limit();
