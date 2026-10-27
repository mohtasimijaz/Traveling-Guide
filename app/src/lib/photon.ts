import { classify } from './osm';
import { estimatePrice } from './price';
import { isInKarachi, KARACHI_BBOX, nearestArea } from './karachi';
import type { LatLng, Place } from './types';

/** One GeoJSON feature from the Photon search API (https://photon.komoot.io). */
export interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: 'N' | 'W' | 'R';
    osm_key?: string;
    osm_value?: string;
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

export function photonSearchUrl(base: string, query: string, near: LatLng, limit = 20): string {
  const bbox = `${KARACHI_BBOX.west},${KARACHI_BBOX.south},${KARACHI_BBOX.east},${KARACHI_BBOX.north}`;
  const q = encodeURIComponent(query.trim().slice(0, 100));
  return `${base}/api/?q=${q}&lat=${near.lat.toFixed(5)}&lon=${near.lng.toFixed(5)}&limit=${limit}&bbox=${bbox}`;
}

export function photonReverseUrl(base: string, p: LatLng): string {
  return `${base}/reverse?lat=${p.lat.toFixed(5)}&lon=${p.lng.toFixed(5)}&limit=1`;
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
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isInKarachi({ lat, lng })) continue;
    const cls = classify({ [props.osm_key]: props.osm_value });
    if (!cls) continue;
    const id = `osm:${OSM_TYPES[props.osm_type]}/${props.osm_id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const area = props.district || props.locality || nearestArea({ lat, lng }).name;
    const address = [props.housenumber, props.street, props.district].filter(Boolean).join(', ') || undefined;
    out.push({
      id,
      name: props.name.slice(0, 120),
      category: cls.category,
      kind: cls.kind,
      area,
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
  return props.district || props.locality || props.name || null;
}
