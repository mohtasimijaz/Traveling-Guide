/** Public configuration read from EXPO_PUBLIC_* variables in app/.env (see .env.example). */
export const config = {
  supabaseUrl: (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim(),
  supabaseAnonKey: (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim(),
  // Free public OpenStreetMap servers, tried in this order (hedged; see PlacesService).
  overpassEndpoints: ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  photonUrl: 'https://photon.komoot.io',
  privacyPolicyUrl: '',
};

export const hasBackend = () => /^https:\/\/.+/.test(config.supabaseUrl) && config.supabaseAnonKey.length > 20;
