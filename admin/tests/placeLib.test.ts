import { BUILT_IN_CATALOG, setCatalog } from '../../app/src/lib/regions';
import { describe, expect, it } from 'vitest';
import { parseOpeningHours } from '../../app/src/lib/openingHours';
import { buildPlaceRow, changedFields, defaultWeek, draftFromPlace, emptyDraft, inPakistan, osmToWeek, parseCoordinates, regionStarts, cityOptions, cityLabel, weekToOsm, type DbPlace, type PlaceDraft } from '../src/placeLib';

describe('parseCoordinates', () => {
  it.each([
    ['24.8607, 67.0292', { lat: 24.8607, lng: 67.0292 }],
    ['24.8607 67.0292', { lat: 24.8607, lng: 67.0292 }],
    ['https://www.google.com/maps/place/Frere+Hall/@24.8478,67.033,17z/data=!3m1!4b1', { lat: 24.8478, lng: 67.033 }],
    ['https://www.google.com/maps/place/X/data=!4m6!3m5!1s0x0:0x0!8m2!3d24.856!4d67.014', { lat: 24.856, lng: 67.014 }],
    ['https://maps.google.com/?q=24.9008,67.1681', { lat: 24.9008, lng: 67.1681 }],
    ['https://www.google.com/maps/dir/?api=1&destination=24.8,67.06', { lat: 24.8, lng: 67.06 }],
  ])('%s', (text, expected) => expect(parseCoordinates(text)).toEqual(expected));

  it.each(['', 'Burns Road', '24, 67', '999.1, 67.0', 'https://goo.gl/maps/abc'])('rejects %p', (text) => expect(parseCoordinates(text)).toBeNull());
});

describe('weekly opening hours ⇄ OpenStreetMap format', () => {
  const week = (spec: [boolean, string, string][]) => spec.map(([closed, open, close]) => ({ closed, open, close }));

  it('groups identical days and the app can read every result', () => {
    const cases: [ReturnType<typeof week>, string][] = [
      [week(Array(7).fill([false, '12:00', '23:00'])), 'Mo-Su 12:00-23:00'],
      [week(Array(7).fill([false, '00:00', '24:00'])), '24/7'],
      [week(Array(7).fill([true, '12:00', '23:00'])), 'Mo-Su off'],
      [week([...Array(5).fill([false, '09:00', '17:00']), [false, '10:00', '14:00'], [true, '', '']]), 'Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off'],
      [week([[false, '18:00', '02:00'], ...Array(5).fill([false, '18:00', '02:00']), [false, '13:00', '02:00']]), 'Mo-Sa 18:00-02:00; Su 13:00-02:00'],
      [week([[true, '', ''], ...Array(6).fill([false, '11:00', '22:00'])]), 'Mo off; Tu-Su 11:00-22:00'],
    ];
    for (const [w, osm] of cases) {
      expect(weekToOsm(w)).toBe(osm);
      expect(parseOpeningHours(osm)).not.toBeNull();
    }
  });

  it('round-trips through the editor', () => {
    for (const osm of ['Mo-Su 12:00-24:00', 'Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off', 'Mo-Su 18:00-02:00', '24/7']) {
      const w = osmToWeek(osm)!;
      expect(w).not.toBeNull();
      expect(parseOpeningHours(weekToOsm(w))).toEqual(parseOpeningHours(osm));
    }
  });

  it('refuses to load split shifts or unreadable hours into the simple editor', () => {
    expect(osmToWeek('Mo-Su 11:00-15:00,18:00-23:00')).toBeNull();
    expect(osmToWeek('sunrise-sunset')).toBeNull();
    expect(osmToWeek(null)).toBeNull();
  });
});

describe('buildPlaceRow', () => {
  const valid = (over: Partial<PlaceDraft> = {}): PlaceDraft => ({ ...emptyDraft(), name: 'Javed Nihari', lat: 24.8605, lng: 67.0265, ...over });

  it('builds a clean row for a minimal place', () => {
    const { row, errors } = buildPlaceRow(valid());
    expect(errors).toEqual({});
    expect(row).toMatchObject({ name: 'Javed Nihari', category: 'eat', kind: 'restaurant', price_status: 'unknown', price_locked: false, opening_hours: null, phone: null });
  });

  it('normalises phone, website and hours, and confirms admin prices', () => {
    const { row } = buildPlaceRow(
      valid({ phone: '+92 21 3456-7890', website: 'javednihari.pk', hoursMode: 'week', week: defaultWeek(), priceMin: 'Rs 800', priceMax: '1,200', priceBand: '2' })
    );
    expect(row).toMatchObject({ phone: '+922134567890', website: 'https://javednihari.pk/', opening_hours: 'Mo-Su 12:00-23:00', price_min: 800, price_max: 1200, price_band: 2, price_status: 'confirmed', price_locked: true });
  });

  it.each([
    [{ name: 'X' }, 'name'],
    [{ lat: null, lng: null }, 'location'],
    [{ lat: 25.2, lng: 55.27 }, 'location'], // Dubai: outside Pakistan
    [{ kind: 'nightclub' }, 'kind'],
    [{ phone: 'call us' }, 'phone'],
    [{ website: 'javascript:alert(1)' }, 'website'],
    [{ priceMin: '1000', priceMax: '500' }, 'price'],
    [{ priceMin: 'cheap' }, 'price'],
    [{ hoursMode: 'raw' as const, hoursRaw: 'ask the owner' }, 'hours'],
    [{ hoursMode: 'week' as const, week: defaultWeek().map((d, i) => (i === 2 ? { ...d, open: '10:00', close: '10:00' } : d)) }, 'hours'],
    [{ tips: 'x'.repeat(501) }, 'tips'],
  ])('rejects %p (%s)', (over, field) => {
    const { row, errors } = buildPlaceRow(valid(over as Partial<PlaceDraft>));
    expect(row).toBeUndefined();
    expect(Object.keys(errors)).toContain(field);
  });

  it('names the day with bad hours', () => {
    const w = defaultWeek();
    w[4] = { closed: false, open: '25:00', close: '23:00' };
    expect(buildPlaceRow(valid({ hoursMode: 'week', week: w })).errors.hours).toMatch(/Friday/);
  });
});

describe('editing an existing place', () => {
  const existing: DbPlace = {
    id: 'osm:node/1', name: 'Kolachi', category: 'eat', kind: 'restaurant', lat: 24.8, lng: 67.06, address: null, area: 'Do Darya', city: 'karachi' as const, city_locked: false, city_review: false, phone: null, website: null,
    opening_hours: 'Mo-Su 18:00-01:00', price_min: null, price_max: null, price_band: 4, price_status: 'estimated', price_locked: false, free: false, tips: null,
    is_hidden: false, photo_url: null, rating_avg: null, rating_count: 0, source: 'osm',
  };

  it('loads into the form', () => {
    const d = draftFromPlace(existing);
    expect(d).toMatchObject({ name: 'Kolachi', hoursMode: 'week', priceBand: '4', area: 'Do Darya' });
    expect(d.week[0]).toEqual({ closed: false, open: '18:00', close: '01:00' });
  });

  it('only sends what changed, and does not lock an estimate when only tips change', () => {
    const d = { ...draftFromPlace(existing), tips: 'Book ahead on weekends' };
    const fields = changedFields(existing, buildPlaceRow(d).row!);
    expect(fields).toEqual({ tips: 'Book ahead on weekends' });
  });

  it('locks the price when the admin sets one', () => {
    const d = { ...draftFromPlace(existing), priceMin: '4000', priceMax: '6000' };
    const fields = changedFields(existing, buildPlaceRow(d).row!);
    expect(fields).toMatchObject({ price_min: 4000, price_max: 6000, price_status: 'confirmed', price_locked: true });
  });

  it('keeps unusual existing types and hours readable', () => {
    const d = draftFromPlace({ ...existing, kind: 'bbq_shack', opening_hours: 'Mo-Su 11:00-15:00,18:00-23:00' });
    expect(d.kind).toBe('restaurant');
    expect(d.hoursMode).toBe('raw');
    expect(buildPlaceRow(d).row!.opening_hours).toBe('Mo-Su 11:00-15:00,18:00-23:00');
  });
});

describe('places in Islamabad and Rawalpindi', () => {
  const draft = (over: Partial<PlaceDraft> = {}): PlaceDraft => ({ ...emptyDraft(), name: 'Kabul Restaurant', lat: 33.7205, lng: 73.0552, ...over });

  it('accepts anywhere in Pakistan and rejects places abroad', () => {
    expect(buildPlaceRow(draft()).errors).toEqual({});
    expect(buildPlaceRow(draft({ lat: 33.6132, lng: 73.0562 })).errors).toEqual({});
    expect(buildPlaceRow(draft({ lat: 24.86, lng: 67.03 })).errors).toEqual({});
    expect(buildPlaceRow(draft({ lat: 31.52, lng: 74.35 })).errors).toEqual({});
    expect(buildPlaceRow(draft({ lat: 25.2, lng: 55.27 })).errors.location).toBe('The location must be in Pakistan');
  });

  it('works out the city automatically, unlocked', () => {
    expect(buildPlaceRow(draft()).row).toMatchObject({ city: 'islamabad', city_locked: false, city_review: false });
    expect(buildPlaceRow(draft({ lat: 33.6132, lng: 73.0562 })).row).toMatchObject({ city: 'rawalpindi', city_locked: false });
    expect(buildPlaceRow(draft({ lat: 24.86, lng: 67.03 })).row).toMatchObject({ city: 'karachi' });
    // A sector name outside the boundary is flagged for a second look.
    expect(buildPlaceRow(draft({ lat: 33.596, lng: 73.053, area: 'I-14' })).row).toMatchObject({ city: 'islamabad', city_review: true });
  });

  it("locks the admin's own choice and clears the review flag", () => {
    expect(buildPlaceRow(draft({ lat: 33.596, lng: 73.053, area: 'I-14', city: 'rawalpindi' })).row).toMatchObject({ city: 'rawalpindi', city_locked: true, city_review: false });
  });

  it('shows a locked city in the form, and Automatic otherwise', () => {
    const base: DbPlace = {
      id: 'x', name: 'Border Cafe', category: 'eat', kind: 'restaurant', lat: 33.66, lng: 73.08, address: null, area: null, city: 'rawalpindi', city_locked: true, city_review: false,
      phone: null, website: null, opening_hours: null, price_min: null, price_max: null, price_band: null, price_status: 'unknown', price_locked: false, free: false,
      tips: null, is_hidden: false, photo_url: null, rating_avg: null, rating_count: 0, source: 'osm',
    };
    expect(draftFromPlace(base).city).toBe('rawalpindi');
    expect(draftFromPlace({ ...base, city_locked: false }).city).toBe('');
    // Picking a city sends only the city fields.
    const fields = changedFields({ ...base, city: 'islamabad', city_locked: false, city_review: true }, buildPlaceRow({ ...draftFromPlace({ ...base, city_locked: false }), city: 'islamabad' }).row!);
    expect(fields).toEqual({ city_locked: true, city_review: false });
  });

  it('has a map start point for each region, inside Pakistan', () => {
    const starts = regionStarts();
    expect(starts.map((r) => r.id)).toEqual(['karachi', 'twin']);
    for (const r of starts) expect(inPakistan(r.center)).toBe(true);
  });

  it('lists cities from the cities list, including ones added later', () => {
    expect(cityOptions()).toEqual([['karachi', 'Karachi'], ['islamabad', 'Islamabad'], ['rawalpindi', 'Rawalpindi']]);
    setCatalog({ ...BUILT_IN_CATALOG, regions: [...BUILT_IN_CATALOG.regions, { ...BUILT_IN_CATALOG.regions[0], id: 'lahore', name: 'Lahore', cities: ['lahore'] }], cities: [...BUILT_IN_CATALOG.cities, { id: 'lahore', name: 'Lahore', nameUr: 'لاہور', regionId: 'lahore', center: { lat: 31.52, lng: 74.35 }, bbox: { south: 31.3, west: 74.1, north: 31.7, east: 74.6 } }] });
    try {
      expect(cityOptions().map(([id]) => id)).toContain('lahore');
      expect(cityLabel('lahore')).toBe('Lahore');
      // A place in Lahore gets the city automatically.
      expect(buildPlaceRow(draft({ lat: 31.52, lng: 74.35 })).row).toMatchObject({ city: 'lahore', city_locked: false });
    } finally {
      setCatalog(null);
    }
    expect(cityLabel('dera-ghazi-khan')).toBe('Dera Ghazi Khan');
  });

  it('leaves the city empty for a place in a city not listed yet', () => {
    expect(buildPlaceRow(draft({ lat: 30.18, lng: 66.97 })).row).toMatchObject({ city: null });
  });
});
