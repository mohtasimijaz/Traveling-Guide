import { cleanAddress } from '@/lib/address';
import { osrmTableUrl, osrmTripUrl, osrmUrl, parseOsrm, parseOsrmLegs, parseOsrmTable, plausibleRoute, roadInfo, routeKey, trafficFactor } from '@/lib/route';
import { haversineM } from '@/lib/geo';
import { createRouteService } from '@/services/route';

const A = { lat: 33.58, lng: 73.07 };
const B = { lat: 33.5510592, lng: 73.1234986 };
const ok = (distance: number, duration: number, snap = 5) => ({ code: 'Ok', routes: [{ distance, duration }], waypoints: [{ distance: snap }, { distance: snap }] });

describe('road routes', () => {
  it('builds an OSRM request with lng,lat order', () => {
    expect(osrmUrl('https://r.example/routed-car', A, B)).toBe(
      'https://r.example/routed-car/route/v1/driving/73.07000,33.58000;73.12350,33.55106?overview=false&alternatives=false&steps=false&generate_hints=false'
    );
  });

  it('turns a car route into road distance and a time with traffic and parking', () => {
    // 8.4 km, 586.5 s on empty roads: 9.8 min x 1.4 + 2 = about 16 min
    expect(parseOsrm(ok(8401.3, 586.5), 'drive')).toEqual({ distanceM: 8401.3, minutes: 16 });
  });

  it('adds less for traffic on long highway trips than in town', () => {
    expect(trafficFactor(5000)).toBeCloseTo(1.4);
    expect(trafficFactor(60000)).toBeCloseTo(1.25);
    expect(trafficFactor(1415000)).toBeCloseTo(1.1);
    // Karachi to Islamabad: 1,415 km, about 16.7 h on empty roads → about 18.4 h, not 23 h
    const r = parseOsrm(ok(1415000, 16.7 * 3600), 'drive');
    expect(r!.minutes).toBeGreaterThan(17 * 60);
    expect(r!.minutes).toBeLessThan(19 * 60);
  });

  it('times walks at walking speed', () => {
    expect(parseOsrm(ok(900, 70), 'walk')).toEqual({ distanceM: 900, minutes: 12 });
  });

  it('rejects errors, broken answers and points far from any road', () => {
    expect(parseOsrm({ code: 'NoRoute' }, 'drive')).toBeNull();
    expect(parseOsrm(null, 'drive')).toBeNull();
    expect(parseOsrm({ code: 'Ok', routes: [] }, 'drive')).toBeNull();
    expect(parseOsrm({ code: 'Ok', routes: [{ distance: NaN, duration: 1 }] }, 'drive')).toBeNull();
    expect(parseOsrm({ code: 'Ok', routes: [{ distance: -1, duration: 1 }] }, 'drive')).toBeNull();
    expect(parseOsrm(ok(5000, 400, 3000), 'drive')).toBeNull();
  });

  it('never accepts a road shorter than the straight line', () => {
    expect(plausibleRoute({ distanceM: 5000, minutes: 10 }, 5900)).toBe(false);
    expect(plausibleRoute({ distanceM: 12000, minutes: 30 }, 5900)).toBe(true);
  });

  it('reuses answers for points within about 10 m', () => {
    expect(routeKey(A, B, 'drive')).toBe(routeKey({ lat: 33.58001, lng: 73.07002 }, B, 'drive'));
    expect(routeKey(A, B, 'drive')).not.toBe(routeKey(A, B, 'walk'));
  });
});

describe('road distances for lists', () => {
  const C = { lat: 33.5, lng: 73.11 };
  const table = (d: (number | null)[], t: (number | null)[], snaps: number[] = []) => ({
    code: 'Ok',
    distances: [d],
    durations: [t],
    sources: [{ distance: 3 }],
    destinations: d.map((_, i) => ({ distance: snaps[i] ?? 3 })),
  });

  it('asks for many places in one request', () => {
    expect(osrmTableUrl('https://r.example/routed-foot', A, [B, C])).toBe(
      'https://r.example/routed-foot/table/v1/driving/73.07000,33.58000;73.12350,33.55106;73.11000,33.50000?sources=0&annotations=distance,duration&generate_hints=false'
    );
  });

  it('reads one route per place, null where a place has none', () => {
    expect(parseOsrmTable(table([0, 1040, null, 2000], [0, 800, null, 1500], [3, 3, 3, 4000]), 'walk', 3)).toEqual([
      { distanceM: 1040, minutes: 14 },
      null,
      null, // more than 1.5 km from any path
    ]);
    expect(parseOsrmTable({ code: 'NoTable' }, 'walk', 1)).toBeNull();
    expect(parseOsrmTable(table([0, 5], [0, 5]), 'walk', 3)).toBeNull(); // wrong size
  });

  it('says "loading" until measured, "road" once measured, and "straight" only when nothing answers', () => {
    const near = { lat: A.lat + 0.005, lng: A.lng };
    expect(roadInfo(A, near, undefined).kind).toBe('loading');
    expect(roadInfo(A, near, null)).toMatchObject({ kind: 'straight', mode: 'walk' });
    expect(roadInfo(A, near, { distanceM: 1040, minutes: 14 })).toEqual({ kind: 'road', distanceM: 1040, minutes: 14, mode: 'walk' });
  });

  it('measures a whole list with one request per travel mode and reuses the answers', async () => {
    const near1 = { id: 'a', lat: A.lat + 0.004, lng: A.lng };
    const near2 = { id: 'b', lat: A.lat, lng: A.lng + 0.005 };
    const far = { id: 'c', ...B };
    const fetchJsonImpl = jest.fn(async (url: string) => (url.includes('routed-foot') ? table([0, 700, 900], [0, 1, 1]) : ok(9000, 600))) as any;
    const s = createRouteService({ fetchJsonImpl });
    const got = await s.roadRoutes(A, [near1, near2, far]);
    expect(got.get('a')).toEqual({ distanceM: 700, minutes: 9 });
    expect(got.get('b')).toEqual({ distanceM: 900, minutes: 12 });
    expect(got.get('c')).toEqual({ distanceM: 9000, minutes: 16 });
    expect(fetchJsonImpl).toHaveBeenCalledTimes(2); // one walking table + one car route
    expect(s.peek(A, near1)).toEqual({ distanceM: 700, minutes: 9 });
    await s.roadRoutes(A, [near1, near2, far]);
    expect(fetchJsonImpl).toHaveBeenCalledTimes(2);
  });

  it('drops impossible answers and gives null for everything when the servers are down', async () => {
    const near1 = { id: 'a', lat: A.lat + 0.004, lng: A.lng }; // about 445 m away in a straight line
    const near2 = { id: 'b', lat: A.lat, lng: A.lng + 0.005 };
    const s = createRouteService({ fetchJsonImpl: jest.fn(async () => table([0, 100, 900], [0, 1, 1])) as any });
    const got = await s.roadRoutes(A, [near1, near2]);
    expect(got.get('a')).toBeNull();
    expect(got.get('b')).toEqual({ distanceM: 900, minutes: 12 });
    const down = createRouteService({
      fetchJsonImpl: jest.fn(async () => {
        throw new Error('offline');
      }) as any,
    });
    const none = await down.roadRoutes(A, [near1, near2]);
    expect([...none.values()]).toEqual([null, null]);
  });
});

describe('whole-day routes for the planner', () => {
  const home = { lat: 33.4995, lng: 73.1045 };
  const cafe = { lat: 33.504, lng: 73.0965 };
  const fort = { lat: 33.4981, lng: 73.1942 };
  const trip = (legs: { distance: number; duration: number }[], snaps: number[] = []) => ({
    code: 'Ok',
    routes: [{ legs }],
    waypoints: [0, 1, 2, 3].map((i) => ({ distance: snaps[i] ?? 4 })),
  });

  it('asks for the whole day as one car route', () => {
    expect(osrmTripUrl('https://r.example/routed-car', [home, cafe, home])).toBe(
      'https://r.example/routed-car/route/v1/driving/73.10450,33.49950;73.09650,33.50400;73.10450,33.49950?overview=false&alternatives=false&steps=false&generate_hints=false'
    );
  });

  it('reads each leg as road km and driving minutes, rejecting impossible legs', () => {
    const legs = parseOsrmLegs(trip([{ distance: 1380, duration: 120 }, { distance: 13000, duration: 1260 }, { distance: 100, duration: 60 }]), [home, cafe, fort, home]);
    expect(legs![0]).toEqual({ km: 1.4, minutes: Math.round((120 / 60) * 1.4 + 2) });
    expect(legs![1]!.km).toBe(13);
    expect(legs![2]).toBeNull(); // 100 m by road for a 8.4 km straight line: wrong match
    expect(parseOsrmLegs({ code: 'NoRoute' }, [home, cafe])).toBeNull();
    expect(parseOsrmLegs(trip([{ distance: 1380, duration: 120 }]), [home, cafe, home])).toBeNull(); // wrong number of legs
  });

  it('drops the legs touching a point far from any road', () => {
    const legs = parseOsrmLegs(trip([{ distance: 1380, duration: 120 }, { distance: 9500, duration: 700 }, { distance: 9500, duration: 700 }], [3, 3, 4000, 3]), [home, cafe, fort, home]);
    expect(legs![0]).not.toBeNull();
    expect(legs![1]).toBeNull();
    expect(legs![2]).toBeNull();
  });

  it('measures the day once, falling back to the second car server, and gives null when all are down', async () => {
    const answer = trip([{ distance: 1380, duration: 120 }, { distance: 1400, duration: 130 }]);
    const fetchJsonImpl = jest.fn(async (url: string) => {
      if (url.includes('openstreetmap.de')) throw new Error('down');
      return answer;
    }) as any;
    const s = createRouteService({ fetchJsonImpl });
    const legs = await s.tripLegs([home, cafe, home]);
    expect(legs).toHaveLength(2);
    expect(fetchJsonImpl.mock.calls.some((c: any[]) => String(c[0]).includes('project-osrm'))).toBe(true);
    const down = createRouteService({
      fetchJsonImpl: jest.fn(async () => {
        throw new Error('offline');
      }) as any,
    });
    expect(await down.tripLegs([home, cafe, home])).toBeNull();
    expect(await down.tripLegs([home])).toEqual([]);
  });
});

describe('route service', () => {
  it('asks the routing server and caches the answer', async () => {
    const fetchJsonImpl = jest.fn(async () => ok(8401.3, 586.5)) as any;
    const s = createRouteService({ fetchJsonImpl });
    expect(await s.roadRoute(A, B, 'drive')).toEqual({ distanceM: 8401.3, minutes: 16 });
    expect(await s.roadRoute(A, B, 'drive')).toEqual({ distanceM: 8401.3, minutes: 16 });
    expect(fetchJsonImpl).toHaveBeenCalledTimes(1);
    expect(fetchJsonImpl.mock.calls[0][0]).toContain('routing.openstreetmap.de/routed-car');
  });

  it('tries the second car server when the first fails', async () => {
    const fetchJsonImpl = jest.fn(async (url: string) => {
      if (url.includes('openstreetmap.de')) throw new Error('down');
      return ok(9000, 600);
    }) as any;
    const s = createRouteService({ fetchJsonImpl });
    expect(await s.roadRoute(A, B, 'drive')).toEqual({ distanceM: 9000, minutes: 16 });
    expect(fetchJsonImpl.mock.calls.some((c: any[]) => String(c[0]).includes('project-osrm'))).toBe(true);
  });

  it('returns null, without caching, when servers fail or answer nonsense', async () => {
    let calls = 0;
    const fetchJsonImpl = jest.fn(async () => {
      calls++;
      return ok(100, 10); // shorter than the 5.9 km straight line
    }) as any;
    const s = createRouteService({ fetchJsonImpl });
    expect(await s.roadRoute(A, B, 'drive')).toBeNull();
    const before = calls;
    expect(await s.roadRoute(A, B, 'drive')).toBeNull();
    expect(calls).toBeGreaterThan(before);
    const offline = createRouteService({
      fetchJsonImpl: jest.fn(async () => {
        throw new Error('offline');
      }) as any,
    });
    expect(await offline.roadRoute(A, { lat: 33.581, lng: 73.071 }, 'walk')).toBeNull();
  });
});

describe('cleanAddress', () => {
  it('removes empty pieces, doubled phrases and repeats', () => {
    expect(cleanAddress('Shop#02,ground floor, plaza 68,, Civic Center Bahria Town Civic Center Bahria Town, Islamabad, Punjab')).toBe(
      'Shop#02, ground floor, plaza 68, Civic Center Bahria Town, Islamabad, Punjab'
    );
    expect(cleanAddress('Clifton, Karachi, karachi')).toBe('Clifton, Karachi');
    expect(cleanAddress('  Main  Road ')).toBe('Main Road');
    expect(cleanAddress('Bara Bara Market')).toBe('Bara Bara Market');
    expect(cleanAddress(undefined)).toBe('');
    expect(cleanAddress(', ,')).toBe('');
  });
});

describe('the free routing servers refuse parallel requests', () => {
  // Answers a table request with roads 1.3× the straight line, after a short delay.
  const answer = (url: string) => {
    const coords = url.split('/driving/')[1].split('?')[0].split(';').map((c) => c.split(',').map(Number));
    const [lng0, lat0] = coords[0];
    const d = coords.map(([lng, lat]) => haversineM({ lat: lat0, lng: lng0 }, { lat, lng }) * 1.3);
    return { code: 'Ok', distances: [d], durations: [d.map((m) => m / 8)], sources: [{ distance: 3 }], destinations: d.map(() => ({ distance: 3 })) };
  };
  const around = (n: number, spreadKm: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, lat: A.lat + ((i % 10) - 5) * (spreadKm / 1110), lng: A.lng + (Math.floor(i / 10) - 5) * (spreadKm / 1110) }));

  it('sends one request at a time, nearby (walking) places first, and reports each batch as it arrives', async () => {
    let running = 0;
    let most = 0;
    const order: string[] = [];
    const fetchJsonImpl = jest.fn(async (url: string) => {
      running++;
      most = Math.max(most, running);
      order.push(url.includes('foot') ? 'walk' : 'drive');
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return answer(url);
    });
    const s = createRouteService({ fetchJsonImpl: fetchJsonImpl as any, retryAfterMs: 0 });
    const places = [...around(120, 30), ...around(30, 0.8).map((p) => ({ ...p, id: `w${p.id}` }))];
    const seen: number[] = [];
    const got = await s.roadRoutes(A, places, undefined, (soFar) => seen.push(soFar.size));
    expect(most).toBe(1);
    expect(order[0]).toBe('walk');
    expect(seen.length).toBe(fetchJsonImpl.mock.calls.length);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect([...got.values()].filter(Boolean).length).toBeGreaterThan(140);
  });

  it('waits and tries again when a server says "too many requests"', async () => {
    let calls = 0;
    const fetchJsonImpl = jest.fn(async (url: string) => {
      if (++calls === 1) throw new Error('HTTP 429');
      return answer(url);
    });
    const s = createRouteService({ fetchJsonImpl: fetchJsonImpl as any, retryAfterMs: 0 });
    const got = await s.roadRoutes(A, around(5, 0.6));
    expect([...got.values()].every(Boolean)).toBe(true);
  });

  it('drops a list the screen no longer shows without sending it', async () => {
    const fetchJsonImpl = jest.fn(async (url: string) => answer(url));
    const s = createRouteService({ fetchJsonImpl: fetchJsonImpl as any, retryAfterMs: 0 });
    const gone = new AbortController();
    gone.abort();
    await s.roadRoutes(A, around(60, 30), gone.signal);
    expect(fetchJsonImpl).not.toHaveBeenCalled();
  });
});

describe('walking distances when the footpath server is busy', () => {
  it('measures along the streets on a car server instead, still at walking speed', async () => {
    const asked: string[] = [];
    const fetchJsonImpl = jest.fn(async (url: string) => {
      asked.push(url);
      if (url.includes('routed-foot')) throw new Error('HTTP 429 Bandwidth limit exceeded');
      return { code: 'Ok', distances: [[0, 900, 1500]], durations: [[0, 120, 200]], sources: [{ distance: 3 }], destinations: [{ distance: 3 }, { distance: 4 }, { distance: 5 }] };
    });
    const s = createRouteService({ fetchJsonImpl: fetchJsonImpl as any, retryAfterMs: 0 });
    const got = await s.roadRoutes(A, [
      { id: 'a', lat: A.lat + 0.006, lng: A.lng },
      { id: 'b', lat: A.lat, lng: A.lng + 0.012 },
    ]);
    expect(asked[0]).toContain('routed-foot');
    expect(asked.some((u) => u.includes('router.project-osrm.org'))).toBe(true);
    // 900 m at 4.5 km/h = 12 min on foot (not the car's 2 minutes).
    expect(got.get('a')).toEqual({ distanceM: 900, minutes: 12 });
    expect(got.get('b')).toEqual({ distanceM: 1500, minutes: 20 });
  });

  it('asks the servers to leave out the long internal codes, so answers stay small', () => {
    expect(osrmTableUrl('https://x', A, [B])).toContain('generate_hints=false');
    expect(osrmUrl('https://x', A, B)).toContain('generate_hints=false');
    expect(osrmTripUrl('https://x', [A, B, A])).toContain('generate_hints=false');
  });
});
