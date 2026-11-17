// Pure helpers for the places import. The OSM mapping and price estimates are shared with the
// app (app/src/lib) so the database and the app's live fallback classify places identically.
import { haversineM } from '../../app/src/lib/geo';
import { photonToPlaces, type PhotonFeature } from '../../app/src/lib/photon';
import { estimatePrice } from '../../app/src/lib/price';
import { cityFor, ISLAMABAD_SECTOR, nearestArea, regionFor } from '../../app/src/lib/regions';
import type { LatLng, Place } from '../../app/src/lib/types';

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Splits a box into rows × cols tiles so each Overpass request stays under its time limit. */
export function tiles(b: BBox, rows: number, cols: number): BBox[] {
  const out: BBox[] = [];
  const dLat = (b.north - b.south) / rows;
  const dLng = (b.east - b.west) / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out.push({
        south: +(b.south + r * dLat).toFixed(6),
        north: +(b.south + (r + 1) * dLat).toFixed(6),
        west: +(b.west + c * dLng).toFixed(6),
        east: +(b.west + (c + 1) * dLng).toFixed(6),
      });
    }
  }
  return out;
}

export function chunk<T>(list: T[], size: number): T[][] {
  if (size < 1) throw new Error('chunk size must be at least 1');
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export interface NamedPoint extends LatLng {
  name: string;
}

export function suburbQuery(b: BBox): string {
  return `[out:json][timeout:60];node["place"~"^(suburb|neighbourhood|quarter)$"]["name"](${b.south},${b.west},${b.north},${b.east});out;`;
}

export function parseSuburbs(json: unknown): NamedPoint[] {
  const els = (json as { elements?: { lat?: number; lon?: number; tags?: Record<string, string> }[] })?.elements ?? [];
  return els
    .filter((e) => typeof e.lat === 'number' && typeof e.lon === 'number' && (e.tags?.['name:en'] || e.tags?.name))
    .map((e) => ({ lat: e.lat!, lng: e.lon!, name: (e.tags!['name:en'] || e.tags!.name)!.trim() }));
}

/**
 * Area label for a point: the nearest OSM suburb/neighbourhood within 2.5 km, else the nearest
 * well-known area of the point's region. Uses a coarse grid so 50,000 lookups stay fast.
 */
export function buildAreaLookup(suburbs: NamedPoint[], maxM = 2500, sectorPreferM = 0): (p: LatLng) => string {
  const isSector = (s: NamedPoint) => ISLAMABAD_SECTOR.test(s.name);
  const cell = 0.05;
  const grid = new Map<string, NamedPoint[]>();
  const key = (lat: number, lng: number) => `${Math.floor(lat / cell)}:${Math.floor(lng / cell)}`;
  for (const s of suburbs) {
    const k = key(s.lat, s.lng);
    const list = grid.get(k);
    if (list) list.push(s);
    else grid.set(k, [s]);
  }
  return (p: LatLng) => {
    const r = Math.floor(p.lat / cell);
    const c = Math.floor(p.lng / cell);
    let best: NamedPoint | null = null;
    let bestD = maxM;
    let sector: NamedPoint | null = null;
    let sectorD = maxM;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        for (const s of grid.get(`${r + dr}:${c + dc}`) ?? []) {
          const d = haversineM(p, s);
          if (d < bestD) {
            bestD = d;
            best = s;
          }
          if (d < sectorD && isSector(s)) {
            sectorD = d;
            sector = s;
          }
        }
      }
    }
    // In Islamabad people give their sector ("G-9"), so a sector nearly as close wins over a hamlet name.
    if (sector && sectorD <= bestD + sectorPreferM) return sector.name;
    return best ? best.name : (nearestArea(p)?.name ?? '');
  };
}

/** Neighbourhood names fit to show: sub-sectors become sectors, and labels like "… Slum" are dropped. */
export function usableSuburbs(suburbs: NamedPoint[]): NamedPoint[] {
  return suburbs.filter((s) => !/\b(slum|katchi abadi)\b/i.test(s.name)).map((s) => ({ ...s, name: normalizeAreaName(s.name) }));
}

/**
 * Islamabad neighbourhood names come as sub-sectors ("G-9/4", "F-7 Markaz", "I 8/3"); people say
 * the sector ("G-9"), and the app's area list uses sectors. Other names pass through unchanged.
 */
export function normalizeAreaName(name: string): string {
  const m = /^\s*([A-I])\s*-?\s*(\d{1,2})(?![\d])/i.exec(name);
  return m ? `${m[1].toUpperCase()}-${Number(m[2])}` : name.trim();
}

export interface FamousSpec {
  /** What to search for. */
  query: string;
  /** Name to show when the map's own name is in another script or too vague. */
  name?: string;
  /**
   * Map features we accept for this place even though the app doesn't list that type in general
   * (markets drawn as retail areas, a village). The place is then listed as `kind`.
   */
  accept?: RegExp;
  kind?: string;
}

/** Famous places to make sure of in each region, looked up by name (OpenStreetMap search). */
export const FAMOUS_PLACES: Record<string, FamousSpec[]> = {
  karachi: [],
  twin: [
    { query: 'Faisal Mosque' },
    { query: 'Pakistan Monument' },
    { query: 'Lok Virsa Museum' },
    { query: 'Daman-e-Koh' },
    { query: 'Saidpur', name: 'Saidpur Village', accept: /^place=village$/, kind: 'historic' },
    { query: 'Raja Bazaar Rawalpindi' },
    { query: 'Jinnah Super Market', accept: /^landuse=retail$/, kind: 'marketplace' },
    { query: 'Kohsar Market', accept: /^landuse=retail$/, kind: 'marketplace' },
    { query: 'Melody Food Street' },
    { query: 'Centaurus Mall' },
    { query: 'Lake View Park' },
    { query: 'Rawal Lake' },
    { query: 'Shakarparian' },
    { query: 'Pir Sohawa' },
    { query: 'Ayub National Park' },
    { query: 'Pakistan Army Museum' },
    { query: 'Liaquat Bagh' },
    { query: 'Fatima Jinnah Park' },
    { query: 'Pakistan Museum of Natural History' },
  ],
};

const OSM_TYPES = { N: 'node', W: 'way', R: 'relation' } as const;

/**
 * The best match for a famous place in a Photon response: a normally listable place first, else
 * the first feature of an accepted type, listed as a sight. Null when nothing fits.
 */
export function famousFromPhoton(json: unknown, spec: FamousSpec): Place | null {
  const listed = photonToPlaces(json)[0];
  if (listed) return { ...listed, name: spec.name ?? listed.name, source: 'osm' };
  if (!spec.accept || !spec.kind) return null;
  const features = (json as { features?: PhotonFeature[] } | null)?.features ?? [];
  for (const f of features) {
    const pr = f.properties;
    const c = f.geometry?.coordinates;
    if (!pr?.osm_id || !pr.osm_type || !Array.isArray(c) || !spec.accept.test(`${pr.osm_key}=${pr.osm_value}`)) continue;
    const [lng, lat] = c;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !regionFor({ lat, lng })) continue;
    const area = normalizeAreaName(pr.district || pr.locality || nearestArea({ lat, lng })?.name || '') || undefined;
    const name = (spec.name ?? pr.name ?? spec.query).slice(0, 120);
    return {
      id: `osm:${OSM_TYPES[pr.osm_type]}/${pr.osm_id}`,
      name,
      category: 'visit',
      kind: spec.kind,
      area,
      city: cityFor({ lat, lng }, area, pr.city).city,
      lat,
      lng,
      source: 'osm',
      ...estimatePrice({ category: 'visit', kind: spec.kind, name, area }),
    };
  }
  return null;
}

export function wikidataBatchUrl(ids: string[]): string {
  return `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.map(encodeURIComponent).join('|')}&props=claims&format=json&origin=*`;
}

/** Maps Wikidata ids to their P18 image file names from a wbgetentities response. */
export function parseWikidataImages(json: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const entities = (json as { entities?: Record<string, any> })?.entities ?? {};
  for (const [id, entity] of Object.entries(entities)) {
    const file = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (typeof file === 'string' && file.length > 0 && file.length < 300) out.set(id, file);
  }
  return out;
}

export function commonsUrl(file: string, width = 1000): string {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=${width}`;
}

export function attachPhotos(places: Place[], images: Map<string, string>): number {
  let n = 0;
  for (const p of places) {
    const file = p.wikidata ? images.get(p.wikidata) : undefined;
    if (file && !p.photoUrl) {
      p.photoUrl = commonsUrl(file);
      p.photoCredit = 'Wikimedia Commons';
      n++;
    }
  }
  return n;
}

export interface ImportSummary {
  total: number;
  byCategory: Record<string, number>;
  withHours: number;
  withPhone: number;
  withPhoto: number;
  byArea: [string, number][];
}

export function summarize(places: Place[]): ImportSummary {
  const byCategory: Record<string, number> = {};
  const areas = new Map<string, number>();
  let withHours = 0;
  let withPhone = 0;
  let withPhoto = 0;
  for (const p of places) {
    byCategory[p.category] = (byCategory[p.category] ?? 0) + 1;
    if (p.area) areas.set(p.area, (areas.get(p.area) ?? 0) + 1);
    if (p.openingHours) withHours++;
    if (p.phone) withPhone++;
    if (p.photoUrl) withPhoto++;
  }
  return {
    total: places.length,
    byCategory,
    withHours,
    withPhone,
    withPhoto,
    byArea: [...areas.entries()].sort((a, b) => b[1] - a[1]),
  };
}

// ---------------------------------------------------------------------------
// Adding a new city
// ---------------------------------------------------------------------------

/** "Dera Ghazi Khan" → "dera-ghazi-khan": the city's id in the database. */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // drop accent marks, so an accented spelling gives the same id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Keeps a download box around a centre to at most `maxHalfDeg` each way (about 40 km for 0.35°). */
export function clampBox(b: BBox, center: LatLng, maxHalfDeg = 0.35): BBox {
  const r = (n: number) => +n.toFixed(4);
  return {
    south: r(Math.max(b.south, center.lat - maxHalfDeg)),
    north: r(Math.min(b.north, center.lat + maxHalfDeg)),
    west: r(Math.max(b.west, center.lng - maxHalfDeg)),
    east: r(Math.min(b.east, center.lng + maxHalfDeg)),
  };
}

/** How many Overpass tiles a box needs so each request stays small (about 0.25° per tile side). */
export function tileGrid(b: BBox): [number, number] {
  const rows = Math.max(2, Math.ceil((b.north - b.south) / 0.25));
  const cols = Math.max(2, Math.ceil((b.east - b.west) / 0.25));
  return [rows, cols];
}

export function nominatimCityUrl(name: string): string {
  return `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(name.trim().slice(0, 80))}&countrycodes=pk&format=jsonv2&limit=5&namedetails=1&featureType=settlement`;
}

export interface NewCity {
  id: string;
  name: string;
  nameUr: string;
  center: LatLng;
  bbox: BBox;
}

/** The first settlement in a Nominatim search response, as a city to add. Null when none is found. */
export function cityFromNominatim(json: unknown, wantedName: string): NewCity | null {
  if (!Array.isArray(json)) return null;
  for (const r of json) {
    const lat = Number(r?.lat);
    const lng = Number(r?.lon);
    const bb = Array.isArray(r?.boundingbox) ? r.boundingbox.map(Number) : [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || bb.length !== 4 || bb.some((n: number) => !Number.isFinite(n))) continue;
    const [south, north, west, east] = bb;
    if (!(south < north && west < east)) continue;
    const nd = r.namedetails ?? {};
    const name = (nd['name:en'] || r.name || wantedName).trim();
    const center = { lat, lng };
    // A city drawn as a single point gets a box of about 15 km each way.
    const box = north - south < 0.05 ? { south: lat - 0.15, north: lat + 0.15, west: lng - 0.15, east: lng + 0.15 } : { south, north, west, east };
    return { id: slugify(name), name, nameUr: (nd['name:ur'] || name).trim(), center, bbox: clampBox(box, center) };
  }
  return null;
}

/** The busiest neighbourhoods among imported places, as the city's area list (centre = median position). */
export function areasFromPlaces(places: Place[], max = 24): { name: string; name_ur: string; lat: number; lng: number }[] {
  const byArea = new Map<string, Place[]>();
  for (const p of places) {
    const a = p.area?.trim();
    if (!a || a.length > 60 || /[؀-ۿ]/.test(a)) continue;
    const list = byArea.get(a);
    if (list) list.push(p);
    else byArea.set(a, [p]);
  }
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  return [...byArea.entries()]
    .filter(([, list]) => list.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, max)
    .map(([name, list]) => ({ name, name_ur: name, lat: +median(list.map((p) => p.lat)).toFixed(4), lng: +median(list.map((p) => p.lng)).toFixed(4) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Home-screen cards for a newly added city ("Food streets of Lahore"). Admins can change them later. */
export function defaultCollections(name: string, nameUr: string) {
  return [
    { key: 'food', title: `Food streets of ${name}`, title_ur: `${nameUr} کی فوڈ اسٹریٹس`, sub: 'Local favourites', sub_ur: 'مقامی پسندیدہ جگہیں', query: 'food street', category: 'eat', icon: 'restaurant' },
    { key: 'landmarks', title: 'Landmarks and heritage', title_ur: 'تاریخی اور مشہور مقامات', sub: `The sights of ${name}`, sub_ur: `${nameUr} کے مشہور مقامات`, query: 'heritage', category: 'visit', icon: 'business' },
    { key: 'parks', title: 'Parks and gardens', title_ur: 'پارک اور باغات', sub: 'Green spaces', sub_ur: 'سبزہ زار', query: 'park', category: 'visit', icon: 'leaf' },
    { key: 'markets', title: 'Malls and bazaars', title_ur: 'مالز اور بازار', sub: 'Shopping', sub_ur: 'خریداری', query: 'mall', category: 'visit', icon: 'bag-handle' },
  ];
}
