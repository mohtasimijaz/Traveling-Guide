import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { config } from '@/lib/config';
import { isValidLatLng } from '@/lib/geo';
import { fetchJson, hedged } from '@/lib/http';
import { nearestArea, regionFor } from '@/lib/regions';
import { photonAreaLabel, photonCityName, photonReverseUrl, photonSpot } from '@/lib/photon';
import { nominatimReverseUrl, parseNominatim, type SpotLabel } from '@/lib/reverse';
import type { LatLng } from '@/lib/types';

const NOMINATIM = 'https://nominatim.openstreetmap.org';

/** A GPS reading, with how accurate the phone says it is (metres). */
export interface Fix extends LatLng {
  accuracyM?: number;
}

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export async function getPermission(): Promise<PermissionState> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'denied';
  }
}

export async function requestPermission(): Promise<PermissionState> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    return status === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

const toLatLng = (pos: Location.LocationObject | null | undefined): Fix | null => {
  if (!pos) return null;
  const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
  if (!isValidLatLng(p)) return null;
  const acc = pos.coords.accuracy;
  return typeof acc === 'number' && Number.isFinite(acc) && acc > 0 ? { ...p, accuracyM: acc } : p;
};

/**
 * True when Android only shares the user's approximate location ("Precise" switched off), which puts
 * them somewhere within 1-3 km instead of where they are sitting.
 */
export async function approximateOnly(): Promise<boolean> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    return perm.status === 'granted' && perm.android?.accuracy === 'coarse';
  } catch {
    return false;
  }
}

/** The phone's last reading (up to 10 minutes old), for showing something at once while GPS warms up. */
export async function lastKnownPosition(): Promise<Fix | null> {
  try {
    return toLatLng(await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 }));
  } catch {
    return null;
  }
}

/**
 * The user's exact position from GPS (accurate to a few metres outdoors), or null if no fix comes
 * within 15 s. A reading from the last 30 s that is already accurate to 30 m is used straight away.
 */
export async function currentPosition(): Promise<Fix | null> {
  try {
    const recent = await Location.getLastKnownPositionAsync({ maxAge: 30 * 1000, requiredAccuracy: 30 });
    const fast = toLatLng(recent);
    if (fast) return fast;
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }),
      new Promise<null>((r) => setTimeout(() => r(null), 15000)),
    ]);
    return toLatLng(pos);
  } catch {
    return null; // The caller keeps the last reading or uses the chosen area.
  }
}

/**
 * Follows the user while the app is open, so distances are always from where they are now. Calls
 * `onFix` when they have moved 10 m or more (at most every 5 s). Returns a function that stops it.
 */
export async function watchPosition(onFix: (p: Fix) => void): Promise<() => void> {
  try {
    const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 10, timeInterval: 5000 }, (pos) => {
      // Readings worse than 100 m (no GPS yet, only mobile towers) would make distances wrong.
      if (pos.coords.accuracy != null && pos.coords.accuracy > 100) return;
      const p = toLatLng(pos);
      if (p) onFix(p);
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

export interface PlaceLabel {
  /** "Saddar", "F-7", "Gulberg". */
  area: string;
  /** City name from the map ("Lahore"), used for cities we haven't listed yet. */
  cityName?: string;
  /** The street and block the user is on ("Street 42, Sector F Safari Homes"). */
  spot?: string;
  /** False when no map service answered and the name is only the nearest area from our own list. */
  exact: boolean;
}

function photonLabel(json: unknown): SpotLabel | null {
  const area = photonAreaLabel(json);
  if (!area) return null;
  const spot = photonSpot(json) ?? undefined;
  return { area, cityName: photonCityName(json) ?? undefined, spot: spot && spot.toLowerCase() !== area.toLowerCase() ? spot : undefined };
}

/**
 * Where a position is, in words, from two free map services: Nominatim (names the street and the
 * sector) and Photon as a backup. Our own area list is the offline fallback, marked `exact: false`
 * so the app tries again.
 */
export async function areaLabel(p: LatLng): Promise<PlaceLabel> {
  const fallback = nearestArea(p, regionFor(p))?.name;
  // Nominatim asks apps to identify themselves; browsers send the page address instead.
  const headers: Record<string, string> = Platform.OS === 'web' ? {} : { 'User-Agent': 'TravellingGuide/1.2 (+https://travelling-guide.expo.app)' };
  const ask = (url: string, parse: (json: unknown) => SpotLabel | null, extra: Record<string, string> = {}) => async (signal: AbortSignal) => {
    const found = parse(await fetchJson(url, { timeoutMs: 7000, retries: 1, signal, headers: extra }));
    if (!found) throw new Error('No name for this spot');
    return found;
  };
  try {
    const found = await hedged([ask(nominatimReverseUrl(NOMINATIM, p), parseNominatim, headers), ask(photonReverseUrl(config.photonUrl, p), photonLabel)], 2500);
    return { ...found, exact: true };
  } catch {
    // Offline, rate limited, or no names on the map here.
  }
  return { area: fallback ?? '', exact: false };
}
