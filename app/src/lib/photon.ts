import { classify, isTravellerHostel } from './osm';
import { estimatePrice } from './price';
import { cityFor, nearestArea, type BBox } from './regions';
import type { LatLng, Place } from './types';

/** One GeoJSON feature from the Photon search API (https://photon.komoot.io). */
export interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: 'N' | 'W' | 'R';
    osm_key?: string;
    osm_value?: string;
    /** "house", "street", "locality", "district"... */
    type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    city?: string;
    extent?: number[];
  };
}

const OSM_TYPES = { N: 'node', W: 'way', R: 'relation' } as const;

/** Area names in Urdu script can't be matched to our area list, so the nearest listed area is used instead. */
const latin = (s: string | undefined) => (s && !/[\u0600-\u06FF]/.test(s) ? s : undefined);

/** About 65 km around a point: the user's surroundings, wherever they are. */
export const aroundBox = (p: LatLng, deg = 0.6): BBox => ({ south: p.lat - deg, west: p.lng - deg, north: p.lat + deg, east: p.lng + deg });

/** Search URL limited to the user's surroundings, in any city. */
export function photonSearchUrl(base: string, query: string, near: LatLng, limit = 20, box: BBox = aroundBox(near)): string {
  const bbox = [box.west, box.south, box.east, box.north].map((n) => +n.toFixed(4)).join(',');
  const q = encodeURIComponent(query.trim().slice(0, 100));
  return `${base}/api/?q=${q}&lat=${near.lat.toFixed(5)}&lon=${near.lng.toFixed(5)}&limit=${limit}&bbox=${bbox}`;
}

export function photonReverseUrl(base: string, p: LatLng): string {
  // English names, so areas come back as "Bahria Town Phase-8" rather than only in Urdu script.
  return `${base}/reverse?lat=${p.lat.toFixed(5)}&lon=${p.lng.toFixed(5)}&limit=1&lang=en`;
}

/** Converts Photon search results into places. Unlistable results (roads, cities) are dropped. */
export function photonToPlaces(json: unknown): Place[] {
  const features = (json as { features?: PhotonFeature[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: Place[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const props = f?.properties;
    const coords = f?.geometry?.coordinates;
    if (!props?.name || !props.osm_key || !props.osm_value || !props.osm_type || !props.osm_id || !Array.isArray(coords)) continue;
    const [lng, lat] = coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const cls = classify({ [props.osm_key]: props.osm_value });
    if (!cls) continue;
    if (cls.kind === 'hostel' && !isTravellerHostel(props.name, {})) continue;
    const id = `osm:${OSM_TYPES[props.osm_type]}/${props.osm_id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const area = latin(props.district) || latin(props.locality) || nearestArea({ lat, lng })?.name || latin(props.city);
    const { city } = cityFor({ lat, lng }, area, props.city);
    const address = [props.housenumber, props.street, props.district].filter(Boolean).join(', ') || undefined;
    out.push({
      id,
      name: props.name.slice(0, 120),
      category: cls.category,
      kind: cls.kind,
      area,
      city,
      address,
      lat,
      lng,
      source: 'photon',
      ...estimatePrice({ category: cls.category, kind: cls.kind, name: props.name, area }),
    });
  }
  return out;
}

/** Short place label for "You're in …" from a Photon reverse-geocode response. */
export function photonAreaLabel(json: unknown): string | null {
  const props = (json as { features?: PhotonFeature[] } | null)?.features?.[0]?.properties;
  if (!props) return null;
  return latin(props.district) || latin(props.locality) || props.name || null;
}

/**
 * The exact spot from a Photon reverse-geocode response: the street the user is on ("Street 30") or the
 * named block or place they are in ("Linear Commercial"). Null when the map has no name there.
 */
export function photonSpot(json: unknown): string | null {
  const props = (json as { features?: PhotonFeature[] } | null)?.features?.[0]?.properties;
  if (!props) return null;
  const raw = latin(props.type === 'house' ? props.street || props.name : props.name);
  const spot = raw?.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!spot) return null;
  const area = photonAreaLabel(json);
  if (area && spot.toLowerCase() === area.toLowerCase()) return null;
  return spot.charAt(0).toUpperCase() + spot.slice(1);
}

/** The city name in a Photon reverse-geocode response ("Lahore"), for cities we haven't listed yet. */
export function photonCityName(json: unknown): string | null {
  const props = (json as { features?: PhotonFeature[] } | null)?.features?.[0]?.properties;
  return latin(props?.city) || null;
}
