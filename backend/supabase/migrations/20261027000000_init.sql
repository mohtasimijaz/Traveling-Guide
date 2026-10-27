-- Karachi Guide database schema.
-- Runs on a free Supabase project (Postgres 15+). Paste into the SQL editor or use `supabase db push`.
-- Distances use a plain haversine function plus a lat/lng box filter, so PostGIS is not required.

create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.haversine_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql immutable parallel safe
as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )))
$$;

-- Price bands in PKR: food per person, stays per night. Mirrors app/src/lib/price.ts.
create or replace function public.band_of(amount integer, category text)
returns smallint
language sql immutable parallel safe
as $$
  select case
    when category = 'stay' then case when amount < 6000 then 1 when amount < 15000 then 2 when amount < 30000 then 3 else 4 end
    else case when amount < 1000 then 1 when amount < 2500 then 2 when amount < 5000 then 3 else 4 end
  end::smallint
$$;

-- ---------------------------------------------------------------------------
-- Profiles (one per signed-in user)
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

-- New sign-ups get a profile named after the part of their email before the @.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(split_part(coalesce(new.email, 'Visitor'), '@', 1), 60))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- App users may rename themselves but never make themselves admin. The SQL editor and the
-- service role (not "anon"/"authenticated") can, which is how the first admin is created.
create or replace function public.protect_admin_flag()
returns trigger
language plpgsql
as $$
begin
  if new.is_admin is distinct from old.is_admin
     and current_user in ('anon', 'authenticated')
     and not public.is_admin() then
    raise exception 'only admins can change admin status';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_admin
  before update on public.profiles
  for each row execute function public.protect_admin_flag();

-- ---------------------------------------------------------------------------
-- Places
-- ---------------------------------------------------------------------------

create table public.places (
  id text primary key,
  name text not null check (char_length(name) between 1 and 120),
  category text not null check (category in ('eat', 'stay', 'visit', 'need')),
  kind text not null default 'place',
  cuisine text,
  brand text,
  area text,
  address text,
  phone text,
  website text,
  opening_hours text,
  price_band smallint check (price_band between 1 and 4),
  price_min integer check (price_min >= 0),
  price_max integer check (price_max >= 0),
  price_status text not null default 'unknown' check (price_status in ('unknown', 'estimated', 'confirmed')),
  price_confirmations integer not null default 0,
  -- Set when an admin edits the price by hand; user reports then no longer change it.
  price_locked boolean not null default false,
  free boolean not null default false,
  photo_url text,
  photo_credit text,
  wikidata text,
  tips text check (char_length(tips) <= 500),
  rating_avg numeric(3, 2),
  rating_count integer not null default 0,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  source text not null default 'osm',
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index places_lat_lng_idx on public.places (lat, lng);
create index places_category_idx on public.places (category);
create index places_name_trgm_idx on public.places using gin (lower(name) gin_trgm_ops);
create index places_cuisine_trgm_idx on public.places using gin (lower(coalesce(cuisine, '')) gin_trgm_ops);
create index places_brand_trgm_idx on public.places using gin (lower(coalesce(brand, '')) gin_trgm_ops);
create index places_kind_idx on public.places (lower(kind));

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger places_touch before update on public.places for each row execute function public.touch_updated_at();

-- Places within a radius, nearest first. The box filter uses the lat/lng index; haversine trims the corners.
create or replace function public.nearby_places(
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 3000,
  p_category text default null,
  p_max_band integer default null,
  p_limit integer default 200
)
returns setof public.places
language sql stable
as $$
  with box as (
    select
      least(greatest(p_radius_m, 50), 30000) / 111320.0 as dlat,
      least(greatest(p_radius_m, 50), 30000) / (111320.0 * greatest(cos(radians(p_lat)), 0.01)) as dlng
  )
  select p.*
  from public.places p, box
  where not p.is_hidden
    and p.lat between p_lat - box.dlat and p_lat + box.dlat
    and p.lng between p_lng - box.dlng and p_lng + box.dlng
    and public.haversine_m(p_lat, p_lng, p.lat, p.lng) <= least(greatest(p_radius_m, 50), 30000)
    and (p_category is null or p.category = p_category)
    and (p_max_band is null or p.free or p.price_band is null or p.category not in ('eat', 'stay') or p.price_band <= p_max_band)
  order by public.haversine_m(p_lat, p_lng, p.lat, p.lng)
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

-- Fuzzy name/type search across all of Karachi, best match first, then nearest.
create or replace function public.search_places(
  p_query text,
  p_lat double precision default 24.8607,
  p_lng double precision default 67.0292,
  p_limit integer default 60
)
returns setof public.places
language sql stable
as $$
  with q as (select lower(trim(left(coalesce(p_query, ''), 100))) as t)
  select p.*
  from public.places p, q
  where not p.is_hidden
    and length(q.t) > 0
    and (
      lower(p.name) like '%' || q.t || '%'
      or lower(p.name) % q.t
      or lower(coalesce(p.cuisine, '')) like '%' || q.t || '%'
      or lower(p.kind) = q.t
      or lower(coalesce(p.brand, '')) like '%' || q.t || '%'
    )
  order by
    (lower(p.name) = q.t) desc,
    (lower(p.name) like q.t || '%') desc,
    similarity(lower(p.name), q.t) desc,
    public.haversine_m(p_lat, p_lng, p.lat, p.lng)
  limit least(greatest(coalesce(p_limit, 60), 1), 200)
$$;

-- Bulk upsert used by the import script (service role only). Refreshes OpenStreetMap fields but never
-- overwrites confirmed prices, admin-locked prices, admin tips, ratings or hidden flags.
create or replace function public.import_places(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  n integer;
begin
  insert into places as p (id, name, category, kind, cuisine, brand, area, address, phone, website, opening_hours,
                           price_band, price_status, free, photo_url, photo_credit, wikidata, lat, lng, source)
  select r.id, r.name, r.category, coalesce(r.kind, 'place'), r.cuisine, r.brand, r.area, r.address, r.phone, r.website,
         r.opening_hours, r.price_band, coalesce(r.price_status, 'unknown'), coalesce(r.free, false), r.photo_url,
         r.photo_credit, r.wikidata, r.lat, r.lng, coalesce(r.source, 'osm')
  from jsonb_to_recordset(p_rows) as r(
    id text, name text, category text, kind text, cuisine text, brand text, area text, address text, phone text,
    website text, opening_hours text, price_band smallint, price_status text, free boolean, photo_url text,
    photo_credit text, wikidata text, lat double precision, lng double precision, source text)
  where r.id is not null and r.name is not null and r.lat is not null and r.lng is not null
  on conflict (id) do update set
    name = excluded.name,
    category = excluded.category,
    kind = excluded.kind,
    cuisine = excluded.cuisine,
    brand = excluded.brand,
    area = excluded.area,
    address = coalesce(excluded.address, p.address),
    phone = coalesce(excluded.phone, p.phone),
    website = coalesce(excluded.website, p.website),
    opening_hours = coalesce(excluded.opening_hours, p.opening_hours),
    price_band = case when p.price_status = 'confirmed' or p.price_locked then p.price_band else excluded.price_band end,
    price_status = case when p.price_status = 'confirmed' or p.price_locked then p.price_status else excluded.price_status end,
    free = case when p.price_locked then p.free else excluded.free end,
    photo_url = coalesce(p.photo_url, excluded.photo_url),
    photo_credit = case when p.photo_url is null then excluded.photo_credit else p.photo_credit end,
    wikidata = excluded.wikidata,
    lat = excluded.lat,
    lng = excluded.lng;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Price reports: 3 agreeing reports confirm a price automatically
-- ---------------------------------------------------------------------------

create table public.price_reports (
  id bigint generated always as identity primary key,
  place_id text not null references public.places (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount integer not null check (amount between 50 and 500000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index price_reports_place_idx on public.price_reports (place_id, created_at desc);

-- One report per user per place per day keeps one person from confirming a price alone.
create unique index price_reports_one_per_day on public.price_reports (place_id, user_id, ((created_at at time zone 'UTC')::date));

-- Mirrors summarizeReports() in app/src/lib/price.ts: median, agreeing = within 35% of median,
-- confirmed when at least 3 agree; range = 25th–75th percentile of the agreeing reports, rounded to Rs 50.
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

  select percentile_cont(0.5) within group (order by amount) into v_median
  from price_reports
  where place_id = p_place_id and status <> 'rejected' and created_at > now() - interval '180 days';

  if v_median is null then
    return;
  end if;

  select count(*),
         percentile_cont(0.25) within group (order by amount),
         percentile_cont(0.75) within group (order by amount)
    into v_agree, v_lo, v_hi
  from price_reports
  where place_id = p_place_id and status <> 'rejected' and created_at > now() - interval '180 days'
    and abs(amount - v_median) <= v_median * 0.35;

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

create or replace function public.price_reports_after_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.recompute_place_price(coalesce(new.place_id, old.place_id));
  return null;
end;
$$;

create trigger price_reports_recompute
  after insert or update of status on public.price_reports
  for each row execute function public.price_reports_after_change();

-- ---------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------

create table public.reviews (
  id bigint generated always as identity primary key,
  place_id text not null references public.places (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 500),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (place_id, user_id)
);

create or replace function public.reviews_after_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_place text := coalesce(new.place_id, old.place_id);
begin
  update places p set
    rating_avg = s.avg,
    rating_count = s.cnt
  from (
    select round(avg(rating)::numeric, 2) as avg, count(*)::integer as cnt
    from reviews where place_id = v_place and not is_hidden
  ) s
  where p.id = v_place;
  return null;
end;
$$;

create trigger reviews_rating
  after insert or update or delete on public.reviews
  for each row execute function public.reviews_after_change();

-- Authors may edit their rating and comment, but not un-hide a moderated review or move it.
create or replace function public.protect_review()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin()
     and (new.is_hidden is distinct from old.is_hidden
          or new.user_id is distinct from old.user_id
          or new.place_id is distinct from old.place_id) then
    raise exception 'only admins can moderate reviews';
  end if;
  return new;
end;
$$;

create trigger reviews_protect
  before update on public.reviews
  for each row execute function public.protect_review();

-- ---------------------------------------------------------------------------
-- Photos, feedback, submissions, favourites, events
-- ---------------------------------------------------------------------------

create table public.photos (
  id bigint generated always as identity primary key,
  place_id text not null references public.places (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  storage_path text not null check (char_length(storage_path) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);
create index photos_place_idx on public.photos (place_id, status);

create table public.place_feedback (
  id bigint generated always as identity primary key,
  place_id text not null references public.places (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('closed', 'hours', 'location', 'other')),
  message text check (char_length(message) <= 500),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

create table public.place_submissions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  category text not null check (category in ('eat', 'stay', 'visit', 'need')),
  lat double precision not null check (lat between 24.5 and 25.5),
  lng double precision not null check (lng between 66.5 and 67.8),
  notes text check (char_length(notes) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create table public.favorites (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  place_id text not null references public.places (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, place_id)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  description text check (char_length(description) <= 1000),
  venue text not null,
  place_id text references public.places (id) on delete set null,
  lat double precision,
  lng double precision,
  starts_at timestamptz not null,
  ends_at timestamptz,
  price_text text,
  image_url text,
  is_published boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index events_starts_idx on public.events (starts_at);

-- ---------------------------------------------------------------------------
-- Activity tracking (written by the app, read only by admins)
-- ---------------------------------------------------------------------------

create table public.activity_events (
  id bigint generated always as identity primary key,
  type text not null check (type in ('app_open', 'search', 'view_place', 'navigate', 'call', 'save_place', 'filter', 'category', 'report_price', 'rate', 'add_photo', 'submit_place', 'view_event')),
  device_id text not null check (char_length(device_id) <= 64),
  user_id uuid references auth.users (id) on delete set null,
  query text check (char_length(query) <= 120),
  place_id text check (char_length(place_id) <= 80),
  payload jsonb check (pg_column_size(payload) <= 4000),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  created_at timestamptz not null default now()
);
create index activity_created_idx on public.activity_events (created_at desc);
create index activity_user_idx on public.activity_events (user_id, created_at desc);
create index activity_device_idx on public.activity_events (device_id, created_at desc);
create index activity_type_idx on public.activity_events (type, created_at desc);

-- A signed-in user can only log events as themselves; anonymous events carry no user id.
create or replace function public.activity_set_user()
returns trigger
language plpgsql
as $$
begin
  new.user_id := auth.uid();
  if new.created_at > now() + interval '5 minutes' or new.created_at < now() - interval '30 days' then
    new.created_at := now();
  end if;
  return new;
end;
$$;

create trigger activity_events_user before insert on public.activity_events for each row execute function public.activity_set_user();

-- ---------------------------------------------------------------------------
-- Admin reports
-- ---------------------------------------------------------------------------

create or replace function public.admin_dashboard(p_days integer default 7)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365)));
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'places', (select count(*) from places where not is_hidden),
    'confirmed_prices', (select count(*) from places where price_status = 'confirmed'),
    'devices', (select count(distinct device_id) from activity_events where created_at >= since),
    'users', (select count(distinct user_id) from activity_events where created_at >= since and user_id is not null),
    'searches', (select count(*) from activity_events where type = 'search' and created_at >= since),
    'navigations', (select count(*) from activity_events where type = 'navigate' and created_at >= since),
    'pending_prices', (select count(*) from price_reports where status = 'pending'),
    'pending_photos', (select count(*) from photos where status = 'pending'),
    'pending_places', (select count(*) from place_submissions where status = 'pending'),
    'open_feedback', (select count(*) from place_feedback where status = 'open'),
    'top_searches', coalesce((
      select jsonb_agg(jsonb_build_object('query', q, 'count', c) order by c desc)
      from (select lower(query) as q, count(*) as c from activity_events
            where type = 'search' and query is not null and created_at >= since
            group by lower(query) order by c desc limit 20) s), '[]'::jsonb),
    'top_places', coalesce((
      select jsonb_agg(jsonb_build_object('place_id', place_id, 'name', name, 'count', c) order by c desc)
      from (select a.place_id, max(p.name) as name, count(*) as c from activity_events a
            left join places p on p.id = a.place_id
            where a.type in ('view_place', 'navigate') and a.place_id is not null and a.created_at >= since
            group by a.place_id order by c desc limit 20) s), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d, 'events', c, 'devices', dv) order by d)
      from (select (created_at at time zone 'Asia/Karachi')::date as d, count(*) as c, count(distinct device_id) as dv
            from activity_events where created_at >= since group by 1) s), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.places enable row level security;
alter table public.price_reports enable row level security;
alter table public.reviews enable row level security;
alter table public.photos enable row level security;
alter table public.place_feedback enable row level security;
alter table public.place_submissions enable row level security;
alter table public.favorites enable row level security;
alter table public.events enable row level security;
alter table public.activity_events enable row level security;

create policy profiles_read on public.profiles for select using (true);
create policy profiles_update_self on public.profiles for update using (id = auth.uid() or public.is_admin());

create policy places_read on public.places for select using (not is_hidden or public.is_admin());
create policy places_admin_insert on public.places for insert with check (public.is_admin());
create policy places_admin_update on public.places for update using (public.is_admin());
create policy places_admin_delete on public.places for delete using (public.is_admin());

create policy price_reports_insert on public.price_reports for insert to authenticated with check (user_id = auth.uid() and status = 'pending');
create policy price_reports_read on public.price_reports for select using (user_id = auth.uid() or public.is_admin());
create policy price_reports_admin on public.price_reports for update using (public.is_admin());

create policy reviews_read on public.reviews for select using (not is_hidden or user_id = auth.uid() or public.is_admin());
create policy reviews_insert on public.reviews for insert to authenticated with check (user_id = auth.uid() and not is_hidden);
create policy reviews_update on public.reviews for update using (user_id = auth.uid() or public.is_admin()) with check (public.is_admin() or (user_id = auth.uid() and not is_hidden));
create policy reviews_delete on public.reviews for delete using (user_id = auth.uid() or public.is_admin());

create policy photos_read on public.photos for select using (status = 'approved' or user_id = auth.uid() or public.is_admin());
create policy photos_insert on public.photos for insert to authenticated with check (user_id = auth.uid() and status = 'pending');
create policy photos_admin on public.photos for update using (public.is_admin());
create policy photos_admin_delete on public.photos for delete using (public.is_admin());

create policy feedback_insert on public.place_feedback for insert to authenticated with check (user_id = auth.uid() and status = 'open');
create policy feedback_read on public.place_feedback for select using (user_id = auth.uid() or public.is_admin());
create policy feedback_admin on public.place_feedback for update using (public.is_admin());

create policy submissions_insert on public.place_submissions for insert to authenticated with check (user_id = auth.uid() and status = 'pending');
create policy submissions_read on public.place_submissions for select using (user_id = auth.uid() or public.is_admin());
create policy submissions_admin on public.place_submissions for update using (public.is_admin());

create policy favorites_own on public.favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy events_read on public.events for select using (is_published or public.is_admin());
create policy events_admin_insert on public.events for insert with check (public.is_admin());
create policy events_admin_update on public.events for update using (public.is_admin());
create policy events_admin_delete on public.events for delete using (public.is_admin());

create policy activity_insert on public.activity_events for insert to anon, authenticated with check (true);
create policy activity_admin_read on public.activity_events for select using (public.is_admin());

grant usage on schema public to anon, authenticated;
grant select on public.places, public.reviews, public.events, public.profiles, public.photos to anon, authenticated;
grant insert on public.activity_events to anon, authenticated;
grant select, insert, update, delete on public.price_reports, public.reviews, public.photos, public.place_feedback,
  public.place_submissions, public.favorites, public.events, public.profiles, public.activity_events to authenticated;
grant insert, update, delete on public.places to authenticated;
grant execute on function public.nearby_places, public.search_places, public.haversine_m, public.band_of to anon, authenticated;
grant execute on function public.admin_dashboard, public.is_admin to authenticated;
-- Functions are executable by PUBLIC by default; these must only run from triggers or the service role.
revoke execute on function public.recompute_place_price, public.import_places from public, anon, authenticated;
-- The import script signs in with the service role key; it needs this explicitly once PUBLIC is revoked.
grant execute on function public.import_places to service_role;
