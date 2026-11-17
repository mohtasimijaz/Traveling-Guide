import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from './publicBackend';

const env = (v: string | undefined) => (v ?? '').trim();

/**
 * Public configuration. The database address and key come from publicBackend.ts, so no build or
 * over-the-air update can ship without them; EXPO_PUBLIC_* variables in app/.env override them.
 */
export const config = {
  supabaseUrl: env(process.env.EXPO_PUBLIC_SUPABASE_URL) || PUBLIC_SUPABASE_URL,
  supabaseAnonKey: env(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) || PUBLIC_SUPABASE_ANON_KEY,
  // Free public OpenStreetMap servers, tried in this order (hedged; see PlacesService).
  overpassEndpoints: ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  photonUrl: 'https://photon.komoot.io',
  privacyPolicyUrl: '',
};

export const hasBackend = () => /^https:\/\/.+/.test(config.supabaseUrl) && config.supabaseAnonKey.length > 20;
