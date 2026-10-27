import type { LatLng } from './types';

const EARTH_RADIUS_M = 6371008.8;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Bounding box that contains every point within `radiusM` of `center`. */
export function boundingBox(center: LatLng, radiusM: number) {
  const dLat = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const cos = Math.max(0.01, Math.cos(toRad(center.lat)));
  const dLng = dLat / cos;
  return {
    south: center.lat - dLat,
    north: center.lat + dLat,
    west: center.lng - dLng,
    east: center.lng + dLng,
  };
}

export function isValidLatLng(p: Partial<LatLng> | null | undefined): p is LatLng {
  return (
    !!p &&
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180
  );
}

export function formatDistance(m: number): string {
  if (!Number.isFinite(m) || m < 0) return '';
  const metres = Math.round(m / 10) * 10;
  if (metres < 1000) return `${Math.max(10, metres)} m`;
  // Round in integer tenths: (0.95).toFixed(1) is "0.9" because of floating point.
  const tenths = Math.round(m / 100);
  return tenths < 100 ? `${Math.floor(tenths / 10)}.${tenths % 10} km` : `${Math.round(m / 1000)} km`;
}

// Streets are not straight lines; these factors turn crow-flies distance into a road estimate.
const WALK_DETOUR = 1.25;
const WALK_KMH = 4.5;
const DRIVE_DETOUR = 1.35;
// Average door-to-door car speed inside Karachi including traffic.
const DRIVE_KMH = 20;

export type TravelMode = 'walk' | 'drive';

/** Estimated minutes, used when no routing API is available. */
export function estimateMinutes(distanceM: number, mode: TravelMode): number {
  if (!Number.isFinite(distanceM) || distanceM <= 0) return 1;
  const km = distanceM / 1000;
  const hours = mode === 'walk' ? (km * WALK_DETOUR) / WALK_KMH : (km * DRIVE_DETOUR) / DRIVE_KMH + 3 / 60;
  return Math.max(1, Math.round(hours * 60));
}

/** Walking is suggested up to 1.5 km, driving beyond. */
export function suggestedMode(distanceM: number): TravelMode {
  return distanceM <= 1500 ? 'walk' : 'drive';
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
