import { overpassProblem } from '@/lib/osm';
import { PlacesService } from '@/services/placesService';
import type { KeyValueStorage } from '@/lib/tracking';

const SADDAR = { lat: 24.8607, lng: 67.0292 };
const overpassJson = (names: string[]) => ({
  elements: names.map((name, i) => ({ type: 'node', id: i + 1, lat: SADDAR.lat + i * 0.001, lon: SADDAR.lng, tags: { amenity: 'restaurant', name } })),
});

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return { getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}

function fakeSupabase(opts: { nearby?: any[]; nearbyError?: boolean; search?: any[]; byId?: any; throws?: boolean }) {
  return {
    rpc: jest.fn(async (name: string) => {
      if (opts.throws) throw new Error('down');
      if (name === 'nearby_places') return opts.nearbyError ? { data: null, error: { message: 'boom' } } : { data: opts.nearby ?? [], error: null };
      if (name === 'search_places') return { data: opts.search ?? [], error: null };
      return { data: null, error: { message: 'unknown rpc' } };
    }),
    from: jest.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.byId ?? null, error: null }) }) }) })),
  } as any;
}

const dbRow = (id: string, name: string) => ({ id, name, category: 'eat', kind: 'restaurant', lat: SADDAR.lat, lng: SADDAR.lng, price_band: 1, price_status: 'confirmed' });
const dbRowVisit = (id: string, name: string) => ({ id, name, category: 'visit', kind: 'museum', lat: SADDAR.lat, lng: SADDAR.lng, price_status: 'unknown' });

describe('PlacesService.nearby', () => {
  it('uses the database when connected', async () => {
    const fetchJson = jest.fn();
    const svc = new PlacesService({ fetchJson, getSupabase: () => fakeSupabase({ nearby: [dbRow('db1', 'From DB')] }), overpassEndpoints: ['o1'], photonUrl: 'p' });
    const r = await svc.nearby({ center: SADDAR, radiusM: 3000 });
    expect(r.places.map((p) => p.name)).toEqual(['From DB']);
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it.each([
    ['errors', { nearbyError: true }],
    ['throws', { throws: true }],
    ['is empty for the area', { nearby: [] }],
  ])('falls back to live OpenStreetMap when the database %s', async (_label, opts) => {
    const fetchJson = jest.fn(async () => overpassJson(['Live Place']));
    const svc = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => fakeSupabase(opts), overpassEndpoints: ['o1'], photonUrl: 'p' });
    const r = await svc.nearby({ center: SADDAR, radiusM: 3000 });
    expect(r.places.map((p) => p.name)).toEqual(['Live Place']);
  });

  it('tries the next Overpass mirror when one fails', async () => {
    const fetchJson = jest.fn().mockRejectedValueOnce(new Error('mirror 1 down')).mockResolvedValueOnce(overpassJson(['From Mirror 2']));
    const svc = new PlacesService({ fetchJson, overpassEndpoints: ['o1', 'o2'], photonUrl: 'p' });
    const r = await svc.nearby({ center: SADDAR, radiusM: 1000 });
    expect(r.places[0].name).toBe('From Mirror 2');
    expect(fetchJson.mock.calls.map((c) => c[0])).toEqual(['o1', 'o2']);
  });

  it('caches results and shares in-flight requests', async () => {
    let resolve!: (v: unknown) => void;
    const fetchJson = jest.fn(() => new Promise((r) => (resolve = r)));
    const svc = new PlacesService({ fetchJson: fetchJson as any, overpassEndpoints: ['o1'], photonUrl: 'p' });
    const a = svc.nearby({ center: SADDAR, radiusM: 1000 });
    const b = svc.nearby({ center: { lat: SADDAR.lat + 0.0001, lng: SADDAR.lng }, radiusM: 1000 }); // same ~100 m cell
    resolve(overpassJson(['One']));
    await Promise.all([a, b]);
    await svc.nearby({ center: SADDAR, radiusM: 1000 });
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('serves the offline cache when the network fails later', async () => {
    let now = 0;
    const storage = memoryStorage();
    const fetchJson = jest.fn().mockResolvedValueOnce(overpassJson(['Cached Place']));
    const svc = new PlacesService({ fetchJson, storage, overpassEndpoints: ['o1'], photonUrl: 'p', now: () => now });
    await svc.nearby({ center: SADDAR, radiusM: 1000 });
    await new Promise((r) => setTimeout(r, 0));
    // A fresh app start (new service) with no network still shows the saved places.
    fetchJson.mockRejectedValue(new Error('offline'));
    const offline = new PlacesService({ fetchJson, storage, overpassEndpoints: ['o1'], photonUrl: 'p', now: () => (now += 3600000) });
    const r = await offline.nearby({ center: SADDAR, radiusM: 1000 });
    expect(r).toMatchObject({ fromCache: true });
    expect(r.places[0].name).toBe('Cached Place');
  });

  it('reports failure when there is no network and no cache', async () => {
    const svc = new PlacesService({ fetchJson: jest.fn().mockRejectedValue(new Error('offline')), overpassEndpoints: ['o1'], photonUrl: 'p' });
    await expect(svc.nearby({ center: SADDAR, radiusM: 1000 })).rejects.toThrow('offline');
  });

  it('remembers places for instant detail screens, with a memory cap', async () => {
    const names = Array.from({ length: 6000 }, (_, i) => `Place ${i}`);
    const svc = new PlacesService({ fetchJson: jest.fn(async () => overpassJson(names)) as any, overpassEndpoints: ['o1'], photonUrl: 'p' });
    await svc.nearby({ center: SADDAR, radiusM: 10000 });
    expect(svc.getKnown('osm:node/6000')?.name).toBe('Place 5999');
    expect(svc.getKnown('osm:node/1')).toBeUndefined(); // oldest evicted
  });
});

describe('inside our cities the database is the answer', () => {
  it('an empty database answer there means "nothing here", at once, without the slow free map servers', async () => {
    const fetchJson = jest.fn(() => new Promise(() => {})); // a busy map server that never answers
    const svc = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => fakeSupabase({ nearby: [] }), overpassEndpoints: ['o1'], photonUrl: 'p', covered: () => true });
    const r = await svc.nearby({ center: SADDAR, radiusM: 3000, category: 'eat' });
    expect(r.places).toEqual([]);
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it('a city not added yet still uses the live map', async () => {
    const fetchJson = jest.fn(async () => overpassJson(['Live Place']));
    const svc = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => fakeSupabase({ nearby: [] }), overpassEndpoints: ['o1'], photonUrl: 'p', covered: () => false });
    expect((await svc.nearby({ center: SADDAR, radiusM: 3000 })).places.map((p) => p.name)).toEqual(['Live Place']);
  });

  it('when the database is unreachable, the live map is still the fallback inside our cities', async () => {
    const fetchJson = jest.fn(async () => overpassJson(['Live Place']));
    const svc = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => fakeSupabase({ nearbyError: true }), overpassEndpoints: ['o1'], photonUrl: 'p', covered: () => true, retryDelayMs: 0 });
    expect((await svc.nearby({ center: SADDAR, radiusM: 3000 })).places.map((p) => p.name)).toEqual(['Live Place']);
  });
});

describe('PlacesService.search', () => {
  const photon = {
    features: [{ geometry: { coordinates: [67.03, 24.87] }, properties: { osm_id: 77, osm_type: 'N', osm_key: 'amenity', osm_value: 'restaurant', name: 'Hidden Gem Nihari' } }],
  };

  it('finds places outside our list via Photon and merges database results first', async () => {
    const fetchJson = jest.fn(async () => photon);
    const svc = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => fakeSupabase({ search: [dbRow('db1', 'Nihari Inn')] }), overpassEndpoints: [], photonUrl: 'p' });
    const r = await svc.search('nihari', SADDAR);
    expect(r.map((p) => p.name)).toEqual(['Nihari Inn', 'Hidden Gem Nihari']);
    expect(svc.getKnown('osm:node/77')?.name).toBe('Hidden Gem Nihari');
  });

  it('a search for a kind of place ("heritage") brings every place of that kind in the city, not just nearby ones', async () => {
    const ISB = { lat: 33.4995, lng: 73.1045 };
    const row = (id: string, name: string, kind: string, lat: number, lng: number) => ({ id, name, category: 'visit', kind, lat, lng, price_status: 'unknown' });
    const filters: [string, ...unknown[]][] = [];
    const builder: any = {};
    for (const m of ['select', 'eq', 'in', 'gte', 'lte']) builder[m] = (...a: unknown[]) => (filters.push([m, ...a]), builder);
    builder.limit = async () => ({
      data: [
        row('osm:way/1', 'Faisal Masjid', 'attraction', 33.7295, 73.0372),
        row('osm:way/2', 'Rawat Fort', 'attraction', 33.4963, 73.1945),
        row('osm:way/3', 'Far Away Fort', 'historic', 33.95, 73.6), // inside the box, beyond 50 km
      ],
      error: null,
    });
    const sb = { rpc: jest.fn(async () => ({ data: [], error: null })), from: jest.fn(() => builder) } as any;
    const svc = new PlacesService({ fetchJson: jest.fn(async () => ({ features: [] })) as any, getSupabase: () => sb, overpassEndpoints: [], photonUrl: 'p' });
    const names = (await svc.search('heritage', ISB)).map((p) => p.name);
    expect(names).toEqual(['Rawat Fort', 'Faisal Masjid']); // nearest first, both well beyond 3 km
    expect(filters).toEqual(expect.arrayContaining([['eq', 'category', 'visit'], ['in', 'kind', ['historic', 'attraction', 'museum']], ['eq', 'is_hidden', false]]));
  });

  it('a kind search still works when that database query fails', async () => {
    const sb = { rpc: jest.fn(async () => ({ data: [dbRowVisit('db9', 'Lok Virsa Heritage Museum')], error: null })), from: jest.fn(() => { throw new Error('down'); }) } as any;
    const svc = new PlacesService({ fetchJson: jest.fn(async () => ({ features: [] })) as any, getSupabase: () => sb, overpassEndpoints: [], photonUrl: 'p' });
    expect((await svc.search('heritage', SADDAR)).map((p) => p.name)).toEqual(['Lok Virsa Heritage Museum']);
  });

  it('still returns local matches when every remote source fails', async () => {
    const svc = new PlacesService({ fetchJson: jest.fn().mockRejectedValue(new Error('offline')), getSupabase: () => fakeSupabase({ throws: true }), overpassEndpoints: [], photonUrl: 'p' });
    svc.remember([{ id: 'x', name: 'Local Biryani', category: 'eat', kind: 'restaurant', lat: SADDAR.lat, lng: SADDAR.lng, priceStatus: 'unknown', source: 'osm' }]);
    expect((await svc.search('biryani', SADDAR)).map((p) => p.id)).toEqual(['x']);
    expect(await svc.search('   ', SADDAR)).toEqual([]);
  });
});

describe('PlacesService.byId', () => {
  it('uses memory, then the database, then OpenStreetMap', async () => {
    const fetchJson = jest.fn(async () => ({ elements: [{ type: 'way', id: 5, center: { lat: 24.86, lon: 67.03 }, tags: { tourism: 'museum', name: 'National Museum' } }] }));
    const svc = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => fakeSupabase({ byId: dbRow('db9', 'DB Place') }), overpassEndpoints: ['o1'], photonUrl: 'p' });
    expect((await svc.byId('db9'))?.name).toBe('DB Place');
    const noDb = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => fakeSupabase({}), overpassEndpoints: ['o1'], photonUrl: 'p' });
    expect((await noDb.byId('osm:way/5'))?.name).toBe('National Museum');
    expect(await noDb.byId('not-an-osm-id')).toBeNull();
    expect(await noDb.byId('osm:node/abc')).toBeNull();
  });
});

describe('weak mobile connections', () => {
  const RWP = { lat: 33.596, lng: 73.053 };
  const visitRow = (id: string) => ({ id, name: `Sight ${id}`, category: 'visit', kind: 'park', lat: RWP.lat, lng: RWP.lng, price_status: 'unknown' });
  const busy = { version: 0.6, elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 25 seconds.' };

  it('recognises a busy map server that answers "OK" with nothing', () => {
    expect(overpassProblem(busy)).toContain('timed out');
    expect(overpassProblem({ elements: [], remark: 'runtime error: out of memory' })).toContain('out of memory');
    expect(overpassProblem({ elements: [] })).toBeNull(); // a genuinely empty area
    expect(overpassProblem({ elements: [{ type: 'node' }], remark: 'runtime error: timed out' })).toBeNull(); // partial but usable
    expect(overpassProblem(null)).toBeTruthy();
    expect(overpassProblem({ remark: 'x' })).toBeTruthy();
  });

  it('tries the database a second time before the big live-map download', async () => {
    let calls = 0;
    const sb = { rpc: jest.fn(async () => (++calls === 1 ? { data: null, error: { message: 'network request failed' } } : { data: [visitRow('a')], error: null })) } as any;
    const fetchJson = jest.fn();
    const svc = new PlacesService({ fetchJson, getSupabase: () => sb, overpassEndpoints: ['o1'], photonUrl: 'p', retryDelayMs: 0 });
    const r = await svc.nearby({ center: RWP, radiusM: 10000, category: 'visit' });
    expect(r.places.map((p) => p.id)).toEqual(['a']);
    expect(sb.rpc).toHaveBeenCalledTimes(2);
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it('gives up on a hanging database request and tries again', async () => {
    let calls = 0;
    const sb = { rpc: jest.fn(() => (++calls === 1 ? new Promise(() => {}) : Promise.resolve({ data: [visitRow('b')], error: null }))) } as any;
    const svc = new PlacesService({ fetchJson: jest.fn(), getSupabase: () => sb, overpassEndpoints: ['o1'], photonUrl: 'p', retryDelayMs: 0, dbTimeoutMs: 50 });
    const r = await svc.nearby({ center: RWP, radiusM: 10000, category: 'visit' });
    expect(r.places.map((p) => p.id)).toEqual(['b']);
  });

  it('treats a busy map server as a failure (so the app offers "Try again"), not as "nothing here"', async () => {
    const sb = { rpc: jest.fn(async () => ({ data: null, error: { message: 'offline' } })) } as any;
    const fetchJson = jest.fn(async () => busy);
    const svc = new PlacesService({ fetchJson: fetchJson as any, getSupabase: () => sb, overpassEndpoints: ['o1', 'o2'], photonUrl: 'p', retryDelayMs: 0, hedgeMs: 10 });
    await expect(svc.nearby({ center: RWP, radiusM: 10000, category: 'visit' })).rejects.toThrow();
    // Both mirrors were asked before giving up.
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('uses the next mirror when the first one is busy', async () => {
    const fetchJson = jest.fn(async (url: string) => (url === 'o1' ? busy : overpassJson(['Lake View Park'])));
    const svc = new PlacesService({ fetchJson: fetchJson as any, overpassEndpoints: ['o1', 'o2'], photonUrl: 'p', hedgeMs: 10 });
    const r = await svc.nearby({ center: SADDAR, radiusM: 3000 });
    expect(r.places.map((p) => p.name)).toEqual(['Lake View Park']);
  });

  it('never keeps an empty answer, so the next try asks again', async () => {
    let answer: unknown = { elements: [] };
    const fetchJson = jest.fn(async () => answer);
    const svc = new PlacesService({ fetchJson: fetchJson as any, overpassEndpoints: ['o1'], photonUrl: 'p' });
    expect((await svc.nearby({ center: SADDAR, radiusM: 3000 })).places).toEqual([]);
    answer = overpassJson(['Frere Hall']);
    expect((await svc.nearby({ center: SADDAR, radiusM: 3000 })).places.map((p) => p.name)).toEqual(['Frere Hall']);
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });
});
