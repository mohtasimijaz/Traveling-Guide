import type { SupabaseClient } from '@supabase/supabase-js';
import { dedupePlaces } from '@/lib/filters';
import { haversineM } from '@/lib/geo';
import { fetchJson as defaultFetchJson, hedged, type FetchJsonOptions } from '@/lib/http';
import { buildAroundQuery, parseOverpass } from '@/lib/osm';
import { photonSearchUrl, photonToPlaces } from '@/lib/photon';
import { rowToPlace, type PlaceRow } from '@/lib/rows';
import { matchScore, queryIntent } from '@/lib/search';
import type { KeyValueStorage } from '@/lib/tracking';
import type { Category, LatLng, Place, PriceBand } from '@/lib/types';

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
}

export interface NearbyResult {
  places: Place[];
  /** True when the network failed and these came from the offline cache. */
  fromCache: boolean;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const PERSIST_PREFIX = 'kg.places.';
const MAX_PERSISTED_KEYS = 12;

interface CacheEntry {
  at: number;
  places: Place[];
}

/**
 * Finds places. Uses the Karachi Guide database when it is connected and falls back to live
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
      this.memory.set(key, { at: this.now(), places });
      this.remember(places);
      void this.persist(key, places);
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

  private async loadNearby(params: NearbyParams): Promise<Place[]> {
    const sb = this.deps.getSupabase?.();
    if (sb) {
      try {
        const { data, error } = await sb.rpc('nearby_places', {
          p_lat: params.center.lat,
          p_lng: params.center.lng,
          p_radius_m: Math.round(params.radiusM),
          p_category: params.category ?? null,
          p_max_band: params.maxBand ?? null,
          p_limit: 300,
        });
        if (error) throw error;
        const places = ((data ?? []) as PlaceRow[]).map(rowToPlace).filter((p): p is Place => !!p);
        if (places.length) return places;
        // An empty database for this area (e.g. before the import ran) falls through to live data.
      } catch {
        // Database unavailable: live data keeps the app useful.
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
        timeoutMs: 45000,
        // Other mirrors act as the retry.
        retries: 0,
        signal: taskSignal,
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
    }
    const remote = (await Promise.all(tasks)).flat();
    // Database and already-loaded places carry richer data, so they go first and win the dedupe.
    const merged = dedupePlaces([...remote.filter((p) => p.source === 'supabase'), ...local, ...remote.filter((p) => p.source !== 'supabase')]);
    this.remember(merged);
    return merged
      .map((p) => ({ p, s: matchScore(p, q, intent), d: haversineM(center, p) }))
      .filter((x) => x.s > 0 || x.p.source === 'photon')
      .sort((a, b) => b.s - a.s || a.d - b.d)
      .map((x) => x.p);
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
