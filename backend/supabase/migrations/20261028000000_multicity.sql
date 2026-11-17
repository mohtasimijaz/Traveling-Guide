-- Travelling Guide: more than one city, plus settings for the day planner.
-- Run once in the Supabase SQL editor after 20261027000000_init.sql. Safe to run again.

-- ---------------------------------------------------------------------------
-- City labels. Islamabad and Rawalpindi are one region in the app: "near you" lists span both by
-- distance. The city is only a label telling people which side a place is on; it never hides places.
-- ---------------------------------------------------------------------------

alter table public.places
  add column if not exists city text check (city in ('karachi', 'islamabad', 'rawalpindi')),
  -- Set when an admin picks the city by hand; the importer then leaves it alone.
  add column if not exists city_locked boolean not null default false,
  -- Set by the importer for border places where the address, the name and the boundary disagree.
  add column if not exists city_review boolean not null default false;

create index if not exists places_city_idx on public.places (city);
create index if not exists places_city_review_idx on public.places (city_review) where city_review;

-- Everything imported before this migration is in Karachi.
update public.places set city = 'karachi'
where city is null and lat between 24.5 and 25.5 and lng between 66.5 and 67.8;

-- Same as before, plus the city label (kept when an admin locked it).
create or replace function public.import_places(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  n integer;
begin
  insert into places as p (id, name, category, kind, cuisine, brand, area, city, city_review, address, phone, website,
                           opening_hours, price_band, price_status, free, photo_url, photo_credit, wikidata, lat, lng, source)
  select r.id, r.name, r.category, coalesce(r.kind, 'place'), r.cuisine, r.brand, r.area, r.city, coalesce(r.city_review, false),
         r.address, r.phone, r.website, r.opening_hours, r.price_band, coalesce(r.price_status, 'unknown'), coalesce(r.free, false),
         r.photo_url, r.photo_credit, r.wikidata, r.lat, r.lng, coalesce(r.source, 'osm')
  from jsonb_to_recordset(p_rows) as r(
    id text, name text, category text, kind text, cuisine text, brand text, area text, city text, city_review boolean,
    address text, phone text, website text, opening_hours text, price_band smallint, price_status text, free boolean,
    photo_url text, photo_credit text, wikidata text, lat double precision, lng double precision, source text)
  where r.id is not null and r.name is not null and r.lat is not null and r.lng is not null
  on conflict (id) do update set
    name = excluded.name,
    category = excluded.category,
    kind = excluded.kind,
    cuisine = excluded.cuisine,
    brand = excluded.brand,
    area = excluded.area,
    city = case when p.city_locked then p.city else coalesce(excluded.city, p.city) end,
    city_review = case when p.city_locked then false else excluded.city_review end,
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

revoke execute on function public.import_places from public, anon, authenticated;
grant execute on function public.import_places to service_role;

-- New places can be suggested in either region.
alter table public.place_submissions drop constraint if exists place_submissions_lat_check;
alter table public.place_submissions drop constraint if exists place_submissions_lng_check;
alter table public.place_submissions drop constraint if exists place_submissions_region_check;
alter table public.place_submissions add constraint place_submissions_region_check check (
  (lat between 24.5 and 25.5 and lng between 66.5 and 67.8)      -- Karachi
  or (lat between 33.3 and 33.95 and lng between 72.65 and 73.55) -- Islamabad & Rawalpindi
);

-- The day planner is tracked too, so the admin sees who plans days.
alter table public.activity_events drop constraint if exists activity_events_type_check;
alter table public.activity_events add constraint activity_events_type_check check (type in (
  'app_open', 'search', 'view_place', 'navigate', 'call', 'save_place', 'filter', 'category', 'report_price', 'rate',
  'add_photo', 'submit_place', 'view_event', 'plan_day'
));

-- ---------------------------------------------------------------------------
-- App settings the admin can change without a new app release (petrol price, fares).
-- Everyone can read them; only admins can change them.
-- ---------------------------------------------------------------------------

create table if not exists public.app_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  value jsonb not null check (jsonb_typeof(value) = 'object' and pg_column_size(value) <= 4000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null
);

-- Every change records when and by which admin.
create or replace function public.app_settings_stamp()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  new.updated_by = coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

drop trigger if exists app_settings_touch on public.app_settings;
create trigger app_settings_touch before update on public.app_settings for each row execute function public.app_settings_stamp();

alter table public.app_settings enable row level security;
drop policy if exists app_settings_read on public.app_settings;
drop policy if exists app_settings_admin_insert on public.app_settings;
drop policy if exists app_settings_admin_update on public.app_settings;
drop policy if exists app_settings_admin_delete on public.app_settings;
create policy app_settings_read on public.app_settings for select using (true);
create policy app_settings_admin_insert on public.app_settings for insert with check (public.is_admin());
create policy app_settings_admin_update on public.app_settings for update using (public.is_admin()) with check (public.is_admin());
create policy app_settings_admin_delete on public.app_settings for delete using (public.is_admin());

grant select on public.app_settings to anon, authenticated;
grant insert, update, delete on public.app_settings to authenticated;

-- Starting values (Rs). The admin website's Settings page changes them.
insert into public.app_settings (key, value) values ('planner', jsonb_build_object(
  'petrol_per_litre', 265,
  'rickshaw_base', 100, 'rickshaw_per_km', 45,
  'ride_car_base', 150, 'ride_car_per_km', 60,
  'ride_bike_base', 60, 'ride_bike_per_km', 25,
  'bus_fare', 50,
  'parking', 50
))
on conflict (key) do nothing;
