import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseCatalog } from '@/lib/catalogRows';
import type { Catalog } from '@/lib/regions';
import { getSupabase } from './supabase';

const KEY = 'kg.catalog.v1';

/** The city list saved on the phone last time, so new cities work offline too. */
export async function cachedCatalog(): Promise<Catalog | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const { regions, cities } = JSON.parse(raw);
    return parseCatalog(regions, cities);
  } catch {
    return null;
  }
}

/**
 * The current city list from the database (tables `regions` and `cities`). Cities added there
 * appear on every phone the next time the app opens, with no app update. Null when offline or
 * when the database has no usable list.
 */
export async function fetchCatalog(): Promise<Catalog | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const [regions, cities] = await Promise.all([
    sb.from('regions').select('*').eq('active', true),
    sb.from('cities').select('*').eq('active', true),
  ]);
  if (regions.error || cities.error) return null;
  const catalog = parseCatalog(regions.data, cities.data);
  if (catalog) AsyncStorage.setItem(KEY, JSON.stringify({ regions: regions.data, cities: cities.data })).catch(() => {});
  return catalog;
}
