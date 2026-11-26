import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

// The storage migration needs Supabase's storage schema, so it is tested separately.
export const MIGRATIONS = ['20261027000000_init.sql', '20261028000000_multicity.sql', '20261029000000_search_by_city.sql', '20261102000000_cities.sql', '20261103000000_google_places.sql', '20261124000000_nearby_50km.sql', '20261126000000_security_hardening.sql'];
const migrationPath = (f: string) => fileURLToPath(new URL(`../supabase/migrations/${f}`, import.meta.url));

export async function runMigration(db: PGlite, file: string) {
  await db.exec(readFileSync(migrationPath(file), 'utf8'));
}

/**
 * Minimal stand-ins for what Supabase provides (auth schema, auth.uid(), API roles) so the real
 * migration runs unchanged inside an in-memory Postgres.
 */
const SUPABASE_STUBS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
-- Supabase gives the API roles full table privileges by default, so row level security is the
-- only thing protecting data. Mirror that here so the tests exercise the policies, not grants.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
`;

/** A new in-memory database with the given migrations applied (all of them by default). */
export async function freshDb(migrations: string[] = MIGRATIONS): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pg_trgm } });
  await db.exec(SUPABASE_STUBS);
  for (const m of migrations) await runMigration(db, m);
  return db;
}

export async function createUser(db: PGlite, email: string, admin = false): Promise<string> {
  const { rows } = await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [email]);
  if (admin) await db.query('update public.profiles set is_admin = true where id = $1', [rows[0].id]);
  return rows[0].id;
}

/** Runs `fn` as an API caller: anon when userId is null, otherwise that signed-in user. RLS applies. */
export async function as<T>(db: PGlite, userId: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? '']);
    return fn(tx);
  });
}

export interface SeedPlace {
  id: string;
  name: string;
  category?: string;
  kind?: string;
  lat: number;
  lng: number;
  price_band?: number | null;
  price_status?: string;
  free?: boolean;
  cuisine?: string | null;
  is_hidden?: boolean;
}

export async function seedPlaces(db: PGlite, places: SeedPlace[]) {
  for (const p of places) {
    await db.query(
      `insert into public.places (id, name, category, kind, lat, lng, price_band, price_status, free, cuisine, is_hidden)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [p.id, p.name, p.category ?? 'eat', p.kind ?? 'restaurant', p.lat, p.lng, p.price_band ?? null, p.price_status ?? 'estimated', p.free ?? false, p.cuisine ?? null, p.is_hidden ?? false]
    );
  }
}
