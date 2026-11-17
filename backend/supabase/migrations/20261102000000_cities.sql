-- Travelling Guide 1.2: the list of cities lives in the database, so adding a city (import its
-- places and add one row here, which `npm run import -- --add-city "Lahore"` does for you) needs
-- no app update. Run once in the Supabase SQL editor after 20261029000000_search_by_city.sql.
-- Safe to run again.

-- ---------------------------------------------------------------------------
-- Regions and cities. A region groups neighbouring cities that are shown together (Islamabad &
-- Rawalpindi); most regions have one city.
-- ---------------------------------------------------------------------------

create table if not exists public.regions (
  id text primary key check (id ~ '^[a-z][a-z0-9_-]{1,40}$'),
  name text not null check (char_length(name) between 1 and 80),
  name_ur text check (char_length(name_ur) <= 80),
  -- Home-screen cards: [{key, title, title_ur, sub, sub_ur, query, category, icon}]
  collections jsonb not null default '[]' check (jsonb_typeof(collections) = 'array' and pg_column_size(collections) <= 20000),
  -- Area the app starts in when there is no GPS (defaults to the first area).
  default_area text check (char_length(default_area) <= 80),
  sort integer not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.cities (
  id text primary key check (id ~ '^[a-z][a-z0-9_-]{1,40}$'),
  region_id text not null references public.regions (id) on update cascade,
  name text not null check (char_length(name) between 1 and 80),
  name_ur text check (char_length(name_ur) <= 80),
  -- Words that pick this city in a search ("food pindi"). Letters, spaces and hyphens only.
  aliases text[] not null default '{}' check (array_to_string(aliases, ',') ~ '^[a-z -]*(,[a-z -]*)*$' and cardinality(aliases) <= 10),
  -- Search results show "Area, City" for this city's places.
  label_with_city boolean not null default true,
  center_lat double precision not null check (center_lat between -90 and 90),
  center_lng double precision not null check (center_lng between -180 and 180),
  south double precision not null,
  west double precision not null,
  north double precision not null,
  east double precision not null,
  -- Neighbourhoods for the area list: [{name, name_ur, lat, lng}]
  areas jsonb not null default '[]' check (jsonb_typeof(areas) = 'array' and pg_column_size(areas) <= 100000),
  sort integer not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (south < north and west < east and south >= -90 and north <= 90 and west >= -180 and east <= 180)
);

alter table public.regions enable row level security;
alter table public.cities enable row level security;
drop policy if exists regions_read on public.regions;
drop policy if exists regions_admin on public.regions;
drop policy if exists cities_read on public.cities;
drop policy if exists cities_admin on public.cities;
create policy regions_read on public.regions for select using (true);
create policy regions_admin on public.regions for all using (public.is_admin()) with check (public.is_admin());
create policy cities_read on public.cities for select using (true);
create policy cities_admin on public.cities for all using (public.is_admin()) with check (public.is_admin());
grant select on public.regions, public.cities to anon, authenticated;
grant insert, update, delete on public.regions, public.cities to authenticated;

-- The cities the app already knows.
insert into public.regions (id, name, name_ur, collections, default_area, sort) values
  ('karachi', 'Karachi', 'کراچی', '[{"key":"food_streets","title":"Food streets of Karachi","title_ur":"کراچی کی فوڈ اسٹریٹس","sub":"Burns Road · Boat Basin · Do Darya","sub_ur":"برنس روڈ · بوٹ بیسن · دو دریا","query":"food street","category":"eat","icon":"restaurant"},{"key":"beaches","title":"Beaches and sea views","title_ur":"ساحل اور سمندر کے نظارے","sub":"Sea View · Hawkes Bay · French Beach","sub_ur":"سی ویو · ہاکس بے · فرنچ بیچ","query":"beach","category":"visit","icon":"sunny"},{"key":"heritage","title":"Heritage and landmarks","title_ur":"تاریخی مقامات","sub":"Mazar-e-Quaid · Frere Hall · Mohatta Palace","sub_ur":"مزارِ قائد · فریئر ہال · موہٹہ پیلس","query":"heritage","category":"visit","icon":"business"},{"key":"malls","title":"Malls and markets","title_ur":"مالز اور بازار","sub":"Dolmen · Lucky One · Tariq Road","sub_ur":"ڈولمن · لکی ون · طارق روڈ","query":"mall","category":"visit","icon":"bag-handle"}]'::jsonb, null, 10),
  ('twin', 'Islamabad & Rawalpindi', 'اسلام آباد و راولپنڈی', '[{"key":"twin_food","title":"Food streets of the twin cities","title_ur":"جڑواں شہروں کی فوڈ اسٹریٹس","sub":"Melody · Kohsar Market · Saddar Pindi","sub_ur":"میلوڈی · کوہسار مارکیٹ · صدر پنڈی","query":"food street","category":"eat","icon":"restaurant"},{"key":"twin_landmarks","title":"Landmarks and heritage","title_ur":"تاریخی اور مشہور مقامات","sub":"Faisal Mosque · Pakistan Monument · Lok Virsa","sub_ur":"فیصل مسجد · پاکستان مونومنٹ · لوک ورثہ","query":"heritage","category":"visit","icon":"business"},{"key":"twin_nature","title":"Margalla Hills and parks","title_ur":"مارگلہ ہلز اور پارکس","sub":"Daman-e-Koh · Lake View Park · F-9 Park","sub_ur":"دامنِ کوہ · لیک ویو پارک · ایف-9 پارک","query":"park","category":"visit","icon":"leaf"},{"key":"twin_markets","title":"Malls and bazaars","title_ur":"مالز اور بازار","sub":"Centaurus · Raja Bazaar · Jinnah Super","sub_ur":"سینٹورس · راجہ بازار · جناح سپر","query":"mall","category":"visit","icon":"bag-handle"}]'::jsonb, 'F-7', 20)
on conflict (id) do nothing;

insert into public.cities (id, region_id, name, name_ur, aliases, label_with_city, center_lat, center_lng, south, west, north, east, areas, sort) values
  ('karachi', 'karachi', 'Karachi', 'کراچی', array[]::text[], false, 24.8607, 67.0292, 24.7, 66.65, 25.3, 67.65, '[{"name":"Saddar","name_ur":"صدر","lat":24.8607,"lng":67.0292},{"name":"Burns Road","name_ur":"برنس روڈ","lat":24.856,"lng":67.014},{"name":"Clifton","name_ur":"کلفٹن","lat":24.8138,"lng":67.03},{"name":"Boat Basin","name_ur":"بوٹ بیسن","lat":24.8277,"lng":67.0333},{"name":"Sea View","name_ur":"سی ویو","lat":24.792,"lng":67.052},{"name":"DHA","name_ur":"ڈی ایچ اے","lat":24.8,"lng":67.065},{"name":"PECHS","name_ur":"پی ای سی ایچ ایس","lat":24.87,"lng":67.06},{"name":"Tariq Road","name_ur":"طارق روڈ","lat":24.872,"lng":67.057},{"name":"Bahadurabad","name_ur":"بہادرآباد","lat":24.882,"lng":67.068},{"name":"Gulshan-e-Iqbal","name_ur":"گلشنِ اقبال","lat":24.918,"lng":67.0971},{"name":"Gulistan-e-Jauhar","name_ur":"گلستانِ جوہر","lat":24.9165,"lng":67.13},{"name":"Nazimabad","name_ur":"ناظم آباد","lat":24.91,"lng":67.03},{"name":"North Nazimabad","name_ur":"نارتھ ناظم آباد","lat":24.942,"lng":67.043},{"name":"Federal B Area","name_ur":"فیڈرل بی ایریا","lat":24.93,"lng":67.075},{"name":"Gulberg","name_ur":"گلبرگ","lat":24.933,"lng":67.08},{"name":"North Karachi","name_ur":"نارتھ کراچی","lat":24.98,"lng":67.06},{"name":"Surjani Town","name_ur":"سرجانی ٹاؤن","lat":25.03,"lng":67.05},{"name":"Shah Faisal Colony","name_ur":"شاہ فیصل کالونی","lat":24.877,"lng":67.15},{"name":"Malir","name_ur":"ملیر","lat":24.893,"lng":67.205},{"name":"Korangi","name_ur":"کورنگی","lat":24.83,"lng":67.13},{"name":"Landhi","name_ur":"لانڈھی","lat":24.85,"lng":67.2},{"name":"Lyari","name_ur":"لیاری","lat":24.87,"lng":66.995},{"name":"Keamari","name_ur":"کیماڑی","lat":24.815,"lng":66.985},{"name":"Orangi Town","name_ur":"اورنگی ٹاؤن","lat":24.95,"lng":66.99},{"name":"Hawkes Bay","name_ur":"ہاکس بے","lat":24.86,"lng":66.86},{"name":"Bahria Town Karachi","name_ur":"بحریہ ٹاؤن کراچی","lat":25.03,"lng":67.31},{"name":"Jinnah Airport","name_ur":"جناح ایئرپورٹ","lat":24.9008,"lng":67.1681},{"name":"Cantt Station","name_ur":"کینٹ اسٹیشن","lat":24.8475,"lng":67.041}]'::jsonb, 10),
  ('islamabad', 'twin', 'Islamabad', 'اسلام آباد', array['islamabad', 'isb']::text[], true, 33.7205, 73.0552, 33.4, 72.75, 33.85, 73.45, '[{"name":"Blue Area","name_ur":"بلیو ایریا","lat":33.712,"lng":73.063},{"name":"E-7","name_ur":"ای-7","lat":33.73,"lng":73.056},{"name":"E-8","name_ur":"ای-8","lat":33.7222,"lng":73.0369},{"name":"E-11","name_ur":"ای-11","lat":33.6978,"lng":72.9785},{"name":"F-6","name_ur":"ایف-6","lat":33.7294,"lng":73.0755},{"name":"F-7","name_ur":"ایف-7","lat":33.7205,"lng":73.0552},{"name":"F-8","name_ur":"ایف-8","lat":33.7115,"lng":73.0395},{"name":"F-10","name_ur":"ایف-10","lat":33.6943,"lng":73.0119},{"name":"F-11","name_ur":"ایف-11","lat":33.684,"lng":72.9871},{"name":"G-6","name_ur":"جی-6","lat":33.7163,"lng":73.085},{"name":"G-7","name_ur":"جی-7","lat":33.7054,"lng":73.0688},{"name":"G-8","name_ur":"جی-8","lat":33.6989,"lng":73.0508},{"name":"G-9","name_ur":"جی-9","lat":33.6877,"lng":73.0344},{"name":"G-10","name_ur":"جی-10","lat":33.6757,"lng":73.0159},{"name":"G-11","name_ur":"جی-11","lat":33.669,"lng":72.9982},{"name":"G-13","name_ur":"جی-13","lat":33.6458,"lng":72.9637},{"name":"H-8","name_ur":"ایچ-8","lat":33.6847,"lng":73.0668},{"name":"H-9","name_ur":"ایچ-9","lat":33.6674,"lng":73.0479},{"name":"I-8","name_ur":"آئی-8","lat":33.6685,"lng":73.0753},{"name":"I-9","name_ur":"آئی-9","lat":33.6575,"lng":73.0591},{"name":"I-10","name_ur":"آئی-10","lat":33.6476,"lng":73.0386},{"name":"Saidpur Village","name_ur":"سید پور گاؤں","lat":33.744,"lng":73.067},{"name":"Bani Gala","name_ur":"بنی گالہ","lat":33.715,"lng":73.155},{"name":"Shahzad Town","name_ur":"شہزاد ٹاؤن","lat":33.6747,"lng":73.1403},{"name":"DHA Islamabad","name_ur":"ڈی ایچ اے اسلام آباد","lat":33.5309,"lng":73.1597},{"name":"Islamabad Airport","name_ur":"اسلام آباد ایئرپورٹ","lat":33.549,"lng":72.8256}]'::jsonb, 20),
  ('rawalpindi', 'twin', 'Rawalpindi', 'راولپنڈی', array['rawalpindi', 'pindi', 'rwp']::text[], true, 33.596, 73.053, 33.4, 72.75, 33.85, 73.45, '[{"name":"Saddar","name_ur":"صدر","lat":33.596,"lng":73.053},{"name":"Raja Bazaar","name_ur":"راجہ بازار","lat":33.6132,"lng":73.0562},{"name":"Committee Chowk","name_ur":"کمیٹی چوک","lat":33.6153,"lng":73.0655},{"name":"Murree Road","name_ur":"مری روڈ","lat":33.626,"lng":73.071},{"name":"Satellite Town","name_ur":"سیٹلائٹ ٹاؤن","lat":33.638,"lng":73.0684},{"name":"Commercial Market","name_ur":"کمرشل مارکیٹ","lat":33.644,"lng":73.073},{"name":"Faizabad","name_ur":"فیض آباد","lat":33.6625,"lng":73.0846},{"name":"Chaklala","name_ur":"چکلالہ","lat":33.586,"lng":73.0891},{"name":"Westridge","name_ur":"ویسٹریج","lat":33.6067,"lng":73.0188},{"name":"Civil Lines","name_ur":"سول لائنز","lat":33.5883,"lng":73.0584},{"name":"Askari","name_ur":"عسکری","lat":33.5975,"lng":73.0345},{"name":"Gulistan Colony","name_ur":"گلستان کالونی","lat":33.5659,"lng":73.0827},{"name":"Bahria Town","name_ur":"بحریہ ٹاؤن","lat":33.5529,"lng":73.1139}]'::jsonb, 30)
on conflict (id) do nothing;


-- ---------------------------------------------------------------------------
-- Any listed city can label a place (was a fixed list of three).
-- ---------------------------------------------------------------------------

alter table public.places drop constraint if exists places_city_check;
alter table public.places drop constraint if exists places_city_fkey;
alter table public.places add constraint places_city_fkey foreign key (city) references public.cities (id) on update cascade on delete set null;

-- New places can be suggested anywhere in Pakistan.
alter table public.place_submissions drop constraint if exists place_submissions_region_check;
alter table public.place_submissions add constraint place_submissions_region_check check (
  lat between 23.5 and 37.2 and lng between 60.8 and 77.9
);

-- ---------------------------------------------------------------------------
-- Search: city words now come from the cities table (aliases), so "food lahore" works as soon as
-- Lahore is added. Same name and parameters as before, so every app version keeps working.
-- ---------------------------------------------------------------------------

create or replace function public.search_places(
  p_query text,
  p_lat double precision default 24.8607,
  p_lng double precision default 67.0292,
  p_limit integer default 60
)
returns setof public.places
language plpgsql stable
as $$
declare
  raw text := lower(btrim(left(coalesce(p_query, ''), 100)));
  want_city text;
  city_words text;
  t text;
  -- t with LIKE wildcards escaped, so a search for "%" or "_" is plain text, not "everything".
  tl text;
  want_category text;
  labels jsonb;
  lbl text;
  lim integer := least(greatest(coalesce(p_limit, 60), 1), 200);
  r public.places;
begin
  if raw = '' then
    return;
  end if;

  -- A city named by one of its aliases ("pindi", "lahore") keeps results to that city.
  select c.id, array_to_string(c.aliases, '|') into want_city, city_words
  from public.cities c
  where c.active and cardinality(c.aliases) > 0 and raw ~ ('\m(' || array_to_string(c.aliases, '|') || ')\M')
  order by c.sort, c.id
  limit 1;

  t := raw;
  if want_city is not null then
    -- The city word (and filler like "in", "near") only picks the city; the rest is what to find.
    t := regexp_replace(t, '\m(' || city_words || '|in|near|of|places|place)\M', ' ', 'g');
  end if;
  t := btrim(regexp_replace(t, '\s+', ' ', 'g'));
  tl := replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_');

  want_category := case
    when t in ('food', 'eat', 'restaurant', 'restaurants', 'khana', 'lunch', 'dinner', 'breakfast') then 'eat'
    when t in ('hotel', 'hotels', 'stay', 'room', 'rooms', 'guest house', 'guesthouse', 'hostel') then 'stay'
    when t in ('visit', 'sights', 'sightseeing', 'tourist', 'things to do', 'attractions') then 'visit'
  end;

  select coalesce(jsonb_object_agg(id, name), '{}') into labels from public.cities where label_with_city;

  for r in
    select p.*
    from public.places p
    where not p.is_hidden
      and (want_city is null or p.city = want_city)
      and (
        t = ''
        or (want_category is not null and p.category = want_category)
        or lower(p.name) like '%' || tl || '%'
        or lower(p.name) % t
        or lower(coalesce(p.cuisine, '')) like '%' || tl || '%'
        or lower(p.kind) = t
        or lower(coalesce(p.brand, '')) like '%' || tl || '%'
        or lower(coalesce(p.area, '')) like '%' || tl || '%'
      )
    order by
      (t <> '' and lower(p.name) = t) desc,
      (t <> '' and lower(p.name) like tl || '%') desc,
      (t <> '' and (lower(p.name) like '%' || tl || '%' or lower(p.name) % t)) desc,
      case when t <> '' then similarity(lower(p.name), t) else 0 end desc,
      case when want_city is not null then (p.wikidata is not null)::int else 0 end desc,
      case when want_city is not null then (p.photo_url is not null)::int else 0 end desc,
      case when want_city is not null then p.rating_count else 0 end desc,
      case when want_city is null then public.haversine_m(p_lat, p_lng, p.lat, p.lng) else 0 end,
      p.name
    limit lim
  loop
    -- "F-7, Islamabad": every app version shows where the place is, and city searches stay in the
    -- results of older apps that match search words against the area.
    lbl := labels ->> r.city;
    if lbl is not null then
      r.area := case
        when r.area is null or r.area = '' then lbl
        when lower(r.area) like '%' || lower(lbl) || '%' then r.area
        else r.area || ', ' || lbl
      end;
    end if;
    return next r;
  end loop;
end;
$$;

grant execute on function public.search_places(text, double precision, double precision, integer) to anon, authenticated;
