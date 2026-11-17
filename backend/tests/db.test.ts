import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { haversineM } from '../../app/src/lib/geo';
import { bandFromAmount, summarizeReports } from '../../app/src/lib/price';
import { as, createUser, freshDb, seedPlaces } from './pg';

const SADDAR = { lat: 24.8607, lng: 67.0292 };
const CLIFTON = { lat: 24.8138, lng: 67.03 };
// ~0.009 degrees of latitude is ~1 km.
const north = (km: number) => ({ lat: SADDAR.lat + km * 0.008993, lng: SADDAR.lng });

let db: PGlite;
let alice: string;
let bob: string;
let carol: string;
let admin: string;

async function freshState() {
  if (db && !db.closed) await db.close();
  db = await freshDb();
  alice = await createUser(db, 'alice@example.com');
  bob = await createUser(db, 'bob@example.com');
  carol = await createUser(db, 'carol@example.com');
  admin = await createUser(db, 'boss@example.com', true);
  await seedPlaces(db, [
    { id: 'p-near', name: 'Saddar Biryani Corner', lat: north(0.5).lat, lng: SADDAR.lng, price_band: 1, cuisine: 'biryani' },
    { id: 'p-mid', name: 'Burns Road Grill', lat: north(2).lat, lng: SADDAR.lng, price_band: 3 },
    { id: 'p-far', name: 'Far Cafe', kind: 'cafe', lat: north(8).lat, lng: SADDAR.lng, price_band: 2 },
    { id: 'p-unknown', name: 'Mystery Dhaba', lat: north(1).lat, lng: SADDAR.lng, price_band: null, price_status: 'unknown' },
    { id: 'p-stay', name: 'Seaside Guest House', category: 'stay', kind: 'guest_house', lat: north(1.5).lat, lng: SADDAR.lng, price_band: 2 },
    { id: 'p-free', name: 'Frere Hall', category: 'visit', kind: 'historic', lat: north(1.2).lat, lng: SADDAR.lng, free: true },
    { id: 'p-atm', name: 'HBL ATM', category: 'need', kind: 'atm', lat: north(0.3).lat, lng: SADDAR.lng, price_status: 'unknown' },
    { id: 'p-hidden', name: 'Closed Kitchen', lat: north(0.4).lat, lng: SADDAR.lng, price_band: 1, is_hidden: true },
    { id: 'p-kababjees', name: 'Kababjees', lat: CLIFTON.lat, lng: CLIFTON.lng, price_band: 2 },
  ]);
}

describe('helpers', () => {
  beforeAll(freshState);
  afterAll(() => db.close());

  it('haversine_m matches the app within a metre', async () => {
    const { rows } = await db.query<{ d: number }>('select public.haversine_m($1,$2,$3,$4) as d', [SADDAR.lat, SADDAR.lng, CLIFTON.lat, CLIFTON.lng]);
    expect(Math.abs(rows[0].d - haversineM(SADDAR, CLIFTON))).toBeLessThan(1);
    expect(rows[0].d).toBeGreaterThan(5000);
    expect(rows[0].d).toBeLessThan(5400);
  });

  it('band_of agrees with the app for every edge and in-between amount', async () => {
    const amounts = [50, 999, 1000, 1001, 2499, 2500, 4999, 5000, 5999, 6000, 14999, 15000, 29999, 30000, 200000];
    for (const category of ['eat', 'stay']) {
      for (const a of amounts) {
        const { rows } = await db.query<{ b: number }>('select public.band_of($1, $2) as b', [a, category]);
        expect(rows[0].b, `${category} ${a}`).toBe(bandFromAmount(a, category as 'eat' | 'stay'));
      }
    }
  });
});

describe('nearby_places', () => {
  beforeAll(freshState);
  afterAll(() => db.close());
  const nearby = (args: { radius?: number; category?: string | null; band?: number | null; limit?: number }) =>
    as(db, null, (tx) =>
      tx.query<{ id: string }>('select id from public.nearby_places($1,$2,$3,$4,$5,$6)', [SADDAR.lat, SADDAR.lng, args.radius ?? 3000, args.category ?? null, args.band ?? null, args.limit ?? 200])
    ).then((r) => r.rows.map((x) => x.id));

  it('returns places inside the radius, nearest first, hiding hidden ones', async () => {
    expect(await nearby({ radius: 3000 })).toEqual(['p-atm', 'p-near', 'p-unknown', 'p-free', 'p-stay', 'p-mid']);
  });

  it('respects a small radius', async () => {
    expect(await nearby({ radius: 600 })).toEqual(['p-atm', 'p-near']);
  });

  it('filters by category', async () => {
    // Kababjees in Clifton is ~5.2 km away, so it sits between Burns Road (2 km) and Far Cafe (8 km).
    expect(await nearby({ radius: 10000, category: 'eat' })).toEqual(['p-near', 'p-unknown', 'p-mid', 'p-kababjees', 'p-far']);
  });

  it('budget filter keeps cheaper, unknown-price, free and essentials', async () => {
    const ids = await nearby({ radius: 10000, band: 1 });
    expect(ids).toContain('p-near');
    expect(ids).toContain('p-unknown');
    expect(ids).toContain('p-free');
    expect(ids).toContain('p-atm');
    expect(ids).not.toContain('p-mid');
    expect(ids).not.toContain('p-far');
    expect(ids).not.toContain('p-stay');
  });

  it('clamps silly limits and radii instead of failing', async () => {
    expect((await nearby({ radius: 10000, limit: 1 })).length).toBe(1);
    expect((await nearby({ radius: 10000, limit: -5 })).length).toBe(1);
    expect((await nearby({ radius: 0 })).length).toBeGreaterThanOrEqual(0);
    expect((await nearby({ radius: 99999999 })).length).toBe(8);
  });
});

describe('search_places', () => {
  beforeAll(freshState);
  afterAll(() => db.close());
  const search = (q: string) =>
    as(db, null, (tx) => tx.query<{ id: string }>('select id from public.search_places($1,$2,$3,20)', [q, SADDAR.lat, SADDAR.lng])).then((r) => r.rows.map((x) => x.id));

  it('finds by name, cuisine and fuzzy spelling', async () => {
    expect(await search('Kababjees')).toEqual(['p-kababjees']);
    expect(await search('biryani')).toContain('p-near');
    expect(await search('kababjes')).toContain('p-kababjees');
    expect(await search('GRILL')).toEqual(['p-mid']);
  });

  it('never returns hidden places and handles empty or hostile input', async () => {
    expect(await search('Closed Kitchen')).toEqual([]);
    expect(await search('')).toEqual([]);
    expect(await search('   ')).toEqual([]);
    expect(await search("'; drop table places; --")).toEqual([]);
    expect(await search('%')).toEqual(await search('%')); // no crash
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from public.places');
    expect(rows[0].n).toBe(9);
  });
});

describe('row level security', () => {
  beforeEach(freshState);

  it('anyone can read visible places; only admins can change them', async () => {
    const r = await as(db, null, (tx) => tx.query('select id from public.places'));
    expect(r.rows.length).toBe(8);
    await expect(as(db, null, (tx) => tx.query(`insert into public.places (id,name,category,lat,lng) values ('x','X','eat',24.8,67)`))).rejects.toThrow();
    await expect(as(db, alice, (tx) => tx.query(`insert into public.places (id,name,category,lat,lng) values ('x','X','eat',24.8,67)`))).rejects.toThrow();
    const upd = await as(db, alice, (tx) => tx.query(`update public.places set name = 'Hacked' where id = 'p-near'`));
    expect(upd.affectedRows ?? 0).toBe(0);
    await as(db, admin, (tx) => tx.query(`update public.places set name = 'Renamed', price_locked = true where id = 'p-near'`));
    const { rows } = await db.query<{ name: string }>(`select name from public.places where id = 'p-near'`);
    expect(rows[0].name).toBe('Renamed');
    const adminSeesHidden = await as(db, admin, (tx) => tx.query(`select id from public.places where id = 'p-hidden'`));
    expect(adminSeesHidden.rows.length).toBe(1);
  });

  it('users cannot make themselves admin', async () => {
    await expect(as(db, alice, (tx) => tx.query('update public.profiles set is_admin = true where id = $1', [alice]))).rejects.toThrow(/admin/);
    await as(db, alice, (tx) => tx.query(`update public.profiles set display_name = 'Ali' where id = $1`, [alice]));
    const { rows } = await db.query<{ display_name: string; is_admin: boolean }>('select display_name, is_admin from public.profiles where id = $1', [alice]);
    expect(rows[0]).toEqual({ display_name: 'Ali', is_admin: false });
  });

  it('price reports: signed-in only, as yourself, pending only, private to you', async () => {
    await expect(as(db, null, (tx) => tx.query(`insert into public.price_reports (place_id, amount) values ('p-near', 900)`))).rejects.toThrow();
    await expect(as(db, alice, (tx) => tx.query(`insert into public.price_reports (place_id, user_id, amount) values ('p-near', $1, 900)`, [bob]))).rejects.toThrow();
    await expect(as(db, alice, (tx) => tx.query(`insert into public.price_reports (place_id, amount, status) values ('p-near', 900, 'approved')`))).rejects.toThrow();
    await expect(as(db, alice, (tx) => tx.query(`insert into public.price_reports (place_id, amount) values ('p-near', 10)`))).rejects.toThrow();
    await as(db, alice, (tx) => tx.query(`insert into public.price_reports (place_id, amount) values ('p-near', 900)`));
    const mine = await as(db, alice, (tx) => tx.query('select * from public.price_reports'));
    const theirs = await as(db, bob, (tx) => tx.query('select * from public.price_reports'));
    const adminView = await as(db, admin, (tx) => tx.query('select * from public.price_reports'));
    expect(mine.rows.length).toBe(1);
    expect(theirs.rows.length).toBe(0);
    expect(adminView.rows.length).toBe(1);
  });

  it('one price report per user per place per day', async () => {
    await as(db, alice, (tx) => tx.query(`insert into public.price_reports (place_id, amount) values ('p-near', 900)`));
    await expect(as(db, alice, (tx) => tx.query(`insert into public.price_reports (place_id, amount) values ('p-near', 950)`))).rejects.toThrow();
  });

  it('activity: anyone can write, nobody but admins can read, and identity cannot be forged', async () => {
    await as(db, null, (tx) => tx.query(`insert into public.activity_events (type, device_id, user_id, query) values ('search','dev1',$1,'biryani')`, [bob]));
    await as(db, alice, (tx) => tx.query(`insert into public.activity_events (type, device_id, user_id) values ('view_place','dev2',$1)`, [bob]));
    await as(db, alice, (tx) => tx.query(`insert into public.activity_events (type, device_id, created_at) values ('app_open','dev2', now() + interval '3 days')`));
    // Depending on table grants a blocked read is either an error or zero rows; both mean "no access".
    const visible = (uid: string | null) =>
      as(db, uid, (tx) => tx.query('select * from public.activity_events'))
        .then((r) => r.rows.length)
        .catch((e: Error) => (/permission denied/.test(e.message) ? 0 : Promise.reject(e)));
    expect(await visible(null)).toBe(0);
    expect(await visible(alice)).toBe(0);
    const { rows } = await as(db, admin, (tx) => tx.query<{ device_id: string; user_id: string | null; created_at: Date }>('select device_id, user_id, created_at from public.activity_events order by id'));
    expect(rows.map((r) => r.user_id)).toEqual([null, alice, alice]);
    expect(new Date(rows[2].created_at).getTime()).toBeLessThan(Date.now() + 60_000);
    await expect(as(db, null, (tx) => tx.query(`insert into public.activity_events (type, device_id) values ('hack','dev1')`))).rejects.toThrow();
  });

  it('events: drafts are only visible to admins', async () => {
    await as(db, admin, (tx) =>
      tx.query(`insert into public.events (title, venue, starts_at, is_published) values ('Food Fest','Clifton', now() + interval '2 days', true), ('Draft','Saddar', now() + interval '3 days', false)`)
    );
    expect((await as(db, null, (tx) => tx.query('select title from public.events'))).rows).toEqual([{ title: 'Food Fest' }]);
    expect((await as(db, admin, (tx) => tx.query('select title from public.events'))).rows.length).toBe(2);
    await expect(as(db, alice, (tx) => tx.query(`insert into public.events (title, venue, starts_at, is_published) values ('Spam','x', now(), true)`))).rejects.toThrow();
  });

  it('favorites are private to their owner', async () => {
    await as(db, alice, (tx) => tx.query(`insert into public.favorites (place_id) values ('p-near')`));
    await expect(as(db, alice, (tx) => tx.query(`insert into public.favorites (user_id, place_id) values ($1, 'p-mid')`, [bob]))).rejects.toThrow();
    expect((await as(db, bob, (tx) => tx.query('select * from public.favorites'))).rows.length).toBe(0);
    expect((await as(db, alice, (tx) => tx.query('select * from public.favorites'))).rows.length).toBe(1);
  });

  it('photos stay hidden until approved', async () => {
    await as(db, alice, (tx) => tx.query(`insert into public.photos (place_id, storage_path) values ('p-near', 'a/1.jpg')`));
    expect((await as(db, null, (tx) => tx.query('select * from public.photos'))).rows.length).toBe(0);
    expect((await as(db, alice, (tx) => tx.query('select * from public.photos'))).rows.length).toBe(1);
    await as(db, admin, (tx) => tx.query(`update public.photos set status = 'approved'`));
    expect((await as(db, null, (tx) => tx.query('select * from public.photos'))).rows.length).toBe(1);
  });

  it('place submissions must be inside Pakistan', async () => {
    await as(db, alice, (tx) => tx.query(`insert into public.place_submissions (name, category, lat, lng) values ('New Dhaba','eat',24.86,67.03)`));
    await as(db, alice, (tx) => tx.query(`insert into public.place_submissions (name, category, lat, lng) values ('Lahore Place','eat',31.5,74.3)`));
    await expect(as(db, alice, (tx) => tx.query(`insert into public.place_submissions (name, category, lat, lng) values ('Dubai Place','eat',25.2,55.27)`))).rejects.toThrow();
  });
});

describe('price confirmation (3 agreeing users)', () => {
  beforeEach(freshState);
  const report = (user: string, amount: number, place = 'p-near') => as(db, user, (tx) => tx.query(`insert into public.price_reports (place_id, amount) values ($1, $2)`, [place, amount]));
  const placeRow = async (id = 'p-near') =>
    (await db.query<{ price_status: string; price_min: number; price_max: number; price_band: number; price_confirmations: number }>('select price_status, price_min, price_max, price_band, price_confirmations from public.places where id = $1', [id])).rows[0];

  it('two reports are not enough', async () => {
    await report(alice, 900);
    await report(bob, 1000);
    expect((await placeRow()).price_status).toBe('estimated');
  });

  it('three agreeing reports confirm a rounded range and band', async () => {
    await report(alice, 900);
    await report(bob, 1000);
    await report(carol, 1100);
    const row = await placeRow();
    expect(row.price_status).toBe('confirmed');
    expect(row.price_confirmations).toBe(3);
    expect(row.price_min).toBe(950);
    expect(row.price_max).toBe(1050);
    expect(row.price_band).toBe(2);
    expect(summarizeReports([900, 1000, 1100])).toMatchObject({ confirmed: true, min: 950, max: 1050, agreeing: 3 });
  });

  it('wild outliers do not count as agreement', async () => {
    await report(alice, 900);
    await report(bob, 20000);
    await report(carol, 100);
    expect((await placeRow()).price_status).toBe('estimated');
  });

  it('admin-locked prices are never changed by users', async () => {
    await db.query(`update public.places set price_locked = true, price_min = 500, price_max = 700 where id = 'p-near'`);
    await report(alice, 3000);
    await report(bob, 3000);
    await report(carol, 3000);
    const row = await placeRow();
    expect(row.price_min).toBe(500);
    expect(row.price_status).toBe('estimated');
  });

  it('matches the app summary for many random report sets', async () => {
    const users: string[] = [];
    for (let i = 0; i < 6; i++) users.push(await createUser(db, `u${i}@example.com`));
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let round = 0; round < 25; round++) {
      const id = `rand-${round}`;
      await seedPlaces(db, [{ id, name: `Random ${round}`, lat: 24.86, lng: 67.03, price_band: 2 }]);
      const n = 1 + Math.floor(rand() * 6);
      const amounts = Array.from({ length: n }, () => 100 + Math.round(rand() * 3000));
      for (let i = 0; i < n; i++) await report(users[i], amounts[i], id);
      const expected = summarizeReports(amounts);
      const row = await placeRow(id);
      expect(row.price_status, `round ${round} ${amounts}`).toBe(expected.confirmed ? 'confirmed' : 'estimated');
      if (expected.confirmed) {
        expect(row.price_min, `round ${round} ${amounts}`).toBe(expected.min);
        expect(row.price_max, `round ${round} ${amounts}`).toBe(expected.max);
      }
    }
  });
});

describe('reviews keep the place rating up to date', () => {
  beforeEach(freshState);
  const rating = async () => (await db.query<{ rating_avg: string | null; rating_count: number }>(`select rating_avg, rating_count from public.places where id = 'p-near'`)).rows[0];

  it('averages, updates on edit, and drops deleted and hidden reviews', async () => {
    await as(db, alice, (tx) => tx.query(`insert into public.reviews (place_id, rating) values ('p-near', 5)`));
    await as(db, bob, (tx) => tx.query(`insert into public.reviews (place_id, rating, comment) values ('p-near', 2, 'Too salty')`));
    expect(await rating()).toEqual({ rating_avg: '3.50', rating_count: 2 });
    await as(db, bob, (tx) => tx.query(`update public.reviews set rating = 4 where user_id = $1`, [bob]));
    expect(await rating()).toEqual({ rating_avg: '4.50', rating_count: 2 });
    await as(db, admin, (tx) => tx.query(`update public.reviews set is_hidden = true where user_id = $1`, [bob]));
    expect(await rating()).toEqual({ rating_avg: '5.00', rating_count: 1 });
    await as(db, alice, (tx) => tx.query(`delete from public.reviews where user_id = $1`, [alice]));
    expect(await rating()).toEqual({ rating_avg: null, rating_count: 0 });
  });

  it('rejects out-of-range ratings and second reviews', async () => {
    await expect(as(db, alice, (tx) => tx.query(`insert into public.reviews (place_id, rating) values ('p-near', 6)`))).rejects.toThrow();
    await as(db, alice, (tx) => tx.query(`insert into public.reviews (place_id, rating) values ('p-near', 4)`));
    await expect(as(db, alice, (tx) => tx.query(`insert into public.reviews (place_id, rating) values ('p-near', 3)`))).rejects.toThrow();
  });

  it('users cannot un-hide their own hidden review', async () => {
    await as(db, alice, (tx) => tx.query(`insert into public.reviews (place_id, rating) values ('p-near', 1)`));
    await as(db, admin, (tx) => tx.query(`update public.reviews set is_hidden = true`));
    await expect(as(db, alice, (tx) => tx.query(`update public.reviews set is_hidden = false where user_id = $1`, [alice]))).rejects.toThrow(/moderate/);
    await expect(as(db, alice, (tx) => tx.query(`update public.reviews set place_id = 'p-mid' where user_id = $1`, [alice]))).rejects.toThrow(/moderate/);
    // A hidden review is frozen for its author.
    await expect(as(db, alice, (tx) => tx.query(`update public.reviews set comment = 'Edited' where user_id = $1`, [alice]))).rejects.toThrow();
    const { rows } = await db.query<{ comment: string | null; is_hidden: boolean }>('select comment, is_hidden from public.reviews');
    expect(rows[0]).toEqual({ comment: null, is_hidden: true });
  });

  it('authors can edit their visible review', async () => {
    await as(db, bob, (tx) => tx.query(`insert into public.reviews (place_id, rating) values ('p-mid', 3)`));
    await as(db, bob, (tx) => tx.query(`update public.reviews set comment = 'Good kebabs', rating = 4 where user_id = $1`, [bob]));
    const { rows } = await db.query<{ comment: string; rating: number }>('select comment, rating from public.reviews where user_id = $1', [bob]);
    expect(rows[0]).toEqual({ comment: 'Good kebabs', rating: 4 });
    expect((await as(db, alice, (tx) => tx.query(`update public.reviews set comment = 'vandal' where user_id = $1`, [bob]))).affectedRows ?? 0).toBe(0);
  });
});

describe('import_places', () => {
  beforeEach(freshState);
  const row = (over: Record<string, unknown> = {}) => ({ id: 'osm:node/1', name: 'New Place', category: 'eat', kind: 'restaurant', lat: 24.86, lng: 67.03, price_band: 2, price_status: 'estimated', ...over });

  it('inserts new places and refreshes OSM fields on re-import', async () => {
    await db.query('select public.import_places($1::jsonb)', [JSON.stringify([row()])]);
    await db.query('select public.import_places($1::jsonb)', [JSON.stringify([row({ name: 'Renamed Place', opening_hours: 'Mo-Su 10:00-22:00' })])]);
    const { rows } = await db.query<{ name: string; opening_hours: string }>(`select name, opening_hours from public.places where id = 'osm:node/1'`);
    expect(rows[0]).toEqual({ name: 'Renamed Place', opening_hours: 'Mo-Su 10:00-22:00' });
  });

  it('never overwrites confirmed prices, uploaded photos or ratings', async () => {
    await db.query(`update public.places set price_status = 'confirmed', price_band = 1, price_min = 700, price_max = 900, photo_url = 'https://x/y.jpg', rating_count = 4, rating_avg = 4.5 where id = 'p-near'`);
    await db.query('select public.import_places($1::jsonb)', [JSON.stringify([row({ id: 'p-near', name: 'Saddar Biryani Corner', price_band: 3, photo_url: 'https://commons/z.jpg' })])]);
    const { rows } = await db.query<Record<string, unknown>>(`select price_status, price_band, price_min, photo_url, rating_count from public.places where id = 'p-near'`);
    expect(rows[0]).toEqual({ price_status: 'confirmed', price_band: 1, price_min: 700, photo_url: 'https://x/y.jpg', rating_count: 4 });
  });

  it('can be run with the service role key (as the import script does)', async () => {
    const { rows } = await db.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      return tx.query<{ n: number }>('select public.import_places($1::jsonb) as n', [JSON.stringify([row({ id: 'svc-1' })])]);
    });
    expect(rows[0].n).toBe(1);
  });

  it('skips incomplete rows and cannot be called by app users', async () => {
    const { rows } = await db.query<{ n: number }>('select public.import_places($1::jsonb) as n', [JSON.stringify([row({ id: 'a' }), { id: 'b', name: null, lat: 1, lng: 1 }])]);
    expect(rows[0].n).toBe(1);
    await expect(as(db, alice, (tx) => tx.query('select public.import_places($1::jsonb)', [JSON.stringify([row({ id: 'c' })])]))).rejects.toThrow();
  });
});

describe('admin_dashboard', () => {
  beforeAll(freshState);
  afterAll(() => db.close());

  it('is admin-only and reports activity', async () => {
    for (const q of ['biryani', 'Biryani', 'beach']) {
      await as(db, null, (tx) => tx.query(`insert into public.activity_events (type, device_id, query) values ('search','dev1',$1)`, [q]));
    }
    await as(db, alice, (tx) => tx.query(`insert into public.activity_events (type, device_id, place_id) values ('navigate','dev2','p-near')`));
    await expect(as(db, alice, (tx) => tx.query('select public.admin_dashboard(7)'))).rejects.toThrow(/admin only/);
    const { rows } = await as(db, admin, (tx) => tx.query<{ d: any }>('select public.admin_dashboard(7) as d'));
    const d = rows[0].d;
    expect(d.searches).toBe(3);
    expect(d.navigations).toBe(1);
    expect(d.devices).toBe(2);
    expect(d.users).toBe(1);
    expect(d.top_searches[0]).toEqual({ query: 'biryani', count: 2 });
    expect(d.top_places[0]).toMatchObject({ place_id: 'p-near', name: 'Saddar Biryani Corner', count: 1 });
    expect(d.places).toBe(8);
  });
});
