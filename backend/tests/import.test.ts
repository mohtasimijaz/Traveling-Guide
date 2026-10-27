import { describe, expect, it } from 'vitest';
import { buildBboxQuery, parseOverpass } from '../../app/src/lib/osm';
import { placeToImportRow } from '../../app/src/lib/rows';
import { attachPhotos, buildAreaLookup, chunk, parseSuburbs, parseWikidataImages, summarize, tiles, wikidataBatchUrl } from '../src/importLib';
import { KARACHI_BBOX } from '../../app/src/lib/karachi';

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
