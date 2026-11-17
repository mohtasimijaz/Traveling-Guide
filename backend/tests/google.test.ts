import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, createUser, freshDb, runMigration } from './pg';

let db: PGlite;
let admin: string;
let alice: string;

beforeAll(async () => {
  db = await freshDb();
  admin = await createUser(db, 'boss@example.com', true);
  alice = await createUser(db, 'alice@example.com');
});
afterAll(() => db.close());

// The Edge Function runs as the service role; tests do the same by calling as the table owner.
const take = async () => (await db.query<{ ok: boolean }>('select public.google_usage_take() as ok')).rows[0].ok;
const setGoogle = (value: object) => db.query("update app_settings set value = $1::jsonb where key = 'google'", [JSON.stringify(value)]);
const usedToday = async () => (await db.query<{ calls: number }>("select coalesce(sum(calls), 0)::int as calls from google_usage where day = (now() at time zone 'Asia/Karachi')::date")).rows[0].calls;

describe('Google daily cap', () => {
  it('starts switched on with a cap of 150', async () => {
    const { rows } = await db.query<{ value: { enabled: boolean; daily_cap: number } }>("select value from app_settings where key = 'google'");
    expect(rows[0].value).toEqual({ enabled: true, daily_cap: 150 });
  });

  it('counts each call and refuses once the cap is used up', async () => {
    await setGoogle({ enabled: true, daily_cap: 3 });
    expect([await take(), await take(), await take()]).toEqual([true, true, true]);
    expect(await take()).toBe(false);
    expect(await take()).toBe(false);
    expect(await usedToday()).toBe(3);
  });

  it('allows more as soon as the admin raises the cap', async () => {
    await setGoogle({ enabled: true, daily_cap: 4 });
    expect(await take()).toBe(true);
    expect(await take()).toBe(false);
  });

  it('refuses everything while switched off, without counting', async () => {
    const before = await usedToday();
    await setGoogle({ enabled: false, daily_cap: 1000 });
    expect(await take()).toBe(false);
    expect(await usedToday()).toBe(before);
  });

  it('treats a missing or nonsense setting as off or zero', async () => {
    await setGoogle({ enabled: true, daily_cap: 'lots' }).catch(() => {});
    await setGoogle({ enabled: true });
    expect(await take()).toBe(false);
    await db.query("delete from app_settings where key = 'google'");
    expect(await take()).toBe(false);
    await runMigration(db, '20261103000000_google_places.sql');
    expect(await take()).toBe(true);
  });

  it('is not callable from the app, so phones cannot spend or reset the allowance', async () => {
    await expect(as(db, null, (tx) => tx.query('select public.google_usage_take()'))).rejects.toThrow();
    await expect(as(db, alice, (tx) => tx.query('select public.google_usage_take()'))).rejects.toThrow();
    await as(db, alice, (tx) => tx.query('delete from google_usage'));
    expect(await usedToday()).toBeGreaterThan(0);
  });

  it('lets only admins see the usage', async () => {
    expect((await as(db, alice, (tx) => tx.query('select * from google_usage'))).rows).toHaveLength(0);
    expect((await as(db, admin, (tx) => tx.query('select * from google_usage'))).rows.length).toBeGreaterThan(0);
  });

  it('never overshoots when many phones ask at once', async () => {
    await db.query('delete from google_usage');
    await setGoogle({ enabled: true, daily_cap: 25 });
    const results = await Promise.all(Array.from({ length: 60 }, () => take()));
    expect(results.filter(Boolean)).toHaveLength(25);
    expect(await usedToday()).toBe(25);
  });
});
