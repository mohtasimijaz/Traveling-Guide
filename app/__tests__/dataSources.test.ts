import { formatEventDate } from '@/lib/dates';
import { greetingKey, STRINGS, translate } from '@/lib/i18n';
import { nominatimReverseUrl, parseNominatim } from '@/lib/reverse';
import { photonAreaLabel, photonReverseUrl, photonSearchUrl, photonSpot, photonToPlaces } from '@/lib/photon';
import { placeToImportRow, rowToEvent, rowToPlace } from '@/lib/rows';
import { commonsFileUrl, imageFromEntity, wikidataEntityUrl } from '@/lib/wikimedia';
import { makePlace } from '../test-utils/helpers';

describe('translations', () => {
  const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

  it('every English string has an Urdu translation with the same placeholders', () => {
    for (const key of Object.keys(STRINGS.en) as (keyof typeof STRINGS.en)[]) {
      const ur = STRINGS.ur[key];
      expect(ur && ur.trim().length > 0).toBe(true);
      expect(placeholders(ur)).toEqual(placeholders(STRINGS.en[key]));
    }
    expect(Object.keys(STRINGS.ur).sort()).toEqual(Object.keys(STRINGS.en).sort());
  });
  it('Urdu strings are actually in Urdu script', () => {
    const urduScript = /[؀-ۿ]/;
    const exempt = new Set(['amountPlaceholder', 'emailPlaceholder', 'codePlaceholder', 'legBy']); // placeholders and pure formats
    for (const [k, v] of Object.entries(STRINGS.ur)) if (!exempt.has(k)) expect(urduScript.test(v)).toBe(true);
  });
  it('fills placeholders, including repeated ones', () => {
    expect(translate('en', 'placesWithin', { count: 12, km: 3 })).toBe('12 places within 3 km');
    expect(translate('ur', 'confirmedBy', { n: 4 })).toContain('4');
    expect(translate('en', 'appName')).toBe('Travelling Guide');
  });
  it('greets by time of day', () => {
    expect(greetingKey(new Date(2026, 0, 1, 6))).toBe('goodMorning');
    expect(greetingKey(new Date(2026, 0, 1, 13))).toBe('goodAfternoon');
    expect(greetingKey(new Date(2026, 0, 1, 20))).toBe('goodEvening');
    expect(greetingKey(new Date(2026, 0, 1, 2))).toBe('goodEvening');
  });
});

describe('Photon (live OpenStreetMap search)', () => {
  it('builds URLs bounded to about 65 km around the user, in any city, and escapes the query', () => {
    const u = photonSearchUrl('https://photon.komoot.io', 'nihari & paya', { lat: 24.86, lng: 67.03 });
    expect(u).toContain('q=nihari%20%26%20paya');
    expect(u).toContain('bbox=66.43,24.26,67.63,25.46');
    expect(photonSearchUrl('b', 'x', { lat: 31.52, lng: 74.36 })).toContain('bbox=73.76,30.92,74.96,32.12');
    expect(photonSearchUrl('b', 'x'.repeat(500), { lat: 1, lng: 2 }).length).toBeLessThan(300);
    expect(photonReverseUrl('b', { lat: 24.86, lng: 67.03 })).toBe('b/reverse?lat=24.86000&lon=67.03000&limit=1&lang=en');
  });
  it('turns features into places, drops non-places, and keeps places in cities not listed yet', () => {
    const places = photonToPlaces({
      features: [
        { geometry: { coordinates: [67.014, 24.856] }, properties: { osm_id: 1, osm_type: 'N', osm_key: 'amenity', osm_value: 'restaurant', name: 'Javed Nihari', street: 'Burns Road', district: 'Saddar' } },
        { geometry: { coordinates: [67.03, 24.86] }, properties: { osm_id: 2, osm_type: 'W', osm_key: 'highway', osm_value: 'primary', name: 'Shahrah-e-Faisal' } },
        { geometry: { coordinates: [74.35, 31.52] }, properties: { osm_id: 3, osm_type: 'N', osm_key: 'amenity', osm_value: 'restaurant', name: 'Lahore Place' } },
        { geometry: { coordinates: [67.014, 24.856] }, properties: { osm_id: 1, osm_type: 'N', osm_key: 'amenity', osm_value: 'restaurant', name: 'Javed Nihari' } },
        { properties: { name: 'No geometry' } },
      ],
    });
    expect(places.map((p) => p.name)).toEqual(['Javed Nihari', 'Lahore Place']);
    expect(places[1].city).toBeUndefined();
    expect(places[0]).toMatchObject({ id: 'osm:node/1', name: 'Javed Nihari', category: 'eat', area: 'Saddar', address: 'Burns Road, Saddar', source: 'photon', priceStatus: 'estimated' });
    expect(photonToPlaces(null)).toEqual([]);
  });
  it('labels the current area', () => {
    expect(photonAreaLabel({ features: [{ properties: { district: 'Clifton', name: 'Street' } }] })).toBe('Clifton');
    expect(photonAreaLabel({ features: [] })).toBeNull();
  });
  it('names the street and sector from Nominatim', () => {
    expect(nominatimReverseUrl('n', { lat: 33.4995, lng: 73.1045 })).toBe('n/reverse?format=jsonv2&lat=33.499500&lon=73.104500&zoom=18&addressdetails=1&accept-language=en');
    const phase8 = { name: 'Street 42', address: { road: 'Street 42', residential: 'Sector F Safari Homes', suburb: 'Bahria Town Phase-8', municipality: 'Rawalpindi Cantonment Tehsil' } };
    expect(parseNominatim(phase8)).toEqual({ area: 'Bahria Town Phase-8', spot: 'Street 42, Sector F Safari Homes', cityName: 'Rawalpindi Cantonment Tehsil' });
    expect(parseNominatim({ address: { road: 'Khayaban-e-Ittehad', suburb: 'DHA Phase 6', city: 'Karachi' } })).toEqual({ area: 'DHA Phase 6', spot: 'Khayaban-e-Ittehad', cityName: 'Karachi' });
    // Only the area known: no street to show.
    expect(parseNominatim({ address: { suburb: 'Clifton', city: 'Karachi' } })).toEqual({ area: 'Clifton', spot: undefined, cityName: 'Karachi' });
    // Urdu-only names and empty answers fall back to the other service.
    expect(parseNominatim({ address: { road: '\u0634\u0627\u0631\u0639', suburb: '\u06a9\u0644\u0641\u0679\u0646' } })).toBeNull();
    expect(parseNominatim({ error: 'Unable to geocode' })).toBeNull();
    expect(parseNominatim(null)).toBeNull();
  });
  it('names the exact street or block the user is on', () => {
    const at = (properties: object) => ({ features: [{ properties }] });
    expect(photonSpot(at({ type: 'street', name: 'street 30', locality: 'Sector B Safari Homes', district: 'Bahria Town Phase-8' }))).toBe('Street 30');
    expect(photonSpot(at({ type: 'house', name: 'Rafi Food Street', street: 'Service Road 1' }))).toBe('Service Road 1');
    expect(photonSpot(at({ type: 'locality', name: 'Linear Commercial', district: 'Bahria Town Phase-8' }))).toBe('Linear Commercial');
    expect(photonSpot(at({ type: 'district', name: 'Clifton', district: 'Clifton' }))).toBeNull();
    expect(photonSpot(at({ type: 'street', name: 'شارع فیصل' }))).toBeNull();
    expect(photonSpot({ features: [] })).toBeNull();
  });
});

describe('database rows', () => {
  const row = { id: 'p1', name: 'Kolachi', category: 'eat', kind: 'restaurant', lat: 24.82, lng: 67.03, price_band: 4, price_min: null, price_status: 'confirmed', rating_avg: '4.35', rating_count: 12, cuisine: '' };
  it('maps rows to places, tolerating nulls and numeric strings', () => {
    const p = rowToPlace(row as any)!;
    expect(p).toMatchObject({ id: 'p1', priceBand: 4, priceStatus: 'confirmed', ratingAvg: 4.35, ratingCount: 12, source: 'supabase' });
    expect(p.priceMin).toBeUndefined();
    expect(p.cuisine).toBeUndefined();
  });
  it('rejects broken rows', () => {
    expect(rowToPlace({ ...row, category: 'nightclub' } as any)).toBeNull();
    expect(rowToPlace({ ...row, lat: 'x' } as any)).toBeNull();
    expect(rowToPlace({ ...row, price_band: 9, price_status: 'weird' } as any)).toMatchObject({ priceBand: undefined, priceStatus: 'unknown' });
  });
  it('round-trips through the import row shape', () => {
    const r = placeToImportRow(makePlace({ priceBand: 2 }));
    expect(r).toMatchObject({ id: 'osm:node/1', price_band: 2, price_status: 'estimated', free: false, phone: null });
    expect(rowToPlace({ ...r, kind: r.kind } as any)!.priceBand).toBe(2);
  });
  it('maps events and formats their dates', () => {
    const e = rowToEvent({ id: 'e1', title: 'Food Fest', venue: 'Clifton', starts_at: '2026-11-07T14:30:00Z', price_text: null });
    expect(e).toEqual({ id: 'e1', title: 'Food Fest', venue: 'Clifton', startsAt: '2026-11-07T14:30:00Z', description: undefined, lat: undefined, lng: undefined, endsAt: undefined, priceText: undefined, imageUrl: undefined });
    expect(formatEventDate('2026-11-07T14:30:00')).toBe('Sat 7 Nov · 2:30 pm');
    expect(formatEventDate('not a date')).toBe('');
  });
});

describe('Wikimedia photos', () => {
  it('reads P18 and builds Commons URLs', () => {
    expect(wikidataEntityUrl('Q5')).toBe('https://www.wikidata.org/wiki/Special:EntityData/Q5.json');
    expect(imageFromEntity({ entities: { Q5: { claims: { P18: [{ mainsnak: { datavalue: { value: 'Mazar-e-Quaid.jpg' } } }] } } } }, 'Q5')).toBe('Mazar-e-Quaid.jpg');
    expect(imageFromEntity({ entities: {} }, 'Q5')).toBeNull();
    expect(commonsFileUrl('Frere Hall (Karachi).jpg', 800)).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Frere_Hall_(Karachi).jpg?width=800');
  });
});
