import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const configured = /^https:\/\//.test(url) && key.length > 20;
export const supabase: SupabaseClient | null = configured ? createClient(url, key) : null;

export function sb(): SupabaseClient {
  if (!supabase) throw new Error('Supabase is not configured. Copy .env.example to .env and fill it in.');
  return supabase;
}

/** "27 Oct, 9:41 pm" in Pakistan time, whatever the admin's computer is set to. */
export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
}

export const EVENT_LABELS: Record<string, string> = {
  app_open: 'Opened app',
  search: 'Searched',
  view_place: 'Viewed place',
  navigate: 'Navigated',
  call: 'Called',
  save_place: 'Saved place',
  filter: 'Changed filter',
  category: 'Picked category',
  report_price: 'Reported price',
  rate: 'Rated',
  add_photo: 'Added photo',
  submit_place: 'Added place',
  view_event: 'Viewed event',
  plan_day: 'Planned a day',
};

export interface ActivityRow {
  id: number;
  type: string;
  device_id: string;
  user_id: string | null;
  query: string | null;
  place_id: string | null;
  payload: Record<string, unknown> | null;
  lat: number | null;
  lng: number | null;
  created_at: string;
}

/** One line a human can read: "Searched "biryani" · 24.861, 67.029". */
export function describeActivity(a: ActivityRow, placeNames: Record<string, string> = {}): string {
  const label = EVENT_LABELS[a.type] ?? a.type;
  const parts = [label];
  if (a.query) parts.push(`"${a.query}"`);
  if (a.place_id) parts.push(placeNames[a.place_id] ?? a.place_id);
  if (a.payload && typeof a.payload === 'object') {
    const p = a.payload as Record<string, unknown>;
    if (p.category && a.type === 'category') parts.push(String(p.category));
    if ('band' in p && a.type === 'filter') parts.push(p.band ? `budget ${p.band}` : 'any budget');
  }
  return parts.join(' · ');
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Quote everything and neutralise spreadsheet formulas (=, +, -, @) from user-typed searches.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  return [columns.map(csvCell).join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(','))].join('\r\n');
}

export function downloadText(name: string, text: string, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export interface EventDraft {
  title: string;
  venue: string;
  starts_at: string;
  ends_at?: string;
  description?: string;
  price_text?: string;
  lat?: string;
  lng?: string;
}

/** Validates the event form. Returns a map of field → message; empty when valid. */
export function validateEvent(e: EventDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (e.title.trim().length < 2) errors.title = 'Enter a title';
  if (!e.venue.trim()) errors.venue = 'Enter a venue';
  const start = Date.parse(e.starts_at);
  if (!e.starts_at || Number.isNaN(start)) errors.starts_at = 'Pick a start date and time';
  if (e.ends_at) {
    const end = Date.parse(e.ends_at);
    if (Number.isNaN(end)) errors.ends_at = 'Pick a valid end time';
    else if (!errors.starts_at && end < start) errors.ends_at = 'End must be after start';
  }
  const hasLat = !!e.lat?.trim();
  const hasLng = !!e.lng?.trim();
  if (hasLat !== hasLng) errors.lat = 'Enter both latitude and longitude, or neither';
  if (hasLat && hasLng) {
    const lat = Number(e.lat);
    const lng = Number(e.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !(lat >= 23.5 && lat <= 37.2 && lng >= 60.8 && lng <= 77.9)) errors.lat = 'Location must be in Pakistan';
  }
  return errors;
}

/** "Rs 800–1,000" → [800, 1000]; validates admin price edits. */
export function parsePriceRange(min: string, max: string): { min: number | null; max: number | null; error?: string } {
  const clean = (s: string) => s.replace(/[,\s]/g, '').replace(/^rs\.?/i, '');
  if (!min.trim() && !max.trim()) return { min: null, max: null };
  const a = Number(clean(min));
  const b = Number(clean(max || min));
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return { min: null, max: null, error: 'Use whole rupees' };
  if (b < a) return { min: null, max: null, error: 'Maximum must be at least the minimum' };
  return { min: a, max: b };
}
