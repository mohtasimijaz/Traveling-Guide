import type { LatLng, Place } from './types';
import type { TravelMode } from './geo';

const coord = (n: number) => n.toFixed(6);

/**
 * Universal Google Maps directions link. On phones with Google Maps installed it opens the
 * app with turn-by-turn navigation; otherwise it opens Google Maps in the browser.
 * https://developers.google.com/maps/documentation/urls/get-started
 */
export function googleMapsDirectionsUrl(dest: LatLng & { googleId?: string }, mode: TravelMode = 'drive'): string {
  const travelmode = mode === 'walk' ? 'walking' : 'driving';
  // Places from Google carry their place id, which takes Google Maps to the exact entrance.
  const placeId = dest.googleId ? `&destination_place_id=${encodeURIComponent(dest.googleId)}` : '';
  return `https://www.google.com/maps/dir/?api=1&destination=${coord(dest.lat)},${coord(dest.lng)}${placeId}&travelmode=${travelmode}`;
}

export function googleMapsPlaceUrl(dest: LatLng): string {
  return `https://www.google.com/maps/search/?api=1&query=${coord(dest.lat)},${coord(dest.lng)}`;
}

export function telUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

export function shareMessage(place: Pick<Place, 'name' | 'address' | 'area' | 'lat' | 'lng'>): string {
  const where = place.address || place.area;
  return [place.name, where, googleMapsPlaceUrl(place)].filter(Boolean).join('\n');
}
