// Stress tests: a full city's worth of places and a burst of user activity against the real schema.
// Postgres here runs in WebAssembly (several times slower than a Supabase server), so passing
// these limits leaves a wide margin in production.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, createUser, freshDb } from '../pg';

const PLACES = 25000;
let db: PGlite;

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)];

beforeAll(async () => {
  db = await freshDb();
  const rand = rng(42);
  const cats = ['eat', 'eat', 'eat', 'stay', 'visit', 'need'];
  const rows = Array.from({ length: PLACES }, (_, i) => ({
    id: `osm:node/${i + 1}`,
    name: `${['Biryani', 'Karahi', 'Chai', 'Grill', 'Cafe', 'Hotel', 'Pharmacy', 'Park'][i % 8]} ${i}`,
    category: cats[i % cats.length],
    kind: 'restaurant',
    lat: 24.75 + rand() * 0.4,
    lng: 66.95 + rand() * 0.45,
    price_band: 1 + (i % 4),
    price_status: 'estimated',
  }));
  const t0 = performance.now();
  for (let i = 0; i < rows.length; i += 1000) {
    await db.query('select public.import_places($1::jsonb)', [JSON.stringify(rows.slice(i, i + 1000))]);
  }
  console.log(`imported ${PLACES} places in ${Math.round(performance.now() - t0)} ms`);
}, 300000);

afterAll(() => db.close());

describe('stress', () => {
  it(`imports ${PLACES} places and re-imports idempotently`, async () => {
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from public.places');
    expect(rows[0].n).toBe(PLACES);
    await db.query('select public.import_places($1::jsonb)', [JSON.stringify([{ id: 'osm:node/1', name: 'Biryani 0', category: 'eat', lat: 24.8, lng: 67, price_band: 1 }])]);
    expect((await db.query<{ n: number }>('select count(*)::int as n from public.places')).rows[0].n).toBe(PLACES);
  });

  it('answers 300 random "near me" queries quickly', async () => {
    const rand = rng(7);
    const times: number[] = [];
    let totalRows = 0;
    for (let i = 0; i < 300; i++) {
      const t0 = performance.now();
      const r = await as(db, null, (tx) =>
        tx.query('select id from public.nearby_places($1,$2,$3,$4,$5,200)', [24.8 + rand() * 0.3, 67 + rand() * 0.3, [1000, 3000, 5000][i % 3], i % 2 ? 'eat' : null, i % 5 === 0 ? 2 : null])
      );
      times.push(performance.now() - t0);
      totalRows += r.rows.length;
    }
    console.log(`nearby: p50 ${percentile(times, 0.5).toFixed(1)} ms, p95 ${percentile(times, 0.95).toFixed(1)} ms, avg rows ${(totalRows / 300).toFixed(0)}`);
    expect(totalRows).toBeGreaterThan(0);
    expect(percentile(times, 0.95)).toBeLessThan(400);
  }, 300000);

  it('answers 100 fuzzy searches quickly', async () => {
    const terms = ['biryani', 'karahi 12', 'chai', 'grill 99', 'cafe', 'hotl', 'pharmacy 5', 'park'];
    const times: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      const r = await as(db, null, (tx) => tx.query('select id from public.search_places($1, 24.86, 67.03, 60)', [terms[i % terms.length]]));
      times.push(performance.now() - t0);
      expect(r.rows.length).toBeGreaterThan(0);
    }
    console.log(`search: p50 ${percentile(times, 0.5).toFixed(1)} ms, p95 ${percentile(times, 0.95).toFixed(1)} ms`);
    expect(percentile(times, 0.95)).toBeLessThan(1500);
  }, 300000);

  it('absorbs a burst of 5,000 tracking events from 200 devices', async () => {
    const t0 = performance.now();
    for (let b = 0; b < 50; b++) {
      const values = Array.from({ length: 100 }, (_, i) => `('search','dev${(b * 100 + i) % 200}','query ${i % 30}')`).join(',');
      await as(db, null, (tx) => tx.query(`insert into public.activity_events (type, device_id, query) values ${values}`));
    }
    const ms = performance.now() - t0;
    console.log(`5000 events in ${Math.round(ms)} ms`);
    const admin = await createUser(db, 'admin@example.com', true);
    const { rows } = await as(db, admin, (tx) => tx.query<{ d: any }>('select public.admin_dashboard(30) as d'));
    expect(rows[0].d.searches).toBe(5000);
    expect(rows[0].d.devices).toBe(200);
    expect(rows[0].d.top_searches).toHaveLength(20);
    expect(ms).toBeLessThan(30000);
  }, 300000);

  it('handles 600 price reports on 100 places with correct confirmations', async () => {
    const users: string[] = [];
    for (let i = 0; i < 6; i++) users.push(await createUser(db, `user${i}@example.com`));
    const t0 = performance.now();
    for (let p = 1; p <= 100; p++) {
      for (const u of users) {
        // Even places get agreeing prices (~1,000), odd places get scattered ones.
        const amount = p % 2 === 0 ? 900 + users.indexOf(u) * 40 : 200 + users.indexOf(u) * 1500;
        await as(db, u, (tx) => tx.query('insert into public.price_reports (place_id, amount) values ($1, $2)', [`osm:node/${p}`, amount]));
      }
    }
    console.log(`600 reports + recalculations in ${Math.round(performance.now() - t0)} ms`);
    const { rows } = await db.query<{ even: number; odd: number }>(
      `select count(*) filter (where price_status = 'confirmed' and (substring(id from 10)::int % 2) = 0)::int as even,
              count(*) filter (where price_status = 'confirmed' and (substring(id from 10)::int % 2) = 1)::int as odd
       from public.places where substring(id from 10)::int between 1 and 100`
    );
    expect(rows[0]).toEqual({ even: 50, odd: 0 });
  }, 300000);
});
