import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { parseCatalog } from '../../app/src/lib/catalogRows';
import { BUILT_IN_CATALOG } from '../../app/src/lib/regions';
import { rowToPlace, type PlaceRow } from '../../app/src/lib/rows';
import type { Place } from '../../app/src/lib/types';
import { matchScore as v1MatchScore } from './v1/search';
import { as, createUser, freshDb, runMigration } from './pg';

const LAHORE = { lat: 31.5204, lng: 74.3587 };

let db: PGlite;
let admin: string;
let alice: string;

beforeAll(async () => {
  db = await freshDb();
  admin = await createUser(db, 'boss@example.com', true);
  alice = await createUser(db, 'alice@example.com');
});
afterAll(() => db.close());

const addLahore = () =>
  as(db, admin, (tx) =>
    tx.exec(`
      insert into regions (id, name, name_ur, sort) values ('lahore', 'Lahore', 'لاہور', 30);
      insert into cities (id, region_id, name, name_ur, aliases, center_lat, center_lng, south, west, north, east, areas, sort)
      values ('lahore', 'lahore', 'Lahore', 'لاہور', array['lahore'], 31.5204, 74.3587, 31.3, 74.1, 31.7, 74.6,
              '[{"name":"Gulberg","name_ur":"گلبرگ","lat":31.51,"lng":74.35}]', 30);`)
  );

describe('the cities list in the database', () => {
  it('starts with exactly the cities the app ships with', async () => {
    const regions = (await db.query('select * from regions')).rows;
    const cities = (await db.query('select * from cities')).rows;
    const fromDb = parseCatalog(regions, cities)!;
    expect(fromDb.regions.map((r) => r.id)).toEqual(BUILT_IN_CATALOG.regions.map((r) => r.id));
    expect(fromDb.cities).toEqual(BUILT_IN_CATALOG.cities);
    for (const r of BUILT_IN_CATALOG.regions) {
      const db = fromDb.regions.find((x) => x.id === r.id)!;
      expect(db.areas).toEqual(r.areas);
      expect(db.collections).toEqual(r.collections);
      expect(db.defaultArea).toBe(r.defaultArea);
    }
  });

  it('can be run again without duplicating anything', async () => {
    await runMigration(db, '20261102000000_cities.sql');
    expect((await db.query<{ n: number }>('select count(*)::int as n from cities')).rows[0].n).toBe(3);
  });

  it('is readable by everyone and editable only by admins', async () => {
    const { rows } = await as(db, null, (tx) => tx.query('select id from cities'));
    expect(rows).toHaveLength(3);
    await as(db, alice, (tx) => tx.query("update cities set name = 'Hacked' where id = 'karachi'"));
    await expect(as(db, alice, (tx) => tx.query("insert into regions (id, name) values ('evil', 'Evil')"))).rejects.toThrow();
    expect((await db.query<{ name: string }>("select name from cities where id = 'karachi'")).rows[0].name).toBe('Karachi');
  });

  it('checks ids, boxes and search words', async () => {
    const bad = (sql: string) => expect(as(db, admin, (tx) => tx.query(sql))).rejects.toThrow();
    await bad("insert into regions (id, name) values ('Bad Id!', 'X')");
    await bad("insert into cities (id, region_id, name, center_lat, center_lng, south, west, north, east) values ('x1', 'karachi', 'X', 31, 74, 32, 74, 31, 75)");
    await bad("insert into cities (id, region_id, name, aliases, center_lat, center_lng, south, west, north, east) values ('x2', 'karachi', 'X', array['a|b'], 31, 74, 30, 73, 32, 75)");
    await bad("insert into cities (id, region_id, name, center_lat, center_lng, south, west, north, east) values ('x3', 'nowhere', 'X', 31, 74, 30, 73, 32, 75)");
  });
});

describe('adding a city needs no app change', () => {
  beforeAll(addLahore);

  it('lets places be labelled with the new city, and only with listed cities', async () => {
    const row = { id: 'osm:node/1', name: 'Butt Karahi', category: 'eat', kind: 'restaurant', area: 'Lakshmi Chowk', city: 'lahore', lat: 31.57, lng: 74.32, source: 'osm' };
    await db.query('select public.import_places($1::jsonb)', [JSON.stringify([row, { ...row, id: 'osm:node/2', name: 'Bundu Khan', area: 'Gulberg', lat: 31.51, lng: 74.35 }])]);
    expect((await db.query<{ city: string }>("select city from places where id = 'osm:node/1'")).rows[0].city).toBe('lahore');
    await expect(db.query('select public.import_places($1::jsonb)', [JSON.stringify([{ ...row, id: 'osm:node/3', city: 'atlantis' }])])).rejects.toThrow();
  });

  it('shows up in the app list with its own region', async () => {
    const fromDb = parseCatalog((await db.query('select * from regions')).rows, (await db.query('select * from cities')).rows)!;
    const lahore = fromDb.regions.find((r) => r.id === 'lahore')!;
    expect(lahore).toMatchObject({ name: 'Lahore', nameUr: 'لاہور', cities: ['lahore'] });
    expect(lahore.areas[0]).toMatchObject({ name: 'Gulberg', city: 'lahore' });
    // No collections set: the app uses its own "nearby" cards.
    expect(lahore.collections).toEqual([]);
  });

  it('lists the nearest places to someone in Lahore', async () => {
    const { rows } = await as(db, null, (tx) => tx.query<{ id: string }>('select id from nearby_places($1, $2, 10000)', [LAHORE.lat, LAHORE.lng]));
    expect(rows.map((r) => r.id)).toEqual(['osm:node/2', 'osm:node/1']);
  });

  it('understands the city in searches, from every app version', async () => {
    const search = async (q: string): Promise<Place[]> => {
      const { rows } = await as(db, null, (tx) => tx.query<PlaceRow>('select * from search_places($1, 24.8607, 67.0292, 60)', [q]));
      return rows.map(rowToPlace).filter((p): p is Place => !!p);
    };
    const food = await search('food lahore');
    expect(food.map((p) => p.id).sort()).toEqual(['osm:node/1', 'osm:node/2']);
    expect(food.find((p) => p.id === 'osm:node/2')?.area).toBe('Gulberg, Lahore');
    // Karachi Guide 1.0 keeps them too.
    expect(food.filter((p) => v1MatchScore(p, 'food lahore') > 0)).toHaveLength(2);
    expect((await search('lahore')).filter((p) => v1MatchScore(p, 'lahore') > 0)).toHaveLength(2);
  });

  it('keeps places when a city is switched off or renamed', async () => {
    await as(db, admin, (tx) => tx.query("update cities set active = false where id = 'lahore'"));
    expect((await db.query<{ n: number }>("select count(*)::int as n from places where city = 'lahore'")).rows[0].n).toBe(2);
    await as(db, admin, (tx) => tx.query("update cities set active = true where id = 'lahore'"));
  });
});

describe('suggestions from anywhere in Pakistan', () => {
  it('accepts Lahore, Quetta and Peshawar', async () => {
    for (const [lat, lng] of [[31.52, 74.35], [30.18, 66.97], [34.01, 71.52]]) {
      await expect(
        as(db, alice, (tx) => tx.query('insert into place_submissions (user_id, name, category, lat, lng) values ($1, $2, $3, $4, $5)', [alice, 'New Dhaba', 'eat', lat, lng]))
      ).resolves.toBeTruthy();
    }
  });
});
