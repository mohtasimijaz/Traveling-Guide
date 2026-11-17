-- Search by city and area, so the Islamabad & Rawalpindi places are reachable from every installed
-- app version, including Karachi Guide 1.0, without an app update. Run once in the Supabase SQL
-- editor after 20261028000000_multicity.sql. Safe to run again.
--
-- What changes (same function name and parameters, so old and new apps both keep working):
--   * "rawalpindi", "pindi", "islamabad" in a search keep results to that city
--     ("food islamabad", "biryani rawalpindi", or just "rawalpindi").
--   * Searches also match the area ("F-7", "Raja Bazaar", "Saddar").
--   * "food", "hotel", "sights" and similar words find places of that kind.
--   * Islamabad and Rawalpindi places come back with the city in their area ("F-7, Islamabad"),
--     so every app version shows where a place is and keeps city searches in its results.
--   * City searches list the best-known places first (Wikipedia entry, photo, ratings) instead of
--     the nearest to the phone, because Karachi Guide 1.0 always reports a Karachi position.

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
  t text;
  -- t with LIKE wildcards escaped, so a search for "%" or "_" is plain text, not "everything".
  tl text;
  want_category text;
  lim integer := least(greatest(coalesce(p_limit, 60), 1), 200);
  r public.places;
begin
  if raw = '' then
    return;
  end if;

  if raw ~ '\m(rawalpindi|pindi|rwp)\M' then
    want_city := 'rawalpindi';
  elsif raw ~ '\m(islamabad|isb)\M' then
    want_city := 'islamabad';
  end if;
  -- "Karachi" stays an ordinary word: Karachi users already search names like "Karachi Biryani".

  t := raw;
  if want_city is not null then
    -- The city word (and filler like "in", "near") only picks the city; the rest is what to find.
    t := regexp_replace(t, '\m(rawalpindi|pindi|rwp|islamabad|isb|in|near|of|places|place)\M', ' ', 'g');
  end if;
  t := btrim(regexp_replace(t, '\s+', ' ', 'g'));
  tl := replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_');

  want_category := case
    when t in ('food', 'eat', 'restaurant', 'restaurants', 'khana', 'lunch', 'dinner', 'breakfast') then 'eat'
    when t in ('hotel', 'hotels', 'stay', 'room', 'rooms', 'guest house', 'guesthouse', 'hostel') then 'stay'
    when t in ('visit', 'sights', 'sightseeing', 'tourist', 'things to do', 'attractions') then 'visit'
  end;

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
    if r.city in ('islamabad', 'rawalpindi') then
      r.area := case
        when r.area is null or r.area = '' then initcap(r.city)
        when lower(r.area) like '%' || r.city || '%' then r.area
        else r.area || ', ' || initcap(r.city)
      end;
    end if;
    return next r;
  end loop;
end;
$$;

grant execute on function public.search_places(text, double precision, double precision, integer) to anon, authenticated;
