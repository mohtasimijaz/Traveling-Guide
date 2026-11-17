/**
 * Imports every listable place in a city or region from OpenStreetMap into Supabase.
 *
 *   npm run import -- --add-city "Lahore"      add a new city to the app and import its places
 *   npm run import -- --add-city "Kotri" --region hyderabad   add it to an existing region instead (not twin)
 *   npm run import -- --city lahore            refresh one listed city
 *   npm run import -- --region twin            refresh a listed region (karachi, twin, …)
 *   add --dry-run to any of these              fetch + summarise, write places-<id>.json, no database writes
 *   add --from-file                            upsert places-<id>.json from a dry run (no fetching)
 *
 * The list of cities is read from the database (needs backend/.env), so a city added here appears in
 * every app at its next start, with no app update. Safe to re-run: confirmed prices, admin edits,
 * admin-locked cities, ratings and photos are kept (see import_places()).
 */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseCatalog } from '../../app/src/lib/catalogRows';
import { dedupePlaces } from '../../app/src/lib/filters';
import { fetchJson } from '../../app/src/lib/http';
import { buildBboxQuery, parseOverpass } from '../../app/src/lib/osm';
import { photonSearchUrl } from '../../app/src/lib/photon';
import { BUILT_IN_CATALOG, getCatalog, setCatalog, type BBox, type Catalog } from '../../app/src/lib/regions';
import { placeToImportRow } from '../../app/src/lib/rows';
import type { LatLng, Place } from '../../app/src/lib/types';
import {
  areasFromPlaces,
  attachPhotos,
  buildAreaLookup,
  chunk,
  cityFromNominatim,
  defaultCollections,
  FAMOUS_PLACES,
  famousFromPhoton,
  nominatimCityUrl,
  parseSuburbs,
  parseWikidataImages,
  suburbQuery,
  summarize,
  tileGrid,
  tiles,
  usableSuburbs,
  wikidataBatchUrl,
  type NewCity,
} from '../src/importLib';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const PHOTON = 'https://photon.komoot.io';
const UA = { 'User-Agent': 'TravellingGuideImporter/1.2' };
const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dryRun = args.includes('--dry-run');
const fromFile = args.includes('--from-file');
const addCityName = flag('--add-city');
const cityArg = flag('--city');
const regionArg = flag('--region');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function db(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

function requireDb(): SupabaseClient {
  const sb = db();
  if (!sb) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env (see .env.example)');
  return sb;
}

/** The current city list from the database; the built-in one when there is no database access (dry runs). */
async function loadCatalog(): Promise<Catalog> {
  const sb = db();
  if (!sb) return BUILT_IN_CATALOG;
  const [regions, cities] = await Promise.all([sb.from('regions').select('*'), sb.from('cities').select('*')]);
  if (regions.error || cities.error) {
    console.warn(`  Couldn't read the cities list (${(regions.error ?? cities.error)!.message}). Run the 20261102000000_cities.sql migration first.`);
    return BUILT_IN_CATALOG;
  }
  return parseCatalog(regions.data, cities.data) ?? BUILT_IN_CATALOG;
}

async function overpass(query: string): Promise<unknown> {
  let last: unknown;
  for (const url of OVERPASS) {
    try {
      return await fetchJson(url, {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...UA },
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

interface Target {
  /** File and log name. */
  id: string;
  name: string;
  box: BBox;
  /** Famous-place list key (twin, karachi, …). */
  famousKey: string;
  /** The Islamabad sector rule only applies in the twin cities. */
  twin: boolean;
  /** Set when a new city is being added. */
  newCity?: NewCity & { regionId: string; newRegion: boolean };
}

async function resolveTarget(): Promise<Target> {
  const catalog = getCatalog();
  if (addCityName) {
    console.log(`Looking up "${addCityName}" on the map…`);
    const found = cityFromNominatim(await fetchJson(nominatimCityUrl(addCityName), { retries: 1, headers: UA }), addCityName);
    if (!found) throw new Error(`Couldn't find a town or city called "${addCityName}" in Pakistan. Check the spelling.`);
    if (catalog.cities.some((c) => c.id === found.id)) throw new Error(`${found.name} is already listed. Refresh it with: npm run import -- --city ${found.id}`);
    const regionId = regionArg ?? found.id;
    const newRegion = !catalog.regions.some((r) => r.id === regionId);
    if (regionArg && newRegion) throw new Error(`Unknown region "${regionArg}". Listed regions: ${catalog.regions.map((r) => r.id).join(', ')}`);
    // The Islamabad/Rawalpindi border rule labels everything there as one of those two cities.
    if (regionId === 'twin') throw new Error('Islamabad & Rawalpindi can only hold those two cities. Add the town as its own city instead (leave out --region).');
    const newCity = { ...found, regionId, newRegion };
    console.log(`  ${found.name} (${found.nameUr}) → id "${found.id}", region "${regionId}"${newRegion ? ' (new)' : ''}`);
    // Add it to the in-memory list now, so places are labelled with the new city as they are read.
    const regions = newRegion
      ? [...catalog.regions, { id: regionId, name: found.name, nameUr: found.nameUr, bbox: found.bbox, cities: [found.id], areas: [], collections: [] }]
      : catalog.regions.map((r) => (r.id === regionId ? { ...r, cities: [...r.cities, found.id] } : r));
    setCatalog({ regions, cities: [...catalog.cities, { id: found.id, name: found.name, nameUr: found.nameUr, regionId, center: found.center, bbox: found.bbox }] });
    return { id: found.id, name: found.name, box: found.bbox, famousKey: found.id, twin: regionId === 'twin', newCity };
  }
  if (cityArg) {
    const c = catalog.cities.find((x) => x.id === cityArg);
    if (!c) throw new Error(`Unknown city "${cityArg}". Listed cities: ${catalog.cities.map((x) => x.id).join(', ')}. Add a new one with --add-city "Name".`);
    return { id: c.id, name: c.name, box: c.bbox, famousKey: c.regionId === 'twin' ? 'twin' : c.id, twin: c.regionId === 'twin' };
  }
  const id = regionArg ?? 'karachi';
  const r = catalog.regions.find((x) => x.id === id);
  if (!r) throw new Error(`Unknown region "${id}". Listed regions: ${catalog.regions.map((x) => x.id).join(', ')}`);
  return { id: r.id, name: r.name, box: r.bbox, famousKey: r.id, twin: r.id === 'twin' };
}

/** Looks up famous places by name so a gap in the bulk download never hides a landmark. */
async function famousPlaces(target: Target, known: Set<string>, areaLookup: (p: LatLng) => string): Promise<Place[]> {
  const out: Place[] = [];
  const box = target.box;
  const center = { lat: (box.south + box.north) / 2, lng: (box.west + box.east) / 2 };
  for (const spec of FAMOUS_PLACES[target.famousKey] ?? []) {
    try {
      const hit = famousFromPhoton(await fetchJson(photonSearchUrl(PHOTON, spec.query, center, 5, box), { retries: 1, headers: UA }), spec);
      if (hit && known.has(hit.id)) {
        console.log(`    = ${spec.query} already listed`);
      } else if (hit) {
        // Same neighbourhood names as the bulk download, so famous places group with their neighbours.
        const area = areaLookup(hit) || hit.area;
        out.push({ ...hit, area });
        known.add(hit.id);
        console.log(`    + ${spec.query} → ${hit.name} (${area}, ${hit.city})`);
      } else {
        console.log(`    ? ${spec.query} not found`);
      }
    } catch (e) {
      console.warn(`    ${spec.query} lookup failed: ${(e as Error).message}`);
    }
    await sleep(1100); // Photon asks for at most one request a second.
  }
  return out;
}

async function fetchPlaces(target: Target): Promise<Place[]> {
  const box = target.box;
  console.log(`1/5 Loading ${target.name} neighbourhood names…`);
  const suburbs = usableSuburbs(parseSuburbs(await overpass(suburbQuery(box))));
  console.log(`    ${suburbs.length} neighbourhoods`);
  const areaLookup = buildAreaLookup(suburbs, target.twin ? 3000 : 2500, target.twin ? 800 : 0);

  const [rows, cols] = tileGrid(box);
  console.log(`2/5 Loading places (${rows * cols} tiles)…`);
  let places: Place[] = [];
  for (const [i, tile] of tiles(box, rows, cols).entries()) {
    const json = await overpass(buildBboxQuery(tile));
    const batch = parseOverpass(json, areaLookup);
    console.log(`    tile ${i + 1}/${rows * cols}: ${batch.length} places`);
    places.push(...batch);
    await sleep(2000); // Be polite to the free Overpass servers.
  }
  places = dedupePlaces(places);
  // A new city's box can reach into a listed neighbour; keep only places labelled with the new city.
  if (target.newCity) places = places.filter((p) => p.city === target.newCity!.id);

  console.log('3/5 Checking famous places…');
  places.push(...(await famousPlaces(target, new Set(places.map((p) => p.id)), areaLookup)));

  console.log('4/5 Finding Wikimedia photos for landmarks…');
  const ids = [...new Set(places.map((p) => p.wikidata).filter((x): x is string => !!x))];
  const images = new Map<string, string>();
  for (const group of chunk(ids, 50)) {
    try {
      for (const [k, v] of parseWikidataImages(await fetchJson(wikidataBatchUrl(group), { retries: 2, headers: UA }))) images.set(k, v);
    } catch (e) {
      console.warn(`    Wikidata batch failed: ${(e as Error).message}`);
    }
  }
  console.log(`    ${attachPhotos(places, images)} photos attached`);
  return places;
}

/** Writes the new city (and its region) to the cities list, so every app picks it up at next start. */
async function saveCity(sb: SupabaseClient, c: NonNullable<Target['newCity']>, places: Place[]) {
  const areas = areasFromPlaces(places);
  if (c.newRegion) {
    const { error } = await sb.from('regions').upsert({ id: c.regionId, name: c.name, name_ur: c.nameUr, collections: defaultCollections(c.name, c.nameUr), sort: 100 });
    if (error) throw new Error(`Couldn't add the region: ${error.message}`);
  }
  const { error } = await sb.from('cities').upsert({
    id: c.id,
    region_id: c.regionId,
    name: c.name,
    name_ur: c.nameUr,
    aliases: [c.name.toLowerCase().replace(/[^a-z -]/g, '')].filter(Boolean),
    // "Gulberg, Lahore" in search results, so even Karachi Guide 1.0 finds the city by name.
    label_with_city: true,
    center_lat: c.center.lat,
    center_lng: c.center.lng,
    ...c.bbox,
    areas,
    sort: 100,
  });
  if (error) throw new Error(`Couldn't add the city: ${error.message}`);
  console.log(`    ${c.name} added to the cities list with ${areas.length} areas.`);
}

async function main() {
  setCatalog(await loadCatalog());
  const target = await resolveTarget();
  const file = target.id === 'karachi' ? 'places.json' : `places-${target.id}.json`;

  // --from-file reuses the file written by a dry run, so a busy OpenStreetMap server doesn't stop
  // the database load.
  const places: Place[] = fromFile ? JSON.parse(readFileSync(file, 'utf8')) : await fetchPlaces(target);
  if (fromFile) console.log(`Loaded ${places.length} places from ${file}`);
  if (!Array.isArray(places) || !places.length) throw new Error('No places to import');

  const s = summarize(places);
  console.log(`\nSummary: ${s.total} places`, s.byCategory);
  const byCity: Record<string, number> = {};
  for (const p of places) byCity[p.city ?? 'none'] = (byCity[p.city ?? 'none'] ?? 0) + 1;
  console.log('  by city:', byCity, `  to check by hand: ${places.filter((p) => p.cityReview).length}`);
  console.log(`  with opening hours: ${s.withHours}, phone: ${s.withPhone}, photo: ${s.withPhoto}`);
  console.log('  busiest areas:', s.byArea.slice(0, 15).map(([a, n]) => `${a} ${n}`).join(', '));
  if (target.newCity) console.log('  area list for the app:', areasFromPlaces(places).map((a) => a.name).join(', '));

  if (dryRun) {
    writeFileSync(file, JSON.stringify(places, null, 1));
    console.log(`\nDry run: wrote ${file}, no database changes.`);
    return;
  }

  const sb = requireDb();
  if (target.newCity) {
    console.log('5/5 Adding the city and saving places to Supabase…');
    await saveCity(sb, target.newCity, places);
  } else {
    console.log('5/5 Saving to Supabase…');
  }
  let saved = 0;
  for (const group of chunk(places.map(placeToImportRow), 500)) {
    const { data, error } = await sb.rpc('import_places', { p_rows: group });
    if (error) throw new Error(`Import failed after ${saved} rows: ${error.message}`);
    saved += Number(data ?? group.length);
    process.stdout.write(`\r    ${saved}/${places.length}`);
  }
  console.log('\nDone.');
  if (target.newCity) console.log(`${target.newCity.name} now appears in the app the next time people open it.`);
}

main().catch((e) => {
  console.error('\nImport failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
