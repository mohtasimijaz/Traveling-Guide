// Attacks on the database rules from the 26 Nov 2026 security audit, run as an anonymous visitor,
// an ordinary signed-in user and an admin against the real migrations in an in-memory Postgres.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { MIGRATIONS, as, createUser, freshDb, runMigration, seedPlaces } from './pg';

let db: PGlite;
let alice: string;
let bob: string;
let carol: string;
let admin: string;

async function setup() {
  db = await freshDb();
  alice = await createUser(db, 'alice.khan@example.com');
  bob = await createUser(db, 'bob@example.com');
  carol = await createUser(db, 'carol@example.com');
  admin = await createUser(db, 'boss@example.com', true);
  await seedPlaces(db, [
    { id: 'p1', name: 'Saddar Biryani', lat: 24.86, lng: 67.03, price_band: 1 },
    { id: 'p2', name: 'Burns Road Grill', lat: 24.87, lng: 67.03, price_band: 2 },
  ]);
}

afterEach(async () => {
  if (db && !db.closed) await db.close();
});

describe('price confirmation needs three different people', () => {
  beforeEach(setup);
  const reportOn = (user: string, amount: number, daysAgo: number) =>
    as(db, user, (tx) =>
      tx.query(`insert into public.price_reports (place_id, amount, created_at) values ('p1', $1, now() - make_interval(days => $2))`, [amount, daysAgo])
    );
  const status = async () => (await db.query<{ price_status: string; price_confirmations: number }>(`select price_status, price_confirmations from public.places where id = 'p1'`)).rows[0];

  it('one person reporting on three different days cannot confirm a price alone', async () => {
    await reportOn(alice, 5000, 2);
    await reportOn(alice, 5000, 1);
    await reportOn(alice, 5000, 0);
    expect((await status()).price_status).toBe('estimated');
  });

  it('three people agreeing still confirm it, each counted once', async () => {
    await reportOn(alice, 900, 2);
    await reportOn(alice, 950, 0);
    await reportOn(bob, 1000, 0);
    await reportOn(carol, 1100, 0);
    expect(await status()).toEqual({ price_status: 'confirmed', price_confirmations: 3 });
  });
});

describe('profiles do not leak emails or who the admins are', () => {
  beforeEach(setup);

  it('nobody can read the admin flag through the API, signed in or not', async () => {
    await expect(as(db, null, (tx) => tx.query('select is_admin from public.profiles'))).rejects.toThrow(/permission denied/);
    await expect(as(db, alice, (tx) => tx.query('select is_admin from public.profiles'))).rejects.toThrow(/permission denied/);
    await expect(as(db, alice, (tx) => tx.query('select * from public.profiles'))).rejects.toThrow(/permission denied/);
  });

  it('review authors still show by name, and the admin check still works', async () => {
    await as(db, alice, (tx) => tx.query(`insert into public.reviews (place_id, rating) values ('p1', 5)`));
    const r = await as(db, null, (tx) => tx.query<{ display_name: string }>(`select p.display_name from public.reviews r join public.profiles p on p.id = r.user_id`));
    expect(r.rows).toEqual([{ display_name: 'Visitor' }]);
    const yes = await as(db, admin, (tx) => tx.query<{ ok: boolean }>('select public.is_admin() as ok'));
    const no = await as(db, alice, (tx) => tx.query<{ ok: boolean }>('select public.is_admin() as ok'));
    expect([yes.rows[0].ok, no.rows[0].ok]).toEqual([true, false]);
    // Admin pages keep working (they read through is_admin, not the column).
    await expect(as(db, admin, (tx) => tx.query('select public.admin_dashboard(7)'))).resolves.toBeTruthy();
  });

  it('new sign-ups are shown as "Visitor", never as the start of their email', async () => {
    const { rows } = await db.query<{ display_name: string }>('select display_name from public.profiles where id = $1', [alice]);
    expect(rows[0].display_name).toBe('Visitor');
  });

  it('existing users named after their email become "Visitor"; names set by hand are kept', async () => {
    const before = MIGRATIONS.filter((m) => m !== '20261126000000_security_hardening.sql');
    const old = await freshDb(before);
    const a = await createUser(old, 'ahmed.raza@example.com');
    const b = await createUser(old, 'sana@example.com');
    await old.query(`update public.profiles set display_name = 'Sana from Lahore' where id = $1`, [b]);
    expect((await old.query<{ display_name: string }>('select display_name from public.profiles where id = $1', [a])).rows[0].display_name).toBe('ahmed.raza');
    await runMigration(old, '20261126000000_security_hardening.sql');
    const names = await old.query<{ id: string; display_name: string }>('select id, display_name from public.profiles');
    const byId = Object.fromEntries(names.rows.map((r) => [r.id, r.display_name]));
    expect(byId[a]).toBe('Visitor');
    expect(byId[b]).toBe('Sana from Lahore');
    // Running it again changes nothing.
    await runMigration(old, '20261126000000_security_hardening.sql');
    expect((await old.query('select display_name from public.profiles where id = $1', [b])).rows[0]).toEqual({ display_name: 'Sana from Lahore' });
    await old.close();
  });

  it('only admins can look up emails for the activity page', async () => {
    const emails = await as(db, admin, (tx) => tx.query<{ id: string; email: string }>('select * from public.admin_user_emails($1)', [[alice, bob]]));
    expect(emails.rows.map((r) => r.email).sort()).toEqual(['alice.khan@example.com', 'bob@example.com']);
    await expect(as(db, alice, (tx) => tx.query('select * from public.admin_user_emails($1)', [[bob]]))).rejects.toThrow(/admin only|permission denied/);
    await expect(as(db, null, (tx) => tx.query('select * from public.admin_user_emails($1)', [[bob]]))).rejects.toThrow(/admin only|permission denied/);
  });
});

describe('one account cannot flood the review queue', () => {
  beforeEach(setup);

  it('photos: 30 a day per person; others and admins are unaffected', async () => {
    const add = (user: string, i: number) => as(db, user, (tx) => tx.query(`insert into public.photos (place_id, storage_path) values ('p1', $1)`, [`${user}/${i}.jpg`]));
    for (let i = 0; i < 30; i++) await add(alice, i);
    await expect(add(alice, 30)).rejects.toThrow(/daily limit/);
    await expect(add(bob, 0)).resolves.toBeTruthy();
    for (let i = 0; i < 31; i++) await add(admin, i);
    // Yesterday's uploads no longer count.
    await db.query(`update public.photos set created_at = now() - interval '25 hours' where user_id = $1`, [alice]);
    await expect(add(alice, 99)).resolves.toBeTruthy();
  });

  it('problem reports and new-place submissions are limited too', async () => {
    const feedback = () => as(db, alice, (tx) => tx.query(`insert into public.place_feedback (place_id, kind) values ('p1', 'closed')`));
    for (let i = 0; i < 30; i++) await feedback();
    await expect(feedback()).rejects.toThrow(/daily limit/);
    const submit = (i: number) => as(db, bob, (tx) => tx.query(`insert into public.place_submissions (name, category, lat, lng) values ($1, 'eat', 24.86, 67.03)`, [`Place ${i}`]));
    for (let i = 0; i < 20; i++) await submit(i);
    await expect(submit(20)).rejects.toThrow(/daily limit/);
  });

  it('a script cannot flood activity tracking from one device', async () => {
    const send = (device: string, n: number) =>
      as(db, null, (tx) => tx.query(`insert into public.activity_events (type, device_id) select 'app_open', $1 from generate_series(1, $2)`, [device, n]));
    await send('dev-a', 300);
    await expect(send('dev-a', 1)).rejects.toThrow(/too many events/);
    await expect(send('dev-b', 25)).resolves.toBeTruthy();
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.activity_events where device_id = 'dev-a'`);
    expect(rows[0].n).toBe(300);
  });

  it('the limits cannot be switched off from the app', async () => {
    await expect(as(db, alice, (tx) => tx.query('drop trigger photos_daily_limit on public.photos'))).rejects.toThrow();
    await expect(as(db, alice, (tx) => tx.query('select public.activity_rate_limit()'))).rejects.toThrow();
  });
});

describe('photo storage', () => {
  // Minimal stand-in for Supabase's storage schema, so both storage migrations run for real.
  const STORAGE = `
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid());
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
    $$;
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select, insert, delete on storage.objects to anon, authenticated;
  `;
  beforeEach(async () => {
    await setup();
    await db.exec(STORAGE);
    await runMigration(db, '20261027000100_storage.sql');
    await runMigration(db, '20261126000100_storage_privacy.sql');
    // Running both again is safe.
    await runMigration(db, '20261126000100_storage_privacy.sql');
  });
  const upload = (user: string, path: string) => as(db, user, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ('place-photos', $1)`, [path]));
  const list = (user: string | null) => as(db, user, (tx) => tx.query<{ name: string }>(`select name from storage.objects where bucket_id = 'place-photos' order by name`));

  it('users upload only into their own folder', async () => {
    await upload(alice, `${alice}/a.jpg`);
    await expect(upload(alice, `${bob}/fake.jpg`)).rejects.toThrow();
    await expect(as(db, null, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ('place-photos', 'x/y.jpg')`))).rejects.toThrow();
  });

  it('nobody can list other people\'s photos or user ids; admins can review them all', async () => {
    await upload(alice, `${alice}/a.jpg`);
    await upload(bob, `${bob}/b.jpg`);
    expect((await list(null)).rows).toEqual([]);
    expect((await list(bob)).rows.map((r) => r.name)).toEqual([`${bob}/b.jpg`]);
    expect((await list(admin)).rows.length).toBe(2);
  });
});
