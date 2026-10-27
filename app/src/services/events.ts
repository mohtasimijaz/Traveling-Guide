import { rowToEvent, type EventRow } from '@/lib/rows';
import type { KarachiEvent } from '@/lib/types';
import { getSupabase } from './supabase';

/** Published events that haven't ended, soonest first. Empty without a backend. */
export async function upcomingEvents(limit = 30): Promise<KarachiEvent[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const since = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
  const { data, error } = await sb
    .from('events')
    .select('id,title,description,venue,lat,lng,starts_at,ends_at,price_text,image_url')
    .eq('is_published', true)
    .or(`ends_at.gte.${since},and(ends_at.is.null,starts_at.gte.${since})`)
    .order('starts_at', { ascending: true })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as EventRow[]).map(rowToEvent);
}
