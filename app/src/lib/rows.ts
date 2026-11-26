import { safeUrl } from './osm';
import type { Category, CityId, KarachiEvent, Place, PriceBand, PriceStatus } from './types';

/** A row of the `places` table as Supabase returns it. */
export interface PlaceRow {
  id: string;
  name: string;
  category: string;
  kind: string;
  cuisine?: string | null;
  brand?: string | null;
  area?: string | null;
  city?: string | null;
  address?: string | null;
  phone?: string | null;
  website?: string | null;
  opening_hours?: string | null;
  price_band?: number | null;
  price_min?: number | null;
  price_max?: number | null;
  price_status?: string | null;
  price_confirmations?: number | null;
  free?: boolean | null;
  photo_url?: string | null;
  photo_credit?: string | null;
  wikidata?: string | null;
  tips?: string | null;
  rating_avg?: number | string | null;
  rating_count?: number | null;
  lat: number;
  lng: number;
  source?: string | null;
}

const CATEGORIES: Category[] = ['eat', 'stay', 'visit', 'need'];
/** City ids come from the cities list, so any well-formed id is accepted ("lahore", "dera-ghazi-khan"). */
const CITY_ID = /^[a-z][a-z0-9_-]{1,40}$/;
const STATUSES: PriceStatus[] = ['confirmed', 'estimated', 'unknown'];
const opt = <T>(v: T | null | undefined): T | undefined => (v === null || v === undefined || v === '' ? undefined : v);

export function rowToPlace(r: PlaceRow): Place | null {
  if (!r || typeof r.lat !== 'number' || typeof r.lng !== 'number' || !r.id || !r.name) return null;
  const category = CATEGORIES.includes(r.category as Category) ? (r.category as Category) : null;
  if (!category) return null;
  const band = r.price_band && r.price_band >= 1 && r.price_band <= 4 ? (r.price_band as PriceBand) : undefined;
  const rating = r.rating_avg == null ? undefined : Number(r.rating_avg);
  return {
    id: r.id,
    name: r.name,
    category,
    kind: r.kind || 'place',
    cuisine: opt(r.cuisine),
    brand: opt(r.brand),
    area: opt(r.area),
    city: typeof r.city === 'string' && CITY_ID.test(r.city) ? (r.city as CityId) : undefined,
    address: opt(r.address),
    phone: opt(r.phone),
    // Only real web addresses: never javascript:, intent: or other links that could run something.
    website: safeUrl(opt(r.website)),
    openingHours: opt(r.opening_hours),
    priceBand: band,
    priceMin: opt(r.price_min),
    priceMax: opt(r.price_max),
    priceStatus: STATUSES.includes(r.price_status as PriceStatus) ? (r.price_status as PriceStatus) : 'unknown',
    priceConfirmations: opt(r.price_confirmations),
    free: r.free ?? undefined,
    photoUrl: opt(r.photo_url),
    photoCredit: opt(r.photo_credit),
    wikidata: opt(r.wikidata),
    tips: opt(r.tips),
    ratingAvg: Number.isFinite(rating) ? rating : undefined,
    ratingCount: opt(r.rating_count),
    lat: r.lat,
    lng: r.lng,
    source: 'supabase',
  };
}

/** Columns written by the import script; user-generated fields (ratings, confirmed prices) are left alone. */
export function placeToImportRow(p: Place) {
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    kind: p.kind,
    cuisine: p.cuisine ?? null,
    brand: p.brand ?? null,
    area: p.area ?? null,
    city: p.city ?? null,
    city_review: p.cityReview ?? false,
    address: p.address ?? null,
    phone: p.phone ?? null,
    website: p.website ?? null,
    opening_hours: p.openingHours ?? null,
    price_band: p.priceBand ?? null,
    price_status: p.priceStatus,
    free: p.free ?? false,
    photo_url: p.photoUrl ?? null,
    photo_credit: p.photoCredit ?? null,
    wikidata: p.wikidata ?? null,
    lat: p.lat,
    lng: p.lng,
    source: p.source,
  };
}

export interface EventRow {
  id: string;
  title: string;
  description?: string | null;
  venue: string;
  lat?: number | null;
  lng?: number | null;
  starts_at: string;
  ends_at?: string | null;
  price_text?: string | null;
  image_url?: string | null;
}

export function rowToEvent(r: EventRow): KarachiEvent {
  return {
    id: r.id,
    title: r.title,
    description: opt(r.description),
    venue: r.venue,
    lat: opt(r.lat),
    lng: opt(r.lng),
    startsAt: r.starts_at,
    endsAt: opt(r.ends_at),
    priceText: opt(r.price_text),
    imageUrl: opt(r.image_url),
  };
}
