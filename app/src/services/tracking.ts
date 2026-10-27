import AsyncStorage from '@react-native-async-storage/async-storage';
import { Tracker, type TrackEvent } from '@/lib/tracking';
import { getSupabase } from './supabase';

export function toActivityRow(e: TrackEvent) {
  return {
    type: e.type,
    created_at: e.at,
    device_id: e.deviceId,
    user_id: e.userId ?? null,
    query: e.query ?? null,
    place_id: e.placeId ?? null,
    payload: e.payload ?? null,
    lat: e.lat ?? null,
    lng: e.lng ?? null,
  };
}

export const tracker = new Tracker({
  storage: AsyncStorage,
  sink: async (events) => {
    const sb = getSupabase();
    // Without a backend there is nowhere to send events; they are discarded.
    if (!sb) return;
    const { error } = await sb.from('activity_events').insert(events.map(toActivityRow));
    if (error) throw error;
  },
});

const DEVICE_KEY = 'kg.device.v1';

/** Random per-install id so the admin can follow one device's activity without an account. */
export async function getDeviceId(): Promise<string> {
  try {
    const existing = await AsyncStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
  } catch {
    // Generate a fresh one below.
  }
  const id = 'dev_' + Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8)).join('');
  try {
    await AsyncStorage.setItem(DEVICE_KEY, id);
  } catch {
    // Not persisted: a new id next launch is acceptable.
  }
  return id;
}
