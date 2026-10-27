import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Place } from '@/lib/types';
import { getSupabase } from './supabase';

const KEY = 'kg.favorites.v1';
const MAX = 300;

/** Saved places live on the device (so they work offline) and sync to the account when signed in. */
export async function loadFavorites(): Promise<Place[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.id === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveFavorites(list: Place[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
}

export async function syncFavorite(placeId: string, saved: boolean) {
  const sb = getSupabase();
  if (!sb) return;
  const { data } = await sb.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return;
  if (saved) await sb.from('favorites').upsert({ user_id: userId, place_id: placeId }, { onConflict: 'user_id,place_id' });
  else await sb.from('favorites').delete().eq('user_id', userId).eq('place_id', placeId);
}
