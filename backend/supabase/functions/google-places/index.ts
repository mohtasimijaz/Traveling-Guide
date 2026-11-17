// Supabase Edge Function "google-places": the only place that talks to Google Places, so the Google
// key never ships inside the app. Every call first takes one from today's allowance in the database
// (google_usage_take), so usage can never pass the daily cap the admin sets.
//
// Deploy: Supabase dashboard > Edge Functions > Deploy a new function > Via editor, name it
// "google-places", paste this whole file, Deploy. Then Edge Functions > Secrets: add
// GOOGLE_MAPS_API_KEY. (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.)
//
// No imports, so the same file runs on Supabase (Deno) and in the project's tests (Node).

export type Category = 'eat' | 'stay' | 'visit' | 'need';

export interface GoogleRequest {
  mode: 'nearby' | 'search';
  lat: number;
  lng: number;
  /** Metres, nearby mode. */
  radius?: number;
  category?: Category;
  /** Search mode. */
  query?: string;
}

/** What the app receives: only fields from Google's "Pro" level, the cheapest with names and positions. */
export interface GooglePlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
  types: string[];
  primaryType?: string;
  address?: string;
}

export interface GoogleResponse {
  places: GooglePlace[];
  /** Why there are no places: not set up, switched off or today's cap reached, bad request, or Google failed. */
  reason?: 'not_configured' | 'cap' | 'bad_request' | 'google_error';
}

export interface Deps {
  apiKey: string;
  /** Takes one call from today's allowance; false when switched off or the cap is used up. */
  takeQuota: () => Promise<boolean>;
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
}

const FIELDS = ['places.id', 'places.displayName', 'places.location', 'places.types', 'places.primaryType', 'places.formattedAddress'].join(',');

/** Google place types asked for per tab. All are standard "Table A" types. */
export const TYPES: Record<Category, string[]> = {
  eat: ['restaurant', 'cafe', 'bakery', 'meal_takeaway'],
  stay: ['lodging'],
  visit: ['tourist_attraction', 'museum', 'park', 'shopping_mall', 'art_gallery', 'zoo', 'amusement_park'],
  need: ['bank', 'atm', 'pharmacy', 'hospital', 'mosque', 'gas_station', 'police', 'supermarket', 'bus_station'],
};

const inPakistan = (lat: number, lng: number) => lat >= 23.5 && lat <= 37.2 && lng >= 60.8 && lng <= 77.9;

/** Checks a request from the app. Null when it isn't one we serve (keeps the allowance for real use). */
export function parseRequest(body: unknown): GoogleRequest | null {
  const b = body as Partial<GoogleRequest> | null;
  if (!b || (b.mode !== 'nearby' && b.mode !== 'search')) return null;
  const lat = Number(b.lat);
  const lng = Number(b.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inPakistan(lat, lng)) return null;
  const category = b.category && b.category in TYPES ? b.category : undefined;
  if (b.mode === 'nearby') {
    const radius = Math.round(Number(b.radius ?? 3000));
    if (!Number.isFinite(radius) || radius < 100 || radius > 20000) return null;
    return { mode: 'nearby', lat, lng, radius, category };
  }
  const query = typeof b.query === 'string' ? b.query.trim().slice(0, 100) : '';
  if (query.length < 2) return null;
  return { mode: 'search', lat, lng, query, category };
}

/** The Google Places API (New) call for a request. */
export function googleCall(r: GoogleRequest): { url: string; body: object } {
  const center = { latitude: r.lat, longitude: r.lng };
  if (r.mode === 'nearby') {
    return {
      url: 'https://places.googleapis.com/v1/places:searchNearby',
      body: {
        includedTypes: r.category ? TYPES[r.category] : Object.values(TYPES).flat(),
        maxResultCount: 20,
        rankPreference: 'DISTANCE',
        locationRestriction: { circle: { center, radius: r.radius } },
        languageCode: 'en',
        regionCode: 'pk',
      },
    };
  }
  return {
    url: 'https://places.googleapis.com/v1/places:searchText',
    body: {
      textQuery: r.query,
      maxResultCount: 20,
      locationBias: { circle: { center, radius: 30000 } },
      languageCode: 'en',
      regionCode: 'pk',
    },
  };
}

/** Google's answer reduced to the fields the app uses; broken entries are skipped. */
export function toPlaces(json: unknown): GooglePlace[] {
  const list = (json as { places?: unknown[] } | null)?.places;
  if (!Array.isArray(list)) return [];
  const out: GooglePlace[] = [];
  for (const p of list.slice(0, 20) as Record<string, any>[]) {
    const lat = Number(p?.location?.latitude);
    const lng = Number(p?.location?.longitude);
    const name = typeof p?.displayName?.text === 'string' ? p.displayName.text.trim().slice(0, 120) : '';
    if (typeof p?.id !== 'string' || !name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      id: p.id.slice(0, 200),
      name,
      lat,
      lng,
      types: Array.isArray(p.types) ? p.types.filter((t: unknown) => typeof t === 'string').slice(0, 20) : [],
      primaryType: typeof p.primaryType === 'string' ? p.primaryType : undefined,
      address: typeof p.formattedAddress === 'string' ? p.formattedAddress.slice(0, 300) : undefined,
    });
  }
  return out;
}

export async function handle(body: unknown, deps: Deps): Promise<{ status: number; json: GoogleResponse }> {
  const r = parseRequest(body);
  if (!r) return { status: 400, json: { places: [], reason: 'bad_request' } };
  if (!deps.apiKey) return { status: 200, json: { places: [], reason: 'not_configured' } };
  if (!(await deps.takeQuota())) return { status: 200, json: { places: [], reason: 'cap' } };
  const call = googleCall(r);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await deps.fetch(call.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': deps.apiKey, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify(call.body),
      signal: controller.signal,
    });
    if (!res.ok) return { status: 200, json: { places: [], reason: 'google_error' } };
    return { status: 200, json: { places: toPlaces(await res.json()) } };
  } catch {
    return { status: 200, json: { places: [], reason: 'google_error' } };
  } finally {
    clearTimeout(timer);
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void } | undefined;

if (typeof Deno !== 'undefined') {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    const url = Deno!.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno!.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const body = await req.json().catch(() => null);
    const result = await handle(body, {
      apiKey: Deno!.env.get('GOOGLE_MAPS_API_KEY') ?? '',
      takeQuota: async () => {
        const res = await fetch(`${url}/rest/v1/rpc/google_usage_take`, {
          method: 'POST',
          headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
          body: '{}',
        });
        return res.ok && (await res.json()) === true;
      },
      fetch: (u, init) => fetch(u, init),
    });
    return new Response(JSON.stringify(result.json), { status: result.status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  });
}
