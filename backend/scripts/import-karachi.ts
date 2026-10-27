/**
 * Imports every listable Karachi place from OpenStreetMap into Supabase.
 *
 *   npm run import:dry        fetch + summarise, write places.json, no database writes
 *   npm run import:karachi    fetch + upsert into Supabase (needs backend/.env)
 *   npm run import:karachi -- --from-file   upsert the places.json from a dry run (no fetching)
 *
 * Safe to re-run: confirmed prices, admin edits, ratings and photos are kept (see import_places()).
 */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { fetchJson } from '../../app/src/lib/http';
import { KARACHI_BBOX } from '../../app/src/lib/karachi';
import { buildBboxQuery, parseOverpass } from '../../app/src/lib/osm';
import { placeToImportRow } from '../../app/src/lib/rows';
import type { Place } from '../../app/src/lib/types';
import { dedupePlaces } from '../../app/src/lib/filters';
import { attachPhotos, buildAreaLookup, chunk, parseSuburbs, parseWikidataImages, suburbQuery, summarize, tiles, wikidataBatchUrl } from '../src/importLib';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const dryRun = process.argv.includes('--dry-run');
const fromFile = process.argv.includes('--from-file');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function overpass(query: string): Promise<unknown> {
  let last: unknown;
  for (const url of OVERPASS) {
    try {
      return await fetchJson(url, {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'KarachiGuideImporter/1.0' },
        timeoutMs: 200000,
        retries: 2,
      });
    } catch (e) {
      last = e;
      console.warn(`  ${url} failed: ${(e as Error).message}; trying next mirror`);
    }
  }
  throw last;
}

async function fetchPlaces(): Promise<Place[]> {
  console.log('1/4 Loading Karachi neighbourhood names…');
  const suburbs = parseSuburbs(await overpass(suburbQuery(KARACHI_BBOX)));
  console.log(`    ${suburbs.length} neighbourhoods`);
  const areaLookup = buildAreaLookup(suburbs);

  console.log('2/4 Loading places (4 tiles)…');
  let places: Place[] = [];
  for (const [i, tile] of tiles(KARACHI_BBOX, 2, 2).entries()) {
    const json = await overpass(buildBboxQuery(tile));
    const batch = parseOverpass(json, areaLookup);
    console.log(`    tile ${i + 1}/4: ${batch.length} places`);
    places.push(...batch);
    await sleep(2000); // Be polite to the free Overpass servers.
  }
  places = dedupePlaces(places);

  console.log('3/4 Finding Wikimedia photos for landmarks…');
  const ids = [...new Set(places.map((p) => p.wikidata).filter((x): x is string => !!x))];
  const images = new Map<string, string>();
  for (const group of chunk(ids, 50)) {
    try {
      for (const [k, v] of parseWikidataImages(await fetchJson(wikidataBatchUrl(group), { retries: 2, headers: { 'User-Agent': 'KarachiGuideImporter/1.0' } }))) images.set(k, v);
    } catch (e) {
      console.warn(`    Wikidata batch failed: ${(e as Error).message}`);
    }
  }
  console.log(`    ${attachPhotos(places, images)} photos attached`);
  return places;
}

async function main() {
  // --from-file reuses the places.json written by a dry run, so a busy OpenStreetMap server
  // doesn't stop the database load.
  const places: Place[] = fromFile ? JSON.parse(readFileSync('places.json', 'utf8')) : await fetchPlaces();
  if (fromFile) console.log(`Loaded ${places.length} places from places.json`);
  if (!Array.isArray(places) || !places.length) throw new Error('No places to import');

  const s = summarize(places);
  console.log(`\nSummary: ${s.total} places`, s.byCategory);
  console.log(`  with opening hours: ${s.withHours}, phone: ${s.withPhone}, photo: ${s.withPhoto}`);
  console.log('  busiest areas:', s.byArea.slice(0, 15).map(([a, n]) => `${a} ${n}`).join(', '));
  console.log('  thinnest areas:', s.byArea.slice(-10).map(([a, n]) => `${a} ${n}`).join(', '));

  if (dryRun) {
    writeFileSync('places.json', JSON.stringify(places, null, 1));
    console.log('\nDry run: wrote places.json, no database changes.');
    return;
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env (see .env.example)');
  const sb = createClient(url, key, { auth: { persistSession: false } });

  console.log('4/4 Saving to Supabase…');
  let saved = 0;
  for (const group of chunk(places.map(placeToImportRow), 500)) {
    const { data, error } = await sb.rpc('import_places', { p_rows: group });
    if (error) throw new Error(`Import failed after ${saved} rows: ${error.message}`);
    saved += Number(data ?? group.length);
    process.stdout.write(`\r    ${saved}/${places.length}`);
  }
  console.log('\nDone.');
}

main().catch((e) => {
  console.error('\nImport failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
