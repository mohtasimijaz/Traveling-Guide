import { haversineM } from './geo';
import { HIDDEN_FROM_HERITAGE } from './heritageHidden';
import { hoursStatus } from './openingHours';
import { hasPrices } from './price';
import { matchScore, normalize, queryIntent } from './search';
import type { LatLng, Place, PlaceFilters, PlaceWithDistance, SortKey } from './types';

export interface RankedPlace extends PlaceWithDistance {
  score: number;
  /** Set under "open now" when the hours are unknown, so it may actually be closed. */
  maybeClosed?: boolean;
}

/** True when the place passes the budget filter. Free places and places with no price data pass. */
export function withinBudget(place: Place, filters: PlaceFilters): boolean {
  if (!filters.maxBand) return true;
  if (place.free) return true;
  if (!hasPrices(place.category)) return true;
  if (!place.priceBand) return !filters.hideUnknownPrice;
  return place.priceBand <= filters.maxBand;
}

/**
 * Applies every filter in one pass and attaches distance and relevance.
 * "Open now" hides places known to be closed; places with unknown hours stay but rank lower.
 */
export function applyFilters(places: Place[], filters: PlaceFilters, origin: LatLng, now: Date = new Date()): RankedPlace[] {
  const query = filters.query?.trim() ?? '';
  const intent = query ? queryIntent(query) : undefined;
  // "Landmarks and heritage" (or a search for heritage/landmarks) leaves out homes and businesses that
  // the map wrongly lists as historic; they still show in the general Visit list.
  const heritage = !!intent?.kinds?.includes('historic');
  const area = normalize(filters.area);
  const out: RankedPlace[] = [];
  for (const place of places) {
    if (filters.category && place.category !== filters.category) continue;
    if (heritage && HIDDEN_FROM_HERITAGE.has(place.id)) continue;
    const distanceM = haversineM(origin, place);
    if (filters.radiusM && distanceM > filters.radiusM) continue;
    if (!withinBudget(place, filters)) continue;
    if (area && !normalize(place.area).includes(area)) continue;
    let score = 1;
    let maybeClosed = false;
    if (query) {
      score = matchScore(place, query, intent);
      if (score <= 0) continue;
    }
    if (filters.openNow) {
      const status = hoursStatus(place.openingHours, now);
      if (status?.state === 'closed') continue;
      if (!status) maybeClosed = true;
    }
    out.push({ ...place, distanceM, score, maybeClosed });
  }
  return out;
}

const priceRank = (p: Place) => (p.free ? 0 : p.priceBand ?? 9);

/** Bayesian average so one 5-star review doesn't beat fifty 4.6-star reviews. */
export function weightedRating(p: Place): number {
  const count = p.ratingCount ?? 0;
  if (!count || p.ratingAvg == null) return 0;
  const prior = 3.8;
  const weight = 5;
  return (p.ratingAvg * count + prior * weight) / (count + weight);
}

/**
 * Nearest first by the real road distance where it is known (straight line x 1.35 where it isn't yet),
 * so a place across a canal doesn't come before one down the street. Places with unknown hours stay
 * after the open ones.
 */
export function sortByRoad<T extends RankedPlace>(list: T[], trip: (p: T) => { kind: string; distanceM: number }): T[] {
  const along = (p: T) => {
    const info = trip(p);
    return info.kind === 'road' ? info.distanceM : p.distanceM * 1.35;
  };
  return [...list].sort((a, b) => Number(!!a.maybeClosed) - Number(!!b.maybeClosed) || along(a) - along(b));
}

export interface RoadLimit<T> {
  /** Places within the limit by road (or very likely to be, while the road is still being measured). */
  shown: T[];
  /** Near the limit and not measured yet: hidden until the road distance is known. */
  pending: number;
}

/**
 * "Within 5 km" means 5 km along the roads, the distance the card shows, not as the crow flies.
 * Places measured beyond the limit are left out. A place still being measured is shown only when
 * even a winding road would keep it inside the limit, so the list never shows a place and then
 * drops it a second later.
 */
export function withinByRoad<T extends RankedPlace>(list: T[], limitM: number, trip: (p: T) => { kind: string; distanceM: number }): RoadLimit<T> {
  const shown: T[] = [];
  let pending = 0;
  for (const p of list) {
    const info = trip(p);
    if (info.kind === 'road') {
      if (info.distanceM <= limitM) shown.push(p);
    } else if (info.kind === 'loading' && p.distanceM * 1.35 > limitM) {
      pending++;
    } else {
      // Routing failed: the card says "(straight line)", and the straight line is inside the limit.
      shown.push(p);
    }
  }
  return { shown, pending };
}

export function sortPlaces<T extends RankedPlace>(list: T[], key: SortKey): T[] {
  const copy = [...list];
  const byDistance = (a: T, b: T) => a.distanceM - b.distanceM;
  switch (key) {
    case 'price':
      return copy.sort((a, b) => priceRank(a) - priceRank(b) || byDistance(a, b));
    case 'rating':
      return copy.sort((a, b) => weightedRating(b) - weightedRating(a) || byDistance(a, b));
    case 'relevance':
      return copy.sort((a, b) => Number(!!a.maybeClosed) - Number(!!b.maybeClosed) || b.score - a.score || byDistance(a, b));
    case 'distance':
    default: {
      // Under "open now", places with unknown hours go after the ones known to be open.
      const tier = (p: T) => (p.maybeClosed ? 1 : 0);
      return copy.sort((a, b) => tier(a) - tier(b) || byDistance(a, b));
    }
  }
}

/** Keeps the first occurrence of each id, and drops near-identical copies (same name within 40 m). */
export function dedupePlaces<T extends Place>(list: T[]): T[] {
  const byId = new Set<string>();
  const cells = new Map<string, T[]>();
  const out: T[] = [];
  for (const p of list) {
    if (byId.has(p.id)) continue;
    // Bucket by ~110 m grid cell so the duplicate check stays fast for large lists.
    const key = `${Math.round(p.lat * 1000)}:${Math.round(p.lng * 1000)}`;
    const name = normalize(p.name);
    let dup = false;
    for (let dx = -1; dx <= 1 && !dup; dx++) {
      for (let dy = -1; dy <= 1 && !dup; dy++) {
        const [a, b] = key.split(':').map(Number);
        const near = cells.get(`${a + dx}:${b + dy}`);
        if (near?.some((q) => normalize(q.name) === name && haversineM(p, q) < 40)) dup = true;
      }
    }
    if (dup) continue;
    byId.add(p.id);
    const bucket = cells.get(key);
    if (bucket) bucket.push(p);
    else cells.set(key, [p]);
    out.push(p);
  }
  return out;
}
