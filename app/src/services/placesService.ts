import type { SupabaseClient } from '@supabase/supabase-js';
import { dedupePlaces } from '@/lib/filters';
import { haversineM } from '@/lib/geo';
import { fetchJson as defaultFetchJson, hedged, type FetchJsonOptions } from '@/lib/http';
import { buildAroundQuery, overpassProblem, parseOverpass } from '@/lib/osm';
import { photonSearchUrl, photonToPlaces } from '@/lib/photon';
import { rowToPlace, type PlaceRow } from '@/lib/rows';
import { mergeGoogle } from '@/lib/google';
import { matchScore, queryIntent } from '@/lib/search';
import type { KeyValueStorage } from '@/lib/tracking';
import type { Category, LatLng, Place, PriceBand } from '@/lib/types';
import type { GoogleSource } from './googlePlaces';

/** The most places the database returns for one nearby search: wide circles hold more. */
export const nearbyLimit = (radiusM: number) => (radiusM > 10000 ? 500 : 300);

/** Search stays within the user's region: 80 km covers Islamabad, Rawalpindi or all of Karachi. */
export const SEARCH_MAX_M = 80_000;
/** How far a search for a kind of place ("heritage", "museum") reaches: the whole city, like the 50 km distance. */
export const KIND_SEARCH_M = 50_000;
const KIND_SEARCH_LIMIT = 1000;

export interface NearbyParams {
  center: LatLng;
  radiusM: number;
  category?: Category;
  maxBand?: PriceBand;
  signal?: AbortSignal;
}

export interface PlacesDeps {
  fetchJson?: <T>(url: string, opts?: FetchJsonOptions) => Promise<T>;
  getSupabase?: () => SupabaseClient | null;
  storage?: KeyValueStorage;
  overpassEndpoints: string[];
  photonUrl: string;
  now?: () => number;
  /** How long to wait for one OpenStreetMap mirror before also asking the next. */
  hedgeMs?: number;
  /** Pause before the second database try (tests set 0). */
  retryDelayMs?: number;
  /** How long one database try may take (tests set it short). */
  dbTimeoutMs?: number;
  /** Google Places through the server function; asked only where our own data is thin. */
  google?: GoogleSource;
  /**
   * True where the database holds the whole city (Karachi, Islamabad & Rawalpindi). There an empty
   * database answer really means "nothing here", so the app says so at once instead of waiting up
   * to a minute for the free map servers to say the same.
   */
  covered?: (p: LatLng) => boolean;
}

export interface NearbyResult {
  places: Place[];
  /** True when the network failed and these came from the offline cache. */
  fromCache: boolean;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
/** Google is asked when fewer than this many of our own places lie within GOOGLE_NEAR_M of the user. */
const GOOGLE_FILL_BELOW = 8;
const GOOGLE_NEAR_M = 1000;
/** …or when a name search finds fewer than this many matches. */
const GOOGLE_SEARCH_BELOW = 5;
const DB_ATTEMPTS = 2;
/** Long enough for a slow mobile connection, short enough not to leave people staring at a spinner. */
const DB_TIMEOUT_MS = 10000;
/** One free map server may take this long; the others are tried meanwhile. */
const OVERPASS_TIMEOUT_MS = 25000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timed out')), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      }
    );
  });
}
const PERSIST_PREFIX = 'kg.places.';
const MAX_PERSISTED_KEYS = 12;

interface CacheEntry {
  at: number;
  places: Place[];
}

/**
 * Finds places. Uses the Travelling Guide database when it is connected and falls back to live
 * OpenStreetMap data (Overpass) when it isn't, fails, or has nothing for the area yet.
 */
export class PlacesService {
  private memory = new Map<string, CacheEntry>();
  private inflight = new Map<string, Promise<Place[]>>();
  private known = new Map<string, Place>();
  private fetchJson: NonNullable<PlacesDeps['fetchJson']>;
  private now: () => number;

  constructor(private deps: PlacesDeps) {
    this.fetchJson = deps.fetchJson ?? defaultFetchJson;
    this.now = deps.now ?? Date.now;
  }

  /** Every place this session has seen, for instant detail screens. */
  remember(places: Place[]) {
    for (const p of places) this.known.set(p.id, p);
    // Keep memory bounded on long sessions.
    if (this.known.size > 5000) {
      const extra = this.known.size - 5000;
      let i = 0;
      for (const k of this.known.keys()) {
        if (i++ >= extra) break;
        this.known.delete(k);
      }
    }
  }

  getKnown(id: string): Place | undefined {
    return this.known.get(id);
  }

  cacheKey(p: NearbyParams): string {
    // ~110 m grid so small GPS jitter reuses the same results.
    return `${p.category ?? 'all'}:${p.center.lat.toFixed(3)}:${p.center.lng.toFixed(3)}:${Math.round(p.radiusM)}`;
  }

  async nearby(params: NearbyParams): Promise<NearbyResult> {
    const key = this.cacheKey(params);
    const hit = this.memory.get(key);
    if (hit && this.now() - hit.at < CACHE_TTL_MS) return { places: hit.places, fromCache: false };

    let request = this.inflight.get(key);
    if (!request) {
      request = this.loadNearby(params).finally(() => this.inflight.delete(key));
      this.inflight.set(key, request);
    }
    try {
      const places = await request;
      // An empty answer is never kept: on a weak connection it is usually a failed lookup, and
      // keeping it would show "nothing here" for 10 minutes after the connection recovers.
      if (places.length) {
        this.memory.set(key, { at: this.now(), places });
        this.remember(places);
        // Google results are never kept on the phone (Google's terms); only our own places are.
        void this.persist(key, places.filter((p) => p.source !== 'google'));
      }
      return { places, fromCache: false };
    } catch (e) {
      const saved = hit?.places ?? (await this.loadPersisted(key));
      if (saved) {
        this.remember(saved);
        return { places: saved, fromCache: true };
      }
      throw e;
    }
  }

  /**
   * Our own places (database, else live OpenStreetMap), topped up from Google where they are thin
   * close to the user. If our sources fail but Google answers, Google's places are shown.
   */
  private async loadNearby(params: NearbyParams): Promise<Place[]> {
    let own: Place[] = [];
    let failure: unknown = null;
    try {
      own = await this.loadOwn(params);
    } catch (e) {
      failure = e;
    }
    const google = this.deps.google;
    const close = own.filter((p) => haversineM(params.center, p) <= Math.min(params.radiusM, GOOGLE_NEAR_M)).length;
    if (google && close < GOOGLE_FILL_BELOW && !params.signal?.aborted) {
      const extra = await google.nearby(params.center, params.radiusM, params.category).catch(() => [] as Place[]);
      if (failure && !extra.length) throw failure;
      return mergeGoogle(own, extra);
    }
    if (failure) throw failure;
    return own;
  }

  private async loadOwn(params: NearbyParams): Promise<Place[]> {
    const sb = this.deps.getSupabase?.();
    if (sb) {
      // Two tries: the database answer is small, so on a weak mobile connection a second try is far
      // likelier to work than the much bigger live-map download.
      for (let attempt = 0; attempt < DB_ATTEMPTS; attempt++) {
        try {
          const call = Promise.resolve(
            sb.rpc('nearby_places', {
              p_lat: params.center.lat,
              p_lng: params.center.lng,
              p_radius_m: Math.round(params.radiusM),
              p_category: params.category ?? null,
              p_max_band: params.maxBand ?? null,
              // The database returns the nearest ones first.
              p_limit: nearbyLimit(params.radiusM),
            })
          );
          const { data, error } = await withTimeout(call, this.deps.dbTimeoutMs ?? DB_TIMEOUT_MS);
          if (error) throw error;
          const places = ((data ?? []) as PlaceRow[]).map(rowToPlace).filter((p): p is Place => !!p);
          if (places.length) return places;
          if (this.deps.covered?.(params.center)) return [];
          // An empty database for this area (a city not added yet) falls through to live data.
          break;
        } catch {
          if (params.signal?.aborted) throw new Error('aborted');
          if (attempt < DB_ATTEMPTS - 1) await sleep(this.deps.retryDelayMs ?? 800);
        }
      }
    }
    return this.overpassNearby(params);
  }

  /** Live OpenStreetMap query, hedged across the free mirrors (they are sometimes slow for 30 s+). */
  async overpassNearby(params: NearbyParams): Promise<Place[]> {
    const json = await this.overpass(buildAroundQuery(params.center, params.radiusM, params.category), params.signal);
    return dedupePlaces(parseOverpass(json));
  }

  private overpass(query: string, signal?: AbortSignal): Promise<unknown> {
    const tasks = this.deps.overpassEndpoints.map((endpoint) => (taskSignal: AbortSignal) =>
      this.fetchJson<unknown>(endpoint, {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeoutMs: OVERPASS_TIMEOUT_MS,
        // Other mirrors act as the retry.
        retries: 0,
        signal: taskSignal,
      }).then((json) => {
        // A busy server answers "OK" with no places and a note; that is a failure, not an empty area.
        const problem = overpassProblem(json);
        if (problem) throw new Error(problem);
        return json;
      })
    );
    return hedged(tasks, this.deps.hedgeMs ?? 6000, signal).catch((e) => {
      throw e instanceof Error ? e : new Error('Could not reach OpenStreetMap');
    });
  }

  /**
   * Free-text search across everything we know: places already loaded, the database, and the
   * live OpenStreetMap search (Photon) so places outside our list still turn up.
   */
  async search(query: string, center: LatLng, signal?: AbortSignal): Promise<Place[]> {
    const q = query.trim();
    if (!q) return [];
    const intent = queryIntent(q);
    const local = [...this.known.values()].filter((p) => matchScore(p, q, intent) > 0);

    const sb = this.deps.getSupabase?.();
    const tasks: Promise<Place[]>[] = [
      this.fetchJson<unknown>(photonSearchUrl(this.deps.photonUrl, q, center), { timeoutMs: 10000, retries: 1, signal })
        .then(photonToPlaces)
        .catch(() => []),
    ];
    if (sb) {
      tasks.push(
        Promise.resolve(sb.rpc('search_places', { p_query: q, p_lat: center.lat, p_lng: center.lng, p_limit: 60 }))
          .then(({ data, error }) => {
            if (error) throw error;
            return ((data ?? []) as PlaceRow[]).map(rowToPlace).filter((p): p is Place => !!p);
          })
          .catch(() => [])
      );
      // A search for a kind of place ("heritage", "museum", "beach", the Home collections) means every
      // place of that kind in the city, not only the ones whose name has the word or that are a few
      // streets away: Faisal Masjid belongs in "Landmarks and heritage" seen from anywhere in Islamabad.
      if (intent.category && intent.kinds?.length) {
        const dLat = KIND_SEARCH_M / 111320;
        const dLng = KIND_SEARCH_M / (111320 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));
        const category = intent.category;
        const kinds = intent.kinds;
        tasks.push(
          (async () => {
            const { data, error } = await sb
              .from('places')
              .select('*')
              .eq('category', category)
              .in('kind', kinds)
              .eq('is_hidden', false)
              .gte('lat', center.lat - dLat)
              .lte('lat', center.lat + dLat)
              .gte('lng', center.lng - dLng)
              .lte('lng', center.lng + dLng)
              .limit(KIND_SEARCH_LIMIT);
            if (error) throw error;
            return ((data ?? []) as PlaceRow[]).map(rowToPlace).filter((p): p is Place => !!p && haversineM(center, p) <= KIND_SEARCH_M);
          })().catch(() => [] as Place[])
        );
      }
    }
    const remote = (await Promise.all(tasks)).flat();
    // Database and already-loaded places carry richer data, so they go first and win the dedupe.
    const merged = dedupePlaces([...remote.filter((p) => p.source === 'supabase'), ...local, ...remote.filter((p) => p.source !== 'supabase')]);
    const rank = (list: Place[]) =>
      list
        .map((p) => ({ p, s: matchScore(p, q, intent), d: haversineM(center, p) }))
        // Same-name places in another city ("Saddar" in Karachi) are not what someone nearby means.
        .filter((x) => x.d <= SEARCH_MAX_M && (x.s > 0 || x.p.source === 'photon' || x.p.source === 'google'))
        .sort((a, b) => b.s - a.s || a.d - b.d)
        .map((x) => x.p);
    let results = rank(merged);
    // Few matches of our own: ask Google too, and add only places we don't already have.
    const google = this.deps.google;
    if (google && results.length < GOOGLE_SEARCH_BELOW && !signal?.aborted) {
      const extra = await google.search(q, center).catch(() => [] as Place[]);
      if (extra.length) results = rank(mergeGoogle(results, extra));
    }
    this.remember(results.length ? [...merged, ...results] : merged);
    return results;
  }

  async byId(id: string): Promise<Place | null> {
    const known = this.known.get(id);
    if (known) return known;
    const sb = this.deps.getSupabase?.();
    if (sb) {
      try {
        const { data, error } = await sb.from('places').select('*').eq('id', id).maybeSingle();
        if (!error && data) {
          const p = rowToPlace(data as PlaceRow);
          if (p) {
            this.remember([p]);
            return p;
          }
        }
      } catch {
        // Fall through to OpenStreetMap.
      }
    }
    const m = /^osm:(node|way|relation)\/(\d+)$/.exec(id);
    if (!m) return null;
    try {
      const [p] = parseOverpass(await this.overpass(`[out:json][timeout:15];${m[1]}(${m[2]});out tags center;`));
      if (p) this.remember([p]);
      return p ?? null;
    } catch {
      return null;
    }
  }

  private async persist(key: string, places: Place[]) {
    const storage = this.deps.storage;
    if (!storage) return;
    try {
      const indexRaw = await storage.getItem(`${PERSIST_PREFIX}index`);
      const index: string[] = indexRaw ? JSON.parse(indexRaw) : [];
      const next = [key, ...index.filter((k) => k !== key)].slice(0, MAX_PERSISTED_KEYS);
      await storage.setItem(`${PERSIST_PREFIX}${key}`, JSON.stringify(places.slice(0, 300)));
      await storage.setItem(`${PERSIST_PREFIX}index`, JSON.stringify(next));
    } catch {
      // Offline cache is best-effort.
    }
  }

  private async loadPersisted(key: string): Promise<Place[] | null> {
    try {
      const raw = await this.deps.storage?.getItem(`${PERSIST_PREFIX}${key}`);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
}
