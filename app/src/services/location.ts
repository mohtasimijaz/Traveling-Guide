import * as Location from 'expo-location';
import { config } from '@/lib/config';
import { isValidLatLng } from '@/lib/geo';
import { fetchJson } from '@/lib/http';
import { isInKarachi, nearestArea } from '@/lib/karachi';
import { photonAreaLabel, photonReverseUrl } from '@/lib/photon';
import type { LatLng } from '@/lib/types';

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

/** Current position, or null if unavailable. Uses a recent cached fix first for speed. */
export async function currentPosition(): Promise<LatLng | null> {
  try {
    const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
    if (last && isValidLatLng({ lat: last.coords.latitude, lng: last.coords.longitude })) {
      return { lat: last.coords.latitude, lng: last.coords.longitude };
    }
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 12000)),
    ]);
    if (pos && isValidLatLng({ lat: pos.coords.latitude, lng: pos.coords.longitude })) {
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    }
  } catch {
    // Fall through: the caller uses the chosen area instead.
  }
  return null;
}

/** "Saddar" style label for a position, from free reverse geocoding with a local fallback. */
export async function areaLabel(p: LatLng): Promise<string> {
  try {
    const json = await fetchJson(photonReverseUrl(config.photonUrl, p), { timeoutMs: 6000, retries: 0 });
    const label = photonAreaLabel(json);
    if (label) return label;
  } catch {
    // Offline or rate limited.
  }
  return isInKarachi(p) ? nearestArea(p).name : 'Karachi';
}
