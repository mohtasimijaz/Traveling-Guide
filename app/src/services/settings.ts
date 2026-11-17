import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_PLANNER_SETTINGS, parsePlannerSettings, type PlannerSettings } from '@/lib/fares';
import { getSupabase } from './supabase';

const CACHE_KEY = 'kg.plannerSettings.v1';

/**
 * Petrol price and fares set by the admin. Falls back to the last copy on the phone, then to
 * built-in defaults, so the planner always works offline.
 */
export async function loadPlannerSettings(): Promise<PlannerSettings> {
  const sb = getSupabase();
  if (sb) {
    try {
      const { data, error } = await sb.from('app_settings').select('value').eq('key', 'planner').maybeSingle();
      if (!error && data?.value) {
        AsyncStorage.setItem(CACHE_KEY, JSON.stringify(data.value)).catch(() => {});
        return parsePlannerSettings(data.value);
      }
    } catch {
      // Offline: use the cached copy.
    }
  }
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (raw) return parsePlannerSettings(JSON.parse(raw));
  } catch {
    // Corrupt cache.
  }
  return DEFAULT_PLANNER_SETTINGS;
}
