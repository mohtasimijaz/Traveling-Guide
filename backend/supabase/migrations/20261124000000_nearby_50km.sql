-- "Within 50 km" in the app: nearby_places now reaches 50 km (was 30 km). Nothing else changes:
-- nearest first, at most 500 rows, hidden places left out. Re-creating the function with the same
-- signature keeps its existing grants.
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
      least(greatest(p_radius_m, 50), 50000) / 111320.0 as dlat,
      least(greatest(p_radius_m, 50), 50000) / (111320.0 * greatest(cos(radians(p_lat)), 0.01)) as dlng
  )
  select p.*
  from public.places p, box
  where not p.is_hidden
    and p.lat between p_lat - box.dlat and p_lat + box.dlat
    and p.lng between p_lng - box.dlng and p_lng + box.dlng
    and public.haversine_m(p_lat, p_lng, p.lat, p.lng) <= least(greatest(p_radius_m, 50), 50000)
    and (p_category is null or p.category = p_category)
    and (p_max_band is null or p.free or p.price_band is null or p.category not in ('eat', 'stay') or p.price_band <= p_max_band)
  order by public.haversine_m(p_lat, p_lng, p.lat, p.lng)
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;
