export type Category = 'eat' | 'stay' | 'visit' | 'need';

/** 1 = under Rs 1,000, 2 = Rs 1,000–2,500, 3 = Rs 2,500–5,000, 4 = Rs 5,000+ (per person). */
export type PriceBand = 1 | 2 | 3 | 4;

/** confirmed = admin or 3+ agreeing users; estimated = calculated automatically; unknown = no data. */
export type PriceStatus = 'confirmed' | 'estimated' | 'unknown';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Place extends LatLng {
  /** Stable id: "osm:node/123" for OpenStreetMap places, a uuid for places added in-app. */
  id: string;
  name: string;
  category: Category;
  /** Fine-grained type, e.g. "restaurant", "fast_food", "hotel", "museum", "pharmacy". */
  kind: string;
  cuisine?: string;
  brand?: string;
  area?: string;
  address?: string;
  phone?: string;
  website?: string;
  /** Raw OpenStreetMap opening_hours value, parsed by lib/openingHours. */
  openingHours?: string;
  priceBand?: PriceBand;
  priceMin?: number;
  priceMax?: number;
  priceStatus: PriceStatus;
  priceConfirmations?: number;
  /** Entry price for sights; 0 means free. */
  free?: boolean;
  photoUrl?: string;
  photoCredit?: string;
  wikidata?: string;
  tips?: string;
  ratingAvg?: number;
  ratingCount?: number;
  source: 'osm' | 'photon' | 'user' | 'supabase';
}

export interface PlaceWithDistance extends Place {
  distanceM: number;
}

export interface PlaceFilters {
  category?: Category;
  /** Show places at or under this band. Places with no price are kept unless `hideUnknownPrice`. */
  maxBand?: PriceBand;
  hideUnknownPrice?: boolean;
  radiusM?: number;
  openNow?: boolean;
  area?: string;
  query?: string;
}

export type SortKey = 'distance' | 'price' | 'rating' | 'relevance';

export interface KarachiEvent {
  id: string;
  title: string;
  description?: string;
  venue: string;
  lat?: number;
  lng?: number;
  startsAt: string;
  endsAt?: string;
  priceText?: string;
  imageUrl?: string;
}
