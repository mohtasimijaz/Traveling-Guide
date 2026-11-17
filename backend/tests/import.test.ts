import { describe, expect, it } from 'vitest';
import { buildBboxQuery, parseOverpass } from '../../app/src/lib/osm';
import { placeToImportRow } from '../../app/src/lib/rows';
import {
  attachPhotos,
  buildAreaLookup,
  chunk,
  FAMOUS_PLACES,
  famousFromPhoton,
  normalizeAreaName,
  parseSuburbs,
  parseWikidataImages,
  summarize,
  tiles,
  usableSuburbs,
  wikidataBatchUrl,
  slugify,
  clampBox,
  tileGrid,
  cityFromNominatim,
  nominatimCityUrl,
  areasFromPlaces,
  defaultCollections,
} from '../src/importLib';
import { parseCatalog } from '../../app/src/lib/catalogRows';
import { KARACHI_BBOX } from '../../app/src/lib/regions';

describe('tiles', () => {
  it('covers the box exactly with no gaps or overlaps', () => {
    const t = tiles(KARACHI_BBOX, 2, 2);
    expect(t).toHaveLength(4);
    expect(Math.min(...t.map((x) => x.south))).toBeCloseTo(KARACHI_BBOX.south, 6);
    expect(Math.max(...t.map((x) => x.north))).toBeCloseTo(KARACHI_BBOX.north, 6);
    expect(Math.min(...t.map((x) => x.west))).toBeCloseTo(KARACHI_BBOX.west, 6);
    expect(Math.max(...t.map((x) => x.east))).toBeCloseTo(KARACHI_BBOX.east, 6);
    const area = t.reduce((s, x) => s + (x.north - x.south) * (x.east - x.west), 0);
    expect(area).toBeCloseTo((KARACHI_BBOX.north - KARACHI_BBOX.south) * (KARACHI_BBOX.east - KARACHI_BBOX.west), 6);
  });
});

describe('chunk', () => {
  it('splits evenly and keeps the remainder', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
    expect(() => chunk([1], 0)).toThrow();
  });
});

describe('area lookup', () => {
  const suburbs = parseSuburbs({
    elements: [
      { lat: 24.8607, lon: 67.0292, tags: { name: 'Saddar' } },
      { lat: 24.9182, lon: 67.0971, tags: { name: 'گلشن', 'name:en': 'Gulshan-e-Iqbal' } },
      { lat: 24.9, tags: { name: 'Broken' } },
      { lat: 24.8, lon: 67.0, tags: {} },
    ],
  });

  it('parses only valid named points, preferring English names', () => {
    expect(suburbs.map((s) => s.name)).toEqual(['Saddar', 'Gulshan-e-Iqbal']);
  });

  it('uses the nearest neighbourhood within 2.5 km, else the nearest known area', () => {
    const lookup = buildAreaLookup(suburbs);
    expect(lookup({ lat: 24.861, lng: 67.03 })).toBe('Saddar');
    expect(lookup({ lat: 24.92, lng: 67.1 })).toBe('Gulshan-e-Iqbal');
    // Clifton is ~5 km from both suburbs above, so it falls back to the built-in area list.
    expect(lookup({ lat: 24.8138, lng: 67.03 })).toBe('Clifton');
  });
});

describe('wikidata photos', () => {
  it('builds batch URLs and reads P18 images', () => {
    expect(wikidataBatchUrl(['Q1', 'Q2'])).toContain('ids=Q1|Q2');
    const images = parseWikidataImages({
      entities: {
        Q1: { claims: { P18: [{ mainsnak: { datavalue: { value: 'Frere Hall Karachi.jpg' } } }] } },
        Q2: { claims: {} },
        Q3: { missing: '' },
      },
    });
    expect([...images.entries()]).toEqual([['Q1', 'Frere Hall Karachi.jpg']]);
    const places = parseOverpass({ elements: [{ type: 'node', id: 9, lat: 24.85, lon: 67.03, tags: { tourism: 'attraction', name: 'Frere Hall', wikidata: 'Q1' } }] });
    expect(attachPhotos(places, images)).toBe(1);
    expect(places[0].photoUrl).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Frere_Hall_Karachi.jpg?width=1000');
    expect(places[0].photoCredit).toBe('Wikimedia Commons');
    expect(parseWikidataImages(null).size).toBe(0);
  });
});

describe('full pipeline on a realistic Overpass response', () => {
  const response = {
    elements: [
      { type: 'node', id: 1, lat: 24.856, lon: 67.014, tags: { amenity: 'restaurant', name: 'Waheed Nihari', cuisine: 'pakistani', opening_hours: 'Mo-Su 07:00-12:00' } },
      { type: 'way', id: 2, center: { lat: 24.8, lon: 67.06 }, tags: { amenity: 'restaurant', name: 'Seaside Steak House', cuisine: 'steak_house' } },
      { type: 'node', id: 3, lat: 24.87, lon: 67.06, tags: { amenity: 'fast_food', brand: 'KFC', name: 'KFC Tariq Road' } },
      { type: 'node', id: 4, lat: 24.9, lon: 67.1, tags: { tourism: 'hotel', name: 'Grand Hotel', stars: '5' } },
      { type: 'node', id: 5, lat: 24.85, lon: 67.03, tags: { amenity: 'atm', name: 'Meezan ATM' } },
      { type: 'node', id: 6, lat: 24.85, lon: 67.03, tags: { amenity: 'restaurant' } },
      { type: 'node', id: 7, tags: { amenity: 'restaurant', name: 'No location' } },
      { type: 'node', id: 8, lat: 24.85, lon: 67.03, tags: { highway: 'bus_stop', name: 'Stop' } },
      { type: 'node', id: 1, lat: 24.856, lon: 67.014, tags: { amenity: 'restaurant', name: 'Waheed Nihari' } },
    ],
  };

  it('keeps named, placed, listable places once each with sensible estimates', () => {
    const places = parseOverpass(response);
    expect(places.map((p) => p.name)).toEqual(['Waheed Nihari', 'Seaside Steak House', 'KFC Tariq Road', 'Grand Hotel', 'Meezan ATM']);
    const byName = Object.fromEntries(places.map((p) => [p.name, p]));
    expect(byName['Waheed Nihari']).toMatchObject({ category: 'eat', priceBand: 1, priceStatus: 'estimated' });
    // Steak house in DHA: pricey cuisine (3) plus pricey area (+1).
    expect(byName['Seaside Steak House']).toMatchObject({ priceBand: 4, area: 'DHA' });
    expect(byName['KFC Tariq Road'].priceBand).toBe(2);
    expect(byName['Grand Hotel']).toMatchObject({ category: 'stay', priceBand: 4 });
    expect(byName['Meezan ATM']).toMatchObject({ category: 'need', priceStatus: 'unknown' });
    expect(byName['Meezan ATM'].priceBand).toBeUndefined();
  });

  it('produces rows the database import accepts', () => {
    const rows = parseOverpass(response).map(placeToImportRow);
    for (const r of rows) {
      expect(typeof r.id).toBe('string');
      expect(['eat', 'stay', 'visit', 'need']).toContain(r.category);
      expect(['unknown', 'estimated', 'confirmed']).toContain(r.price_status);
      expect(r.price_band === null || (r.price_band >= 1 && r.price_band <= 4)).toBe(true);
    }
    const s = summarize(parseOverpass(response));
    expect(s.total).toBe(5);
    expect(s.byCategory).toEqual({ eat: 3, stay: 1, need: 1 });
    expect(s.withHours).toBe(1);
  });

  it('bbox query covers every filter and the requested box', () => {
    const q = buildBboxQuery(KARACHI_BBOX);
    expect(q).toContain(`(${KARACHI_BBOX.south},${KARACHI_BBOX.west},${KARACHI_BBOX.north},${KARACHI_BBOX.east})`);
    expect(q).toContain('out tags center;');
    expect(q.match(/nwr\[/g)?.length).toBe(7);
  });
});

describe('twin-city import helpers', () => {
  it('turns Islamabad sub-sectors into sectors and leaves other names alone', () => {
    expect(normalizeAreaName('G-9/4')).toBe('G-9');
    expect(normalizeAreaName('F-7 Markaz')).toBe('F-7');
    expect(normalizeAreaName('I 8/3')).toBe('I-8');
    expect(normalizeAreaName('e-11')).toBe('E-11');
    expect(normalizeAreaName('F-10/1')).toBe('F-10');
    expect(normalizeAreaName(' Satellite Town ')).toBe('Satellite Town');
    expect(normalizeAreaName('Gulberg Greens')).toBe('Gulberg Greens');
  });

  it('drops neighbourhood labels that are not fit to show', () => {
    const out = usableSuburbs([
      { name: 'French Colony Slum', lat: 33.72, lng: 73.06 },
      { name: 'G-9/2', lat: 33.69, lng: 73.03 },
      { name: 'Katchi Abadi 3', lat: 33.6, lng: 73.0 },
      { name: 'Saidpur', lat: 33.74, lng: 73.07 },
    ]);
    expect(out.map((s) => s.name)).toEqual(['G-9', 'Saidpur']);
  });

  it('prefers a nearby sector over a hamlet name in Islamabad', () => {
    const lookup = buildAreaLookup([{ name: 'F-7', lat: 33.7205, lng: 73.0552 }, { name: 'Jinnah Super', lat: 33.7212, lng: 73.0560 }], 3000, 800);
    expect(lookup({ lat: 33.7213, lng: 73.0561 })).toBe('F-7');
    const strict = buildAreaLookup([{ name: 'F-7', lat: 33.7205, lng: 73.0552 }, { name: 'Jinnah Super', lat: 33.7212, lng: 73.0560 }], 3000, 0);
    expect(strict({ lat: 33.7213, lng: 73.0561 })).toBe('Jinnah Super');
  });

  it('falls back to a twin-city area, never a Karachi one, far from any neighbourhood', () => {
    const lookup = buildAreaLookup([], 2500);
    expect(lookup({ lat: 33.6132, lng: 73.0562 })).toBe('Raja Bazaar');
  });

  const feature = (key: string, value: string, name: string, lng: number, lat: number, id = 1) => ({
    geometry: { coordinates: [lng, lat] },
    properties: { osm_id: id, osm_type: 'W', osm_key: key, osm_value: value, name },
  });

  it('finds famous places that are listed normally', () => {
    const p = famousFromPhoton({ features: [feature('amenity', 'place_of_worship', 'Faisal Mosque', 73.0375, 33.7295)] }, { query: 'Faisal Mosque' });
    expect(p).toMatchObject({ name: 'Faisal Mosque', category: 'need', kind: 'place_of_worship' }); // Photon results carry no Wikidata id
    const m = famousFromPhoton({ features: [feature('tourism', 'museum', 'Lok Virsa', 73.07, 33.69)] }, { query: 'Lok Virsa Museum' });
    expect(m).toMatchObject({ id: 'osm:way/1', name: 'Lok Virsa', category: 'visit', kind: 'museum', city: 'islamabad', source: 'osm' });
  });

  it('accepts markets drawn as retail areas and villages, only when asked', () => {
    const json = { features: [feature('highway', 'path', 'Saidpur to Trail 5', 73.07, 33.754, 5), feature('place', 'village', 'سیدپور', 73.0693, 33.7425, 6)] };
    expect(famousFromPhoton(json, { query: 'Saidpur' })).toBeNull();
    const v = famousFromPhoton(json, { query: 'Saidpur', name: 'Saidpur Village', accept: /^place=village$/, kind: 'historic' });
    expect(v).toMatchObject({ id: 'osm:way/6', name: 'Saidpur Village', category: 'visit', kind: 'historic', city: 'islamabad' });
    const market = famousFromPhoton({ features: [feature('landuse', 'retail', 'Jinnah Super Market', 73.0563, 33.7205, 7)] }, { query: 'Jinnah Super Market', accept: /^landuse=retail$/, kind: 'marketplace' });
    expect(market).toMatchObject({ kind: 'marketplace', area: 'F-7', city: 'islamabad' });
  });

  it('ignores famous-place matches outside our regions', () => {
    const lahore = { features: [feature('landuse', 'retail', 'Liberty Market', 74.34, 31.51)] };
    expect(famousFromPhoton(lahore, { query: 'Liberty Market', accept: /^landuse=retail$/, kind: 'marketplace' })).toBeNull();
  });

  it('has a sane famous-places list for the twin cities', () => {
    const q = FAMOUS_PLACES.twin.map((s) => s.query);
    expect(new Set(q).size).toBe(q.length);
    expect(q).toEqual(expect.arrayContaining(['Faisal Mosque', 'Pakistan Monument', 'Saidpur', 'Raja Bazaar Rawalpindi']));
    for (const s of FAMOUS_PLACES.twin) if (s.accept) expect(s.kind).toBeTruthy();
  });
});

describe('adding a new city', () => {
  it('makes a database id from a city name', () => {
    expect(slugify('Lahore')).toBe('lahore');
    expect(slugify('Dera Ghazi Khan')).toBe('dera-ghazi-khan');
    expect(slugify('  Wah Cantt. ')).toBe('wah-cantt');
    expect(slugify('Mīrpur Khās')).toBe('mirpur-khas');
  });

  it('keeps the download box to about 40 km each way around the centre', () => {
    const c = { lat: 31.52, lng: 74.36 };
    expect(clampBox({ south: 30, west: 73, north: 33, east: 76 }, c)).toEqual({ south: 31.17, west: 74.01, north: 31.87, east: 74.71 });
    expect(clampBox({ south: 31.4, west: 74.2, north: 31.6, east: 74.5 }, c)).toEqual({ south: 31.4, west: 74.2, north: 31.6, east: 74.5 });
  });

  it('splits bigger boxes into more Overpass tiles', () => {
    expect(tileGrid({ south: 31.4, west: 74.2, north: 31.6, east: 74.5 })).toEqual([2, 2]);
    expect(tileGrid({ south: 31.17, west: 74.01, north: 31.87, east: 74.71 })).toEqual([3, 3]);
  });

  it('reads a city from a map search, with its Urdu name', () => {
    const json = [
      { lat: '31.5656', lon: '74.3141', name: 'لاہور', boundingbox: ['31.2', '31.75', '74.0', '74.55'], namedetails: { name: 'لاہور', 'name:en': 'Lahore', 'name:ur': 'لاہور' } },
    ];
    expect(cityFromNominatim(json, 'lahore')).toEqual({
      id: 'lahore',
      name: 'Lahore',
      nameUr: 'لاہور',
      center: { lat: 31.5656, lng: 74.3141 },
      bbox: { south: 31.2156, west: 74.0, north: 31.75, east: 74.55 },
    });
    expect(nominatimCityUrl('Lahore')).toContain('countrycodes=pk');
  });

  it('gives a point-sized town a 15 km box and skips broken results', () => {
    const town = cityFromNominatim([{ lat: 'x' }, { lat: '33.75', lon: '72.75', name: 'Wah', boundingbox: ['33.749', '33.751', '72.749', '72.751'], namedetails: {} }], 'Wah Cantt');
    expect(town).toMatchObject({ id: 'wah', name: 'Wah', nameUr: 'Wah', bbox: { south: 33.6, north: 33.9 } });
    expect(cityFromNominatim([], 'Nowhere')).toBeNull();
    expect(cityFromNominatim({ error: 'x' }, 'Nowhere')).toBeNull();
  });

  it('builds the area list from the busiest neighbourhoods', () => {
    const p = (area: string | undefined, lat: number, lng: number, i: number) => ({ id: `${area}-${i}`, name: 'X', category: 'eat' as const, kind: 'restaurant', area, lat, lng, priceStatus: 'unknown' as const, source: 'osm' as const });
    const places = [
      ...[0, 1, 2, 3].map((i) => p('Gulberg', 31.51 + i * 0.001, 74.35, i)),
      ...[0, 1, 2].map((i) => p('Model Town', 31.48, 74.32 + i * 0.001, i)),
      p('Tiny Lane', 31.5, 74.3, 0),
      p(undefined, 31.5, 74.3, 1),
      p('گلبرگ', 31.5, 74.3, 2),
    ];
    expect(areasFromPlaces(places)).toEqual([
      { name: 'Gulberg', name_ur: 'Gulberg', lat: 31.512, lng: 74.35 },
      { name: 'Model Town', name_ur: 'Model Town', lat: 31.48, lng: 74.321 },
    ]);
    expect(areasFromPlaces(places, 1).map((a) => a.name)).toEqual(['Gulberg']);
  });

  it('gives a new city home-screen cards the app can read', () => {
    const fromDb = parseCatalog(
      [{ id: 'lahore', name: 'Lahore', collections: defaultCollections('Lahore', 'لاہور') }],
      [{ id: 'lahore', region_id: 'lahore', name: 'Lahore', center_lat: 31.5, center_lng: 74.3, south: 31.2, west: 74, north: 31.8, east: 74.6 }]
    )!;
    expect(fromDb.regions[0].collections.map((c) => c.title)).toEqual(['Food streets of Lahore', 'Landmarks and heritage', 'Parks and gardens', 'Malls and bazaars']);
    expect(fromDb.regions[0].collections[0].titleUr).toBe('لاہور کی فوڈ اسٹریٹس');
    // No areas yet: the city centre is the start point.
    expect(fromDb.regions[0].areas).toEqual([{ name: 'Lahore', nameUr: 'Lahore', lat: 31.5, lng: 74.3, city: 'lahore' }]);
  });
});
