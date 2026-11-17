import { googleToPlace, type GooglePlaceRow } from '@/lib/google';
import type { Category, LatLng, Place } from '@/lib/types';
import { getSupabase } from './supabase';

export interface GoogleSource {
  nearby: (center: LatLng, radiusM: number, category?: Category) => Promise<Place[]>;
  search: (query: string, center: LatLng) => Promise<Place[]>;
}

/**
 * Google Places through the app's own server function (google-places), which holds the Google key
 * and the daily cap. Any problem (not set up, cap reached, offline) just means no Google places.
 */
async function call(body: object): Promise<Place[]> {
  const sb = getSupabase();
  if (!sb) return [];
  try {
    const { data, error } = await sb.functions.invoke('google-places', { body });
    if (error || !data || !Array.isArray(data.places)) return [];
    return (data.places as GooglePlaceRow[]).map(googleToPlace).filter((p): p is Place => !!p);
  } catch {
    return [];
  }
}

export const googlePlaces: GoogleSource = {
  nearby: (center, radiusM, category) => call({ mode: 'nearby', lat: center.lat, lng: center.lng, radius: Math.round(Math.min(Math.max(radiusM, 100), 20000)), category }),
  search: (query, center) => call({ mode: 'search', lat: center.lat, lng: center.lng, query: query.trim().slice(0, 100) }),
};
