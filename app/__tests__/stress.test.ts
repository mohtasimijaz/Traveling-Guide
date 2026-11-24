// Stress tests for the work the phone does on every screen. Limits are set for a mid-range
// Android phone being roughly 3–5× slower than this machine.
import { applyFilters, dedupePlaces, sortPlaces } from '@/lib/filters';
import { buildMapHtml, toPins } from '@/lib/mapHtml';
import { hoursStatus } from '@/lib/openingHours';
import { parseOverpass } from '@/lib/osm';
import { Tracker } from '@/lib/tracking';
import type { Place } from '@/lib/types';
import { PlacesService } from '@/services/placesService';
import { DEFAULT_PLANNER_SETTINGS } from '@/lib/fares';
import { haversineM } from '@/lib/geo';
import { planDay, swapStop, type Interest } from '@/lib/planner';
import { mergeGoogle } from '@/lib/google';

const SADDAR = { lat: 24.8607, lng: 67.0292 };
const N = 20000;

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

const HOURS = ['Mo-Su 12:00-24:00', 'Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off', '24/7', 'Mo-Su 18:00-02:00', undefined, 'garbage'];
const NAMES = ['Biryani House', 'Chai Dhaba', 'Karahi Point', 'Burger Spot', 'Grand Hotel', 'Medical Store', 'Sea View Park', 'Nihari Corner'];

function makeOverpass(n: number) {
  const rand = rng(1);
  const tagsets = [
    { amenity: 'restaurant', cuisine: 'pakistani' },
    { amenity: 'cafe' },
    { amenity: 'fast_food', brand: 'KFC' },
    { tourism: 'hotel', stars: '3' },
    { amenity: 'pharmacy' },
    { leisure: 'park' },
  ];
  return {
    elements: Array.from({ length: n }, (_, i) => ({
      type: i % 3 ? 'node' : 'way',
      id: i + 1,
      lat: 24.75 + rand() * 0.4,
      lon: 66.95 + rand() * 0.45,
      tags: { ...tagsets[i % tagsets.length], name: `${NAMES[i % NAMES.length]} ${i}`, opening_hours: HOURS[i % HOURS.length] as string },
    })),
  };
}

/** Best of three runs, so a busy test machine doesn't produce false failures. */
const time = (fn: () => void) => {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    fn();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
};

let places: Place[];

beforeAll(() => {
  places = parseOverpass(makeOverpass(N));
});

describe('stress: data on the phone', () => {
  it(`parses ${N} OpenStreetMap elements quickly`, () => {
    const ms = time(() => parseOverpass(makeOverpass(N)));
    expect(places.length).toBe(N);
    expect(ms).toBeLessThan(3000);
  });

  it('filters and sorts 20,000 places in well under a frame budget per action', () => {
    const scenarios = [
      { radiusM: 3000 },
      { category: 'eat' as const, maxBand: 1 as const, radiusM: 5000 },
      { openNow: true, radiusM: 10000 },
      { query: 'biryani', radiusM: 25000 },
      { query: 'chai dhaba 12' },
      { area: 'Clifton' },
    ];
    for (const f of scenarios) {
      const ms = time(() => sortPlaces(applyFilters(places, f, SADDAR, new Date(2026, 9, 26, 20)), f.query ? 'relevance' : 'distance'));
      expect(ms).toBeLessThan(400);
    }
  });

  it('dedupes 40,000 places (with duplicates) quickly and correctly', () => {
    const doubled = [...places, ...places.map((p) => ({ ...p, id: `${p.id}-copy`, lat: p.lat + 0.00005 }))];
    let out: Place[] = [];
    const ms = time(() => (out = dedupePlaces(doubled)));
    expect(out.length).toBe(N);
    expect(ms).toBeLessThan(1500);
  });

  it('evaluates opening hours 100,000 times quickly', () => {
    const now = new Date(2026, 9, 26, 23, 30);
    const ms = time(() => {
      for (let i = 0; i < 100000; i++) hoursStatus(HOURS[i % HOURS.length], now);
    });
    expect(ms).toBeLessThan(2500);
  });

  it('builds the map page with the maximum number of pins quickly and at a sane size', () => {
    let html = '';
    const ms = time(() => (html = buildMapHtml({ center: SADDAR, pins: toPins(places) })));
    expect(ms).toBeLessThan(200);
    expect(html.length).toBeLessThan(80000);
  });
});

describe('stress: tracking', () => {
  it('a 10,000-event burst in one instant stays within the memory cap', async () => {
    const t = new Tracker({ sink: async () => {}, batchSize: 25, maxQueue: 500 });
    t.setContext({ deviceId: 'dev', enabled: true });
    const ms = time(() => {
      for (let i = 0; i < 10000; i++) t.track('view_place', { placeId: `p${i}`, lat: 24.86, lng: 67.03 });
    });
    // The upload can't run until the burst yields, so the queue is capped instead of growing.
    expect(t.size).toBeLessThanOrEqual(500);
    expect(ms).toBeLessThan(2000);
    await t.flush();
    expect(t.size).toBe(0);
  });

  it('10,000 events at human pace all arrive, in batches', async () => {
    let uploaded = 0;
    let calls = 0;
    const t = new Tracker({ sink: async (b) => { calls++; uploaded += b.length; }, batchSize: 25, maxQueue: 500 });
    t.setContext({ deviceId: 'dev', enabled: true });
    for (let i = 0; i < 10000; i++) {
      t.track('view_place', { placeId: `p${i}` });
      // Real taps are separated by at least a few milliseconds, which lets uploads run.
      if (i % 20 === 19) await new Promise<void>((r) => setImmediate(r));
    }
    await t.flush();
    expect(t.size).toBe(0);
    expect(uploaded).toBe(10000);
    expect(calls).toBeGreaterThanOrEqual(400);
  }, 20000);

  it('survives a flaky network: every event arrives exactly once', async () => {
    let now = 0;
    const seen = new Map<string, number>();
    const rand = rng(9);
    const t = new Tracker({
      sink: async (b) => {
        if (rand() < 0.4) throw new Error('flaky');
        for (const e of b) seen.set(e.placeId!, (seen.get(e.placeId!) ?? 0) + 1);
      },
      batchSize: 20,
      maxQueue: 5000,
      now: () => now,
    });
    t.setContext({ deviceId: 'dev', enabled: true });
    for (let i = 0; i < 1000; i++) t.track('search', { placeId: `e${i}` });
    for (let i = 0; i < 400 && t.size > 0; i++) {
      now += 61000; // past any backoff window
      await t.flush();
    }
    expect(t.size).toBe(0);
    expect(seen.size).toBe(1000);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
  });
});

describe('stress: places service', () => {
  it('handles 200 rapid map moves without flooding the network', async () => {
    const fetchJson = jest.fn(async () => makeOverpass(300));
    const svc = new PlacesService({ fetchJson: fetchJson as any, overpassEndpoints: ['o1'], photonUrl: 'p' });
    const rand = rng(3);
    // A user panning around a few blocks: positions repeat within the ~110 m cache grid.
    const moves = Array.from({ length: 200 }, () => ({ lat: SADDAR.lat + Math.floor(rand() * 5) * 0.001, lng: SADDAR.lng + Math.floor(rand() * 4) * 0.001 }));
    await Promise.all(moves.map((center) => svc.nearby({ center, radiusM: 3000 })));
    expect(fetchJson.mock.calls.length).toBeLessThanOrEqual(20);
  });
});

describe('stress: day planner', () => {
  const F7 = { lat: 33.7205, lng: 73.0552 };
  function cityOf(n: number): Place[] {
    const rand = rng(11);
    const eatKinds = ['restaurant', 'fast_food', 'cafe', 'bakery', 'ice_cream'];
    const sightKinds = ['museum', 'park', 'historic', 'viewpoint', 'mall', 'marketplace', 'attraction'];
    return Array.from({ length: n }, (_, i) => {
      const visit = rand() < 0.25;
      return {
        id: `p${i}`,
        name: visit ? `${['Old', 'Grand', 'Lake', 'Hill'][i % 4]} ${['Park', 'Museum', 'Fort', 'Market', 'Hostel'][i % 5]} ${i}` : `${NAMES[i % NAMES.length]} ${i}`,
        category: visit ? 'visit' : 'eat',
        kind: visit ? sightKinds[i % sightKinds.length] : eatKinds[i % eatKinds.length],
        lat: F7.lat + (rand() - 0.5) * 0.16,
        lng: F7.lng + (rand() - 0.5) * 0.16,
        priceBand: visit ? undefined : (((i % 4) + 1) as 1 | 2 | 3 | 4),
        priceStatus: 'estimated',
        openingHours: HOURS[i % HOURS.length],
        free: visit && i % 3 === 0,
        ratingAvg: i % 7 === 0 ? 3 + (i % 20) / 10 : undefined,
        ratingCount: i % 7 === 0 ? i % 50 : undefined,
        source: 'osm',
      } as Place;
    });
  }

  const input = (over: object = {}) => ({
    start: F7,
    people: 2,
    budget: 8000,
    startMin: 9 * 60,
    endMin: 22 * 60,
    interests: ['food', 'sights', 'nature', 'shopping'] as Interest[],
    transport: 'rickshaw' as const,
    date: new Date('2026-10-31T08:00:00'),
    settings: DEFAULT_PLANNER_SETTINGS,
    ...over,
  });

  it('plans a day from 6,000 nearby places quickly, even when the budget forces every fallback', () => {
    const places = cityOf(6000);
    let t0 = performance.now();
    const rich = planDay(input({ budget: 1_000_000 }), places);
    const richMs = performance.now() - t0;
    t0 = performance.now();
    const poor = planDay(input({ budget: 600, people: 8, transport: 'ride' }), places);
    const poorMs = performance.now() - t0;
    expect(rich.stops.length).toBeGreaterThan(4);
    expect(poor.dropped.length).toBeGreaterThan(0);
    expect(richMs).toBeLessThan(400);
    expect(poorMs).toBeLessThan(2500); // ~15 rebuilds in the worst case
  });

  it('survives 100 different groups and 500 swaps without breaking its own sums', () => {
    const places = cityOf(1500);
    const rand = rng(5);
    const transports = ['ride', 'rickshaw', 'bike_ride', 'own_car', 'own_bike', 'walk_bus'] as const;
    for (let i = 0; i < 100; i++) {
      const inp = input({
        people: 1 + Math.floor(rand() * 12),
        budget: 500 + Math.floor(rand() * 40000),
        startMin: (7 + Math.floor(rand() * 8)) * 60,
        endMin: (17 + Math.floor(rand() * 7)) * 60,
        transport: transports[i % transports.length],
        kmPerLitre: i % 2 ? 8 + rand() * 40 : undefined,
      });
      let plan = planDay(inp, places);
      for (let s = 0; s < 5 && plan.stops.length; s++) plan = swapStop(inp, plan, Math.floor(rand() * plan.stops.length));
      const b = plan.breakdown;
      expect(plan.total).toBe(plan.subtotal + plan.buffer);
      expect(plan.subtotal).toBe(b.food + b.tickets + b.transport + b.parking);
      expect(Number.isFinite(plan.total)).toBe(true);
      expect(new Set(plan.stops.map((x) => x.place.id)).size).toBe(plan.stops.length);
      for (let k = 1; k < plan.stops.length; k++) expect(plan.stops[k].arrive).toBeGreaterThanOrEqual(plan.stops[k - 1].leave);
    }
  });

  it('in 200 random days, meals always stay close and junk "sights" never appear', () => {
    const places = cityOf(3000);
    // Some junk that OpenStreetMap really lists as attractions or restaurants.
    const junk: Place[] = ['DHA 5 Gate 1', 'Hub Commercial Roundabout', 'Riverside View South Block', 'PARK SECTOR-B'].map((name, i) => ({
      id: `junk${i}`, name, category: 'visit', kind: i === 3 ? 'park' : 'historic', lat: F7.lat + 0.001 * i, lng: F7.lng + 0.001, source: 'osm', free: true,
    }) as Place);
    junk.push({ id: 'mess', name: 'New Mess Hall', category: 'eat', kind: 'restaurant', lat: F7.lat + 0.0005, lng: F7.lng, priceBand: 2, source: 'osm' } as Place);
    const all = [...places, ...junk];
    const limit: Record<string, number> = { breakfast: 5000, snack: 3000, lunch: 8000, dinner: 8000 };
    const rand = rng(21);
    const transports = ['ride', 'rickshaw', 'bike_ride', 'own_car', 'own_bike', 'walk_bus'] as const;
    for (let i = 0; i < 200; i++) {
      const start = { lat: F7.lat + (rand() - 0.5) * 0.1, lng: F7.lng + (rand() - 0.5) * 0.1 };
      const inp = input({
        start,
        people: 1 + Math.floor(rand() * 6),
        budget: 1000 + Math.floor(rand() * 30000),
        startMin: (7 + Math.floor(rand() * 6)) * 60,
        endMin: (18 + Math.floor(rand() * 5)) * 60,
        transport: transports[i % transports.length],
      });
      const plan = planDay(inp, all);
      let prev = start;
      for (const s of plan.stops) {
        if (s.slot !== 'sight') expect(haversineM(prev, s.place)).toBeLessThanOrEqual(limit[s.slot]);
        expect(s.place.id.startsWith('junk') || s.place.id === 'mess').toBe(false);
        prev = s.place;
      }
    }
  });
});

describe('stress: Google gap-filling', () => {
  it('200 rapid map moves in a thin area ask Google once per area, never once per move', async () => {
    const google = { nearby: jest.fn(async () => []), search: jest.fn(async () => []) };
    const svc = new PlacesService({ fetchJson: jest.fn(async () => ({ elements: [] })) as any, overpassEndpoints: ['o1'], photonUrl: 'p', google });
    const rand = rng(9);
    const moves = Array.from({ length: 200 }, () => ({ lat: 33.596 + Math.floor(rand() * 4) * 0.001, lng: 73.053 + Math.floor(rand() * 3) * 0.001 }));
    await Promise.all(moves.map((center) => svc.nearby({ center, radiusM: 3000 })));
    const areas = new Set(moves.map((m) => `${m.lat.toFixed(3)}:${m.lng.toFixed(3)}`)).size;
    expect(google.nearby.mock.calls.length).toBeLessThanOrEqual(areas);
  });

  it('merges Google results into large lists quickly', () => {
    const own = parseOverpass(makeOverpass(3000));
    const extra = parseOverpass(makeOverpass(20)).map((p, i) => ({ ...p, id: `google:${i}`, name: `Google Place ${i}`, source: 'google' as const }));
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) mergeGoogle(own, extra);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
