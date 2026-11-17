import type { Area, BBox, Catalog, City, Collection, Region } from './regions';
import type { Category } from './types';

/** A row of the `regions` table. */
export interface RegionRow {
  id: string;
  name: string;
  name_ur?: string | null;
  collections?: unknown;
  default_area?: string | null;
  sort?: number | null;
}

/** A row of the `cities` table. */
export interface CityRow {
  id: string;
  region_id: string;
  name: string;
  name_ur?: string | null;
  center_lat: number;
  center_lng: number;
  south: number;
  west: number;
  north: number;
  east: number;
  areas?: unknown;
  sort?: number | null;
}

const CATEGORIES: Category[] = ['eat', 'stay', 'visit', 'need'];
const ID = /^[a-z][a-z0-9_-]{1,40}$/;
const str = (v: unknown, max = 120): string | undefined => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const validLatLng = (lat?: number, lng?: number) => lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

function parseAreas(raw: unknown, city: string): Area[] {
  if (!Array.isArray(raw)) return [];
  const out: Area[] = [];
  for (const a of raw.slice(0, 200)) {
    const name = str(a?.name, 80);
    const lat = num(a?.lat);
    const lng = num(a?.lng);
    if (!name || !validLatLng(lat, lng)) continue;
    out.push({ name, nameUr: str(a?.name_ur, 80) ?? name, lat: lat!, lng: lng!, city });
  }
  return out;
}

function parseCollections(raw: unknown): Collection[] {
  if (!Array.isArray(raw)) return [];
  const out: Collection[] = [];
  for (const c of raw.slice(0, 12)) {
    const key = str(c?.key, 40);
    const title = str(c?.title);
    const query = str(c?.query, 100);
    const category = c?.category as Category;
    if (!key || !title || !query || !CATEGORIES.includes(category)) continue;
    out.push({
      key,
      title,
      titleUr: str(c?.title_ur) ?? title,
      sub: str(c?.sub) ?? '',
      subUr: str(c?.sub_ur) ?? str(c?.sub) ?? '',
      query,
      category,
      icon: str(c?.icon, 40) ?? 'compass',
    });
  }
  return out;
}

function parseCity(r: CityRow): (City & { areas: Area[]; sort: number }) | null {
  const name = str(r?.name);
  const [lat, lng] = [num(r?.center_lat), num(r?.center_lng)];
  const box = { south: num(r?.south), west: num(r?.west), north: num(r?.north), east: num(r?.east) };
  if (!r || !ID.test(r.id ?? '') || !ID.test(r.region_id ?? '') || !name || !validLatLng(lat, lng)) return null;
  if (Object.values(box).some((v) => v === undefined) || box.south! >= box.north! || box.west! >= box.east!) return null;
  return {
    id: r.id,
    name,
    nameUr: str(r.name_ur) ?? name,
    regionId: r.region_id,
    center: { lat: lat!, lng: lng! },
    bbox: box as BBox,
    areas: parseAreas(r.areas, r.id),
    sort: num(r.sort) ?? 0,
  };
}

const union = (boxes: BBox[]): BBox => ({
  south: Math.min(...boxes.map((b) => b.south)),
  west: Math.min(...boxes.map((b) => b.west)),
  north: Math.max(...boxes.map((b) => b.north)),
  east: Math.max(...boxes.map((b) => b.east)),
});

/**
 * Builds the app's city list from the database rows. Bad rows are skipped, never fatal; returns
 * null when nothing usable is left, so the app keeps the list it already has.
 */
export function parseCatalog(regionRows: unknown, cityRows: unknown): Catalog | null {
  if (!Array.isArray(regionRows) || !Array.isArray(cityRows)) return null;
  const cities = cityRows.map(parseCity).filter((c): c is NonNullable<ReturnType<typeof parseCity>> => !!c).sort((a, b) => a.sort - b.sort);
  const regions: Region[] = [];
  const sorted = [...regionRows].filter((r): r is RegionRow => !!r && ID.test(r.id ?? '') && !!str(r.name)).sort((a, b) => (num(a.sort) ?? 0) - (num(b.sort) ?? 0));
  for (const r of sorted) {
    const own = cities.filter((c) => c.regionId === r.id);
    if (!own.length) continue;
    const areas = own.flatMap((c) => c.areas);
    // Every region needs at least one area to start in without GPS: the city centre.
    if (!areas.length) for (const c of own) areas.push({ name: c.name, nameUr: c.nameUr, lat: c.center.lat, lng: c.center.lng, city: c.id });
    regions.push({
      id: r.id,
      name: str(r.name)!,
      nameUr: str(r.name_ur) ?? str(r.name)!,
      bbox: union(own.map((c) => c.bbox)),
      cities: own.map((c) => c.id),
      areas,
      collections: parseCollections(r.collections),
      defaultArea: str(r.default_area, 80),
    });
  }
  if (!regions.length) return null;
  const listed = new Set(regions.map((r) => r.id));
  return {
    regions,
    cities: cities.filter((c) => listed.has(c.regionId)).map(({ id, name, nameUr, regionId, center, bbox }) => ({ id, name, nameUr, regionId, center, bbox })),
  };
}
