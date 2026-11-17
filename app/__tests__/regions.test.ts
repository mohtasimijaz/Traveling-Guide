import { applyFilters, sortPlaces } from '@/lib/filters';
import { haversineM } from '@/lib/geo';
import { ISLAMABAD_BOUNDARY } from '@/lib/islamabadBoundary';
import { isTravellerHostel, osmToPlace } from '@/lib/osm';
import { photonSearchUrl, photonToPlaces } from '@/lib/photon';
import {
  cityFor,
  cityName,
  defaultArea,
  getCatalog,
  findArea,
  inIslamabadBoundary,
  KARACHI_AREAS,
  localAreaName,
  nearestArea,
  regionFor,
  regionName,
  TWIN_AREAS,
} from '@/lib/regions';
import { placeToImportRow, rowToPlace } from '@/lib/rows';
import { makePlace } from '../test-utils/helpers';

// Well-known points, checked against the map.
const F7 = { lat: 33.7205, lng: 73.0552 };
const BLUE_AREA = { lat: 33.712, lng: 73.063 };
const I8 = { lat: 33.6685, lng: 73.0753 };
const RAJA_BAZAAR = { lat: 33.6132, lng: 73.0562 };
const SADDAR_RWP = { lat: 33.596, lng: 73.053 };
const MURREE_ROAD = { lat: 33.626, lng: 73.071 };
const FAIZABAD = { lat: 33.6625, lng: 73.0846 };
const NEW_AIRPORT = { lat: 33.549, lng: 72.8256 };
const LAHORE = { lat: 31.52, lng: 74.35 };
const KARACHI_SADDAR = { lat: 24.8607, lng: 67.0292 };

describe('regions', () => {
  it('knows which region a point is in', () => {
    expect(regionFor(KARACHI_SADDAR)).toBe('karachi');
    expect(regionFor(F7)).toBe('twin');
    expect(regionFor(SADDAR_RWP)).toBe('twin');
    expect(regionFor(NEW_AIRPORT)).toBe('twin');
    expect(regionFor(LAHORE)).toBeNull();
  });

  it('keeps every listed area inside its own region, with unique names per region', () => {
    for (const id of ['karachi', 'twin'] as const) {
      const r = getCatalog().regions.find((x) => x.id === id)!;
      for (const a of r.areas) expect(regionFor(a)).toBe(id);
      expect(new Set(r.areas.map((a) => a.name)).size).toBe(r.areas.length);
      for (const a of r.areas) expect(r.cities).toContain(a.city);
    }
  });

  it("labels each twin-city area with the city our own rules give its centre", () => {
    for (const a of TWIN_AREAS) expect([a.name, cityFor(a, a.name).city]).toEqual([a.name, a.city]);
  });

  it('labels places with areas from their own region only', () => {
    expect(TWIN_AREAS.map((a) => a.name)).toContain(nearestArea(F7)?.name);
    expect(nearestArea(F7)?.name).toBe('F-7');
    expect(nearestArea(RAJA_BAZAAR)?.name).toBe('Raja Bazaar');
    expect(KARACHI_AREAS.map((a) => a.name)).not.toContain(nearestArea(I8)?.name);
    expect(nearestArea({ lat: 24.9008, lng: 67.1681 })?.name).toBe('Jinnah Airport');
    // Outside every listed city there is no area to guess.
    expect(nearestArea(LAHORE)).toBeUndefined();
  });

  it('finds areas by name, region first, because some names exist in both ("Saddar")', () => {
    expect(findArea('saddar', 'twin')?.city).toBe('rawalpindi');
    expect(findArea('saddar', 'karachi')?.city).toBe('karachi');
    expect(findArea('F-7')?.city).toBe('islamabad');
    expect(findArea('f-7', 'karachi')).toBeUndefined();
    expect(findArea(undefined)).toBeUndefined();
  });

  it('gives Urdu names and city/region names', () => {
    expect(localAreaName('Saddar', 'ur', 'twin')).toBe('صدر');
    expect(localAreaName('F-7', 'ur')).toBe('ایف-7');
    expect(localAreaName('Unknown Lane', 'ur')).toBe('Unknown Lane');
    expect(cityName('rawalpindi', 'en')).toBe('Rawalpindi');
    expect(cityName(undefined, 'en')).toBe('');
    expect(regionName('twin', 'en')).toBe('Islamabad & Rawalpindi');
    expect(regionName('twin', 'ur')).toBe('اسلام آباد و راولپنڈی');
  });

  it('starts each region somewhere sensible', () => {
    expect(defaultArea('karachi').name).toBe('Saddar');
    expect(defaultArea('twin')).toMatchObject({ name: 'F-7', city: 'islamabad' });
    expect(defaultArea()).toMatchObject({ name: 'Saddar', city: 'karachi' });
    expect(defaultArea('unknown-region').name).toBe('Saddar');
  });
});

describe('Islamabad boundary and city labels', () => {
  it('is a closed ring of a few hundred points', () => {
    expect(ISLAMABAD_BOUNDARY.length).toBeGreaterThan(100);
    expect(ISLAMABAD_BOUNDARY.length).toBeLessThan(400);
  });

  it.each([
    ['F-7', F7, true],
    ['Blue Area', BLUE_AREA, true],
    ['I-8', I8, true],
    ['Raja Bazaar', RAJA_BAZAAR, false],
    ['Saddar Rawalpindi', SADDAR_RWP, false],
    ['Murree Road', MURREE_ROAD, false],
    ['Karachi', KARACHI_SADDAR, false],
  ])('%s inside the territory: %s', (_n, p, inside) => expect(inIslamabadBoundary(p)).toBe(inside));

  it('uses the place’s own address first', () => {
    expect(cityFor(F7, undefined, 'Islamabad')).toEqual({ city: 'islamabad', review: false });
    expect(cityFor(SADDAR_RWP, undefined, 'Rawalpindi')).toEqual({ city: 'rawalpindi', review: false });
    // An address that disagrees with the boundary is kept but flagged for the admin.
    expect(cityFor(F7, undefined, 'Rawalpindi')).toEqual({ city: 'rawalpindi', review: true });
  });

  it('treats every Islamabad sector name as Islamabad', () => {
    for (const s of ['F-7', 'G-9/4', 'I-8 Markaz', 'e-11', 'H-8', 'D-12']) expect(cityFor(I8, s).city).toBe('islamabad');
    // A sector name outside the boundary is suspicious: still Islamabad, but checked by hand.
    expect(cityFor(SADDAR_RWP, 'I-14')).toEqual({ city: 'islamabad', review: true });
  });

  it('knows Rawalpindi neighbourhoods by name', () => {
    expect(cityFor(RAJA_BAZAAR, 'Raja Bazaar')).toEqual({ city: 'rawalpindi', review: false });
    expect(cityFor(FAIZABAD, 'Dhoke Kala Khan').city).toBe('rawalpindi');
    expect(cityFor(MURREE_ROAD, 'Satellite Town').city).toBe('rawalpindi');
  });

  it('falls back to the official boundary, and the new airport counts as Islamabad', () => {
    expect(cityFor(F7)).toEqual({ city: 'islamabad', review: false });
    expect(cityFor(SADDAR_RWP)).toEqual({ city: 'rawalpindi', review: false });
    expect(cityFor(NEW_AIRPORT)).toEqual({ city: 'islamabad', review: false });
    expect(cityFor(KARACHI_SADDAR, 'F-7')).toEqual({ city: 'karachi', review: false });
  });
});

describe('near you spans both cities', () => {
  it("shows an Islamabad place first to someone in Rawalpindi when it's closer", () => {
    // Someone on Murree Road near Faizabad: an I-8 café 1.2 km away beats a Raja Bazaar one 2 km away.
    const here = FAIZABAD;
    const isb = makePlace({ id: 'a', name: 'I-8 Cafe', lat: 33.6685, lng: 73.0753, city: 'islamabad', area: 'I-8' });
    const rwp = makePlace({ id: 'b', name: 'Pindi Tikka', lat: 33.6450, lng: 73.0700, city: 'rawalpindi', area: 'Satellite Town' });
    const list = sortPlaces(applyFilters([rwp, isb], { category: 'eat', radiusM: 5000 }, here), 'distance');
    expect(haversineM(here, isb)).toBeLessThan(haversineM(here, rwp));
    expect(list.map((p) => p.name)).toEqual(['I-8 Cafe', 'Pindi Tikka']);
  });
});

describe('city in data mapping', () => {
  it('reads and writes the city column', () => {
    const base = { id: 'x', name: 'X', category: 'eat', kind: 'restaurant', lat: 33.7, lng: 73.05 };
    expect(rowToPlace({ ...base, city: 'islamabad' })?.city).toBe('islamabad');
    // Any city from the cities list is accepted; malformed ids are not.
    expect(rowToPlace({ ...base, city: 'lahore' })?.city).toBe('lahore');
    expect(rowToPlace({ ...base, city: 'Bad City!' })?.city).toBeUndefined();
    expect(rowToPlace({ ...base, city: null })?.city).toBeUndefined();
    const row = placeToImportRow(makePlace({ city: 'rawalpindi', cityReview: true }));
    expect(row).toMatchObject({ city: 'rawalpindi', city_review: true });
    expect(placeToImportRow(makePlace())).toMatchObject({ city: null, city_review: false });
  });

  it('labels OpenStreetMap places with a city and flags border cases', () => {
    const p = osmToPlace({ type: 'node', id: 1, lat: F7.lat, lon: F7.lng, tags: { amenity: 'restaurant', name: 'Kabul' } }, () => 'F-7');
    expect(p).toMatchObject({ city: 'islamabad', area: 'F-7' });
    expect(p?.cityReview).toBeUndefined();
    const odd = osmToPlace({ type: 'node', id: 2, lat: SADDAR_RWP.lat, lon: SADDAR_RWP.lng, tags: { amenity: 'cafe', name: 'Q', 'addr:city': 'Islamabad' } }, () => 'Saddar');
    expect(odd).toMatchObject({ city: 'islamabad', cityReview: true });
  });

  it('keeps traveller hostels and skips student hostels', () => {
    expect(isTravellerHostel('Backpackers Inn', {})).toBe(true);
    expect(isTravellerHostel('Islamabad Guest House', {})).toBe(true);
    expect(isTravellerHostel('Al Noor Girls Hostel', {})).toBe(false);
    expect(isTravellerHostel('Hostel 12', { backpack: 'yes' })).toBe(true);
    expect(osmToPlace({ type: 'node', id: 3, lat: I8.lat, lon: I8.lng, tags: { tourism: 'hostel', name: 'Boys Hostel No 4' } })).toBeNull();
  });
});

describe('live search anywhere', () => {
  it('searches around the user, whichever city they are in', () => {
    expect(photonSearchUrl('https://p', 'nihari', F7)).toContain('bbox=72.4552,33.1205,73.6552,34.3205');
    expect(photonSearchUrl('https://p', 'nihari', LAHORE)).toContain('bbox=73.75,30.92,74.95,32.12');
  });

  it('keeps results in any city, labels listed cities, and avoids Urdu-script area labels', () => {
    const f = (id: number, lng: number, lat: number, extra: object = {}) => ({
      geometry: { coordinates: [lng, lat] },
      properties: { osm_id: id, osm_type: 'N', osm_key: 'amenity', osm_value: 'restaurant', name: `R${id}`, ...extra },
    });
    const out = photonToPlaces({ features: [f(1, 73.0552, 33.7205, { district: 'ایف-7' }), f(2, 74.35, 31.52), f(3, 73.0562, 33.6132, { city: 'Rawalpindi' })] });
    expect(out.map((p) => p.name)).toEqual(['R1', 'R2', 'R3']);
    expect(out[0]).toMatchObject({ area: 'F-7', city: 'islamabad' });
    expect(out[1].city).toBeUndefined();
    expect(out[2].city).toBe('rawalpindi');
  });
});
