import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { rowToPlace, type PlaceRow } from '../../app/src/lib/rows';
import type { Place } from '../../app/src/lib/types';
import { matchScore as v1MatchScore } from './v1/search';
import { as, freshDb } from './pg';

// Karachi Guide 1.0 always searches from here when the phone is outside Karachi.
const KARACHI_SADDAR = { lat: 24.8607, lng: 67.0292 };

const place = (over: Record<string, unknown>) => ({
  category: 'eat', kind: 'restaurant', price_band: 1, price_status: 'estimated', source: 'osm', city_review: false, ...over,
});

let db: PGlite;

beforeAll(async () => {
  db = await freshDb();
  const rows = [
    place({ id: 'k-biryani', name: 'Student Biryani', cuisine: 'biryani', area: 'Saddar', city: 'karachi', lat: 24.861, lng: 67.03 }),
    place({ id: 'k-saddar-cafe', name: 'Saddar Chai', kind: 'cafe', area: 'Saddar', city: 'karachi', lat: 24.86, lng: 67.029 }),
    place({ id: 'r-biryani', name: 'Pindi Biryani House', cuisine: 'biryani', area: 'Raja Bazaar', city: 'rawalpindi', lat: 33.6132, lng: 73.0562 }),
    place({ id: 'r-tikka', name: 'Savour Foods', area: 'Saddar', city: 'rawalpindi', lat: 33.596, lng: 73.053 }),
    place({ id: 'r-hotel', name: 'Pearl Continental', category: 'stay', kind: 'hotel', area: 'Mall Road', city: 'rawalpindi', lat: 33.59, lng: 73.06 }),
    place({ id: 'i-cafe', name: 'Kabul Restaurant', area: 'F-7', city: 'islamabad', lat: 33.7205, lng: 73.0552 }),
    place({ id: 'i-fast', name: 'Burger Lab', kind: 'fast_food', area: 'F-7', city: 'islamabad', lat: 33.721, lng: 73.056 }),
    place({ id: 'i-mosque', name: 'Faisal Mosque', category: 'visit', kind: 'attraction', area: 'E-7', city: 'islamabad', lat: 33.7295, lng: 73.0375, wikidata: 'Q500983', photo_url: 'https://x/y.jpg' }),
    place({ id: 'i-park', name: 'Fatima Jinnah Park', category: 'visit', kind: 'park', area: 'F-9', city: 'islamabad', lat: 33.7, lng: 73.02 }),
    place({ id: 'i-noarea', name: 'Margalla View Point', category: 'visit', kind: 'viewpoint', area: null, city: 'islamabad', lat: 33.75, lng: 73.06 }),
    place({ id: 'i-hidden', name: 'Closed Kitchen', area: 'F-7', city: 'islamabad', lat: 33.72, lng: 73.05, is_hidden: true }),
  ];
  await db.query('select public.import_places($1::jsonb)', [JSON.stringify(rows)]);
  await db.query("update places set is_hidden = true where id = 'i-hidden'");
});
afterAll(() => db.close());

async function search(q: string, from = KARACHI_SADDAR, limit = 60): Promise<Place[]> {
  const { rows } = await as(db, null, (tx) => tx.query<PlaceRow>('select * from public.search_places($1, $2, $3, $4)', [q, from.lat, from.lng, limit]));
  return rows.map(rowToPlace).filter((p): p is Place => !!p);
}

/** What Karachi Guide 1.0 shows: database results it scores above zero (its own client-side check). */
async function v1Shows(q: string): Promise<string[]> {
  return (await search(q)).filter((p) => v1MatchScore(p, q) > 0).map((p) => p.id);
}

describe('searching a city from Karachi Guide 1.0 (no app update)', () => {
  it('"rawalpindi" lists Rawalpindi places, and the old app keeps them', async () => {
    const ids = await v1Shows('rawalpindi');
    expect(ids.sort()).toEqual(['r-biryani', 'r-hotel', 'r-tikka']);
  });

  it('"islamabad" lists Islamabad places, best known first, never hidden ones', async () => {
    const ids = await v1Shows('islamabad');
    expect(ids[0]).toBe('i-mosque');
    expect(ids).toEqual(expect.arrayContaining(['i-cafe', 'i-fast', 'i-park', 'i-noarea']));
    expect(ids).not.toContain('i-hidden');
    expect(ids.some((id) => id.startsWith('k-') || id.startsWith('r-'))).toBe(false);
  });

  it.each([
    ['food islamabad', ['i-cafe', 'i-fast']],
    ['islamabad food', ['i-cafe', 'i-fast']],
    ['restaurants in rawalpindi', ['r-biryani', 'r-tikka']],
    ['biryani rawalpindi', ['r-biryani']],
    ['hotel pindi', ['r-hotel']],
    ['park islamabad', ['i-park']],
  ])('"%s" finds the right kind of place in that city', async (q, expected) => {
    expect((await v1Shows(q)).sort()).toEqual([...expected].sort());
  });

  it('finds places by area name, in both cities where the name exists in both', async () => {
    expect((await v1Shows('F-7')).sort()).toEqual(['i-cafe', 'i-fast']);
    expect((await v1Shows('raja bazaar')).sort()).toEqual(['r-biryani']);
    expect((await search('saddar')).map((p) => p.id).sort()).toEqual(['k-biryani', 'k-saddar-cafe', 'r-tikka']);
    expect((await v1Shows('saddar rawalpindi')).sort()).toEqual(['r-tikka']);
  });

  it('finds famous places by name, and labels them with their city', async () => {
    const [mosque] = await search('faisal mosque');
    expect(mosque).toMatchObject({ id: 'i-mosque', area: 'E-7, Islamabad' });
    expect(await v1Shows('faisal mosque')).toEqual(['i-mosque']);
  });

  it('adds the city to twin-city areas only once, and fills a missing area', async () => {
    const all = await search('islamabad');
    expect(all.find((p) => p.id === 'i-cafe')?.area).toBe('F-7, Islamabad');
    expect(all.find((p) => p.id === 'i-noarea')?.area).toBe('Islamabad');
    await db.query("update places set area = 'Bahria Town Rawalpindi' where id = 'r-hotel'");
    expect((await search('hotel rawalpindi'))[0].area).toBe('Bahria Town Rawalpindi');
    // Karachi places are unchanged.
    expect((await search('student biryani'))[0].area).toBe('Saddar');
  });

  it("doesn't change the stored data", async () => {
    await search('islamabad');
    const { rows } = await db.query<{ area: string }>("select area from places where id = 'i-cafe'");
    expect(rows[0].area).toBe('F-7');
  });
});

describe('ordinary searches keep working as before', () => {
  it('without a city word, searches everywhere as before (closest name match first)', async () => {
    expect((await search('biryani')).map((p) => p.id)).toEqual(['k-biryani', 'r-biryani']);
  });

  it('finds every sight for "sights islamabad" (the old app only shows them for words it knows, like "park")', async () => {
    expect((await search('sights islamabad')).map((p) => p.id).sort()).toEqual(['i-mosque', 'i-noarea', 'i-park']);
  });

  it('ranks exact names first and tolerates typos', async () => {
    expect((await search('savour foods'))[0].id).toBe('r-tikka');
    expect((await search('kabul restaurent')).map((p) => p.id)).toContain('i-cafe');
  });

  it('returns nothing for empty or city-only filler searches with no city', async () => {
    expect(await search('')).toEqual([]);
    expect(await search('   ')).toEqual([]);
  });

  it('caps the number of results and treats symbols as plain text', async () => {
    expect(await search('islamabad', KARACHI_SADDAR, 2)).toHaveLength(2);
    expect((await search('islamabad', KARACHI_SADDAR, 100000)).length).toBeLessThanOrEqual(200);
    expect(await search("%' or 1=1 --")).toEqual([]);
    expect(await search('%')).toEqual([]);
  });

  it('treats "karachi" as an ordinary word, as Karachi users already expect', async () => {
    await db.query("insert into places (id, name, category, kind, lat, lng, city) values ('k-name', 'Karachi Broast', 'eat', 'fast_food', 24.87, 67.04, 'karachi')");
    expect(await v1Shows('karachi')).toEqual(['k-name']);
  });

  it('is available to people who are not signed in', async () => {
    await expect(search('karachi')).resolves.toBeTruthy();
  });
});
