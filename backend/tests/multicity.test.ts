import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, createUser, freshDb, runMigration, seedPlaces } from './pg';

const F7 = { lat: 33.7205, lng: 73.0552 };
const I8 = { lat: 33.6685, lng: 73.0753 };
const FAIZABAD = { lat: 33.6625, lng: 73.0846 };
const RAJA_BAZAAR = { lat: 33.6132, lng: 73.0562 };

const row = (over: Record<string, unknown> = {}) => ({
  id: 'osm:node/9001', name: 'Kabul Restaurant', category: 'eat', kind: 'restaurant', area: 'F-7', city: 'islamabad', city_review: false,
  lat: F7.lat, lng: F7.lng, price_band: 2, price_status: 'estimated', source: 'osm', ...over,
});
const importRows = (db: PGlite, rows: object[]) => db.query<{ n: number }>('select public.import_places($1::jsonb) as n', [JSON.stringify(rows)]);
const placeOf = async (db: PGlite, id: string) => (await db.query<Record<string, any>>('select * from places where id = $1', [id])).rows[0];

describe('multi-city migration on an existing Karachi database', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb(['20261027000000_init.sql']);
    await seedPlaces(db, [{ id: 'k1', name: 'Saddar Biryani', lat: 24.8607, lng: 67.0292 }]);
    await runMigration(db, '20261028000000_multicity.sql');
  });
  afterAll(() => db.close());

  it('labels the places already there as Karachi', async () => {
    expect((await placeOf(db, 'k1')).city).toBe('karachi');
  });

  it('can be run again safely', async () => {
    await expect(runMigration(db, '20261028000000_multicity.sql')).resolves.not.toThrow();
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from app_settings where key = 'planner'");
    expect(rows[0].n).toBe(1);
  });
});

describe('city labels', () => {
  let db: PGlite;
  let admin: string;
  let alice: string;
  beforeAll(async () => {
    db = await freshDb();
    admin = await createUser(db, 'boss@example.com', true);
    alice = await createUser(db, 'alice@example.com');
  });
  afterAll(() => db.close());

  it('only accepts known cities', async () => {
    await expect(db.query("insert into places (id, name, category, lat, lng, city) values ('x', 'X', 'eat', 31.5, 74.3, 'lahore')")).rejects.toThrow();
  });

  it('imports the city and the review flag', async () => {
    await importRows(db, [row(), row({ id: 'osm:node/9002', name: 'Border Tikka', ...FAIZABAD, city: 'rawalpindi', city_review: true })]);
    expect(await placeOf(db, 'osm:node/9001')).toMatchObject({ city: 'islamabad', city_review: false, city_locked: false });
    expect(await placeOf(db, 'osm:node/9002')).toMatchObject({ city: 'rawalpindi', city_review: true });
  });

  it("keeps the admin's city choice when the import runs again", async () => {
    await as(db, admin, (tx) => tx.query("update places set city = 'islamabad', city_locked = true, city_review = false where id = 'osm:node/9002'"));
    await importRows(db, [row({ id: 'osm:node/9002', name: 'Border Tikka', ...FAIZABAD, city: 'rawalpindi', city_review: true })]);
    expect(await placeOf(db, 'osm:node/9002')).toMatchObject({ city: 'islamabad', city_locked: true, city_review: false });
  });

  it('updates an unlocked city and keeps the old one when the import has none', async () => {
    await importRows(db, [row({ city: 'rawalpindi', city_review: true })]);
    expect(await placeOf(db, 'osm:node/9001')).toMatchObject({ city: 'rawalpindi', city_review: true });
    await importRows(db, [row({ city: null, city_review: null })]);
    expect(await placeOf(db, 'osm:node/9001')).toMatchObject({ city: 'rawalpindi', city_review: false });
  });

  it("doesn't let users change a place's city", async () => {
    await as(db, alice, (tx) => tx.query("update places set city = 'karachi' where id = 'osm:node/9001'"));
    expect((await placeOf(db, 'osm:node/9001')).city).toBe('rawalpindi');
  });

  it('still blocks everyone but the service role from importing', async () => {
    await expect(as(db, alice, (tx) => importRows(tx as unknown as PGlite, [row({ id: 'evil' })]))).rejects.toThrow();
    await expect(as(db, null, (tx) => importRows(tx as unknown as PGlite, [row({ id: 'evil' })]))).rejects.toThrow();
  });
});

describe('near you spans Islamabad and Rawalpindi', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    await importRows(db, [
      row({ id: 'isb', name: 'I-8 Cafe', ...I8, city: 'islamabad' }),
      row({ id: 'rwp', name: 'Raja Bazaar Tikka', ...RAJA_BAZAAR, city: 'rawalpindi' }),
      row({ id: 'far', name: 'F-7 Grill', ...F7, city: 'islamabad' }),
    ]);
  });
  afterAll(() => db.close());

  it('lists the nearest places from both cities by distance, for someone in Faizabad', async () => {
    const { rows } = await as(db, null, (tx) => tx.query<{ id: string }>('select id from nearby_places($1, $2, 8000)', [FAIZABAD.lat, FAIZABAD.lng]));
    expect(rows.map((r) => r.id)).toEqual(['isb', 'rwp', 'far']);
  });
});

describe('suggesting places in either region', () => {
  let db: PGlite;
  let alice: string;
  beforeAll(async () => {
    db = await freshDb();
    alice = await createUser(db, 'alice@example.com');
  });
  afterAll(() => db.close());

  const suggest = (lat: number, lng: number) =>
    as(db, alice, (tx) => tx.query('insert into place_submissions (user_id, name, category, lat, lng) values ($1, $2, $3, $4, $5)', [alice, 'New Dhaba', 'eat', lat, lng]));

  it.each([
    ['Karachi', 24.86, 67.03],
    ['Islamabad', F7.lat, F7.lng],
    ['Rawalpindi', RAJA_BAZAAR.lat, RAJA_BAZAAR.lng],
    ['Lahore (any city in Pakistan)', 31.52, 74.35],
    ['Gilgit', 35.92, 74.31],
  ])('accepts %s', async (_c, lat, lng) => {
    await expect(suggest(lat, lng)).resolves.toBeTruthy();
  });

  it.each([
    ['Dubai', 25.2, 55.27],
    ['Delhi', 28.61, 78.2],
    ['the sea off Karachi', 22, 64],
  ])('rejects places outside Pakistan: %s', async (_c, lat, lng) => {
    await expect(suggest(lat, lng)).rejects.toThrow();
  });

  it('records day-planner activity and rejects unknown types', async () => {
    const ins = (type: string) => as(db, null, (tx) => tx.query('insert into activity_events (type, device_id) values ($1, $2)', [type, 'dev-1']));
    await expect(ins('plan_day')).resolves.toBeTruthy();
    await expect(ins('hack_the_planet')).rejects.toThrow();
  });
});

describe('app settings (planner prices)', () => {
  let db: PGlite;
  let admin: string;
  let alice: string;
  beforeAll(async () => {
    db = await freshDb();
    admin = await createUser(db, 'boss@example.com', true);
    alice = await createUser(db, 'alice@example.com');
  });
  afterAll(() => db.close());

  const petrol = async () => (await db.query<{ v: number }>("select (value->>'petrol_per_litre')::int as v from app_settings where key = 'planner'")).rows[0].v;

  it('starts with sensible prices everyone can read', async () => {
    const { rows } = await as(db, null, (tx) => tx.query<{ value: Record<string, number> }>("select value from app_settings where key = 'planner'"));
    expect(rows[0].value).toMatchObject({ petrol_per_litre: 265, rickshaw_base: 100, bus_fare: 50 });
  });

  it('lets only an admin change them, and records who and when', async () => {
    await as(db, alice, (tx) => tx.query(`update app_settings set value = value || '{"petrol_per_litre": 1}' where key = 'planner'`));
    await as(db, null, (tx) => tx.query(`update app_settings set value = value || '{"petrol_per_litre": 1}' where key = 'planner'`));
    expect(await petrol()).toBe(265);
    await as(db, admin, (tx) => tx.query(`update app_settings set value = value || '{"petrol_per_litre": 290}' where key = 'planner'`));
    expect(await petrol()).toBe(290);
    const { rows } = await db.query<{ updated_by: string; fresh: boolean }>("select updated_by, updated_at > now() - interval '1 minute' as fresh from app_settings where key = 'planner'");
    expect(rows[0]).toEqual({ updated_by: admin, fresh: true });
  });

  it('stops users adding or deleting settings', async () => {
    await expect(as(db, alice, (tx) => tx.query(`insert into app_settings (key, value) values ('evil', '{}')`))).rejects.toThrow();
    await as(db, alice, (tx) => tx.query("delete from app_settings where key = 'planner'"));
    expect(await petrol()).toBe(290);
  });

  it('checks keys and values', async () => {
    await expect(as(db, admin, (tx) => tx.query(`insert into app_settings (key, value) values ('Bad Key!', '{}')`))).rejects.toThrow();
    await expect(as(db, admin, (tx) => tx.query(`insert into app_settings (key, value) values ('list', '[1,2]')`))).rejects.toThrow();
    await expect(as(db, admin, (tx) => tx.query(`insert into app_settings (key, value) values ('big', $1::jsonb)`, [JSON.stringify({ x: 'y'.repeat(5000) })]))).rejects.toThrow();
  });
});
