// Pure helpers for the Karachi import. The OSM mapping and price estimates are shared with the
// app (app/src/lib) so the database and the app's live fallback classify places identically.
import { haversineM } from '../../app/src/lib/geo';
import { nearestArea } from '../../app/src/lib/karachi';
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
 * well-known Karachi area. Uses a coarse grid so 50,000 lookups stay fast.
 */
export function buildAreaLookup(suburbs: NamedPoint[], maxM = 2500): (p: LatLng) => string {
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
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        for (const s of grid.get(`${r + dr}:${c + dc}`) ?? []) {
          const d = haversineM(p, s);
          if (d < bestD) {
            bestD = d;
            best = s;
          }
        }
      }
    }
    return best ? best.name : nearestArea(p).name;
  };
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
