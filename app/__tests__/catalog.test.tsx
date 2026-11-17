import { fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { AreaPicker } from '@/components/Controls';
import { KindLabel, placeWhere } from '@/components/PlaceBits';
import { parseCatalog } from '@/lib/catalogRows';
import { BUILT_IN_CATALOG, cityFor, cityName, cityNeedsLabel, defaultArea, getCatalog, nearestArea, regionFor, setCatalog } from '@/lib/regions';
import { makePlace, renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) } }));

const LAHORE = { lat: 31.52, lng: 74.35 };

const lahoreRows = {
  regions: [{ id: 'lahore', name: 'Lahore', name_ur: 'لاہور', sort: 30, collections: [{ key: 'food', title: 'Food streets of Lahore', title_ur: 'لاہور کی فوڈ اسٹریٹس', query: 'food street', category: 'eat', icon: 'restaurant' }] }],
  cities: [
    {
      id: 'lahore', region_id: 'lahore', name: 'Lahore', name_ur: 'لاہور', center_lat: 31.52, center_lng: 74.36, south: 31.3, west: 74.1, north: 31.7, east: 74.6, sort: 30,
      areas: [{ name: 'Gulberg', name_ur: 'گلبرگ', lat: 31.51, lng: 74.35 }, { name: 'Model Town', lat: 31.48, lng: 74.32 }],
    },
  ],
};

/** The built-in list plus Lahore, as the database would send it after `--add-city "Lahore"`. */
function withLahore() {
  const extra = parseCatalog(lahoreRows.regions, lahoreRows.cities)!;
  setCatalog({ regions: [...BUILT_IN_CATALOG.regions, ...extra.regions], cities: [...BUILT_IN_CATALOG.cities, ...extra.cities] });
}

afterEach(() => setCatalog(null));

describe('reading the cities list from the database', () => {
  it('builds regions, areas and cards from the rows', () => {
    const c = parseCatalog(lahoreRows.regions, lahoreRows.cities)!;
    expect(c.cities).toEqual([{ id: 'lahore', name: 'Lahore', nameUr: 'لاہور', regionId: 'lahore', center: { lat: 31.52, lng: 74.36 }, bbox: { south: 31.3, west: 74.1, north: 31.7, east: 74.6 } }]);
    expect(c.regions[0]).toMatchObject({ id: 'lahore', name: 'Lahore', cities: ['lahore'], bbox: { south: 31.3, west: 74.1, north: 31.7, east: 74.6 } });
    expect(c.regions[0].areas).toEqual([
      { name: 'Gulberg', nameUr: 'گلبرگ', lat: 31.51, lng: 74.35, city: 'lahore' },
      { name: 'Model Town', nameUr: 'Model Town', lat: 31.48, lng: 74.32, city: 'lahore' },
    ]);
    expect(c.regions[0].collections[0]).toMatchObject({ key: 'food', title: 'Food streets of Lahore', titleUr: 'لاہور کی فوڈ اسٹریٹس', sub: '', category: 'eat' });
  });

  it('joins neighbouring cities into one region with a box around both', () => {
    const c = parseCatalog(
      [{ id: 'twin', name: 'Islamabad & Rawalpindi' }],
      [
        { id: 'islamabad', region_id: 'twin', name: 'Islamabad', center_lat: 33.72, center_lng: 73.05, south: 33.5, west: 72.8, north: 33.85, east: 73.4, sort: 1 },
        { id: 'rawalpindi', region_id: 'twin', name: 'Rawalpindi', center_lat: 33.6, center_lng: 73.05, south: 33.4, west: 72.9, north: 33.7, east: 73.45, sort: 2 },
      ]
    )!;
    expect(c.regions[0].cities).toEqual(['islamabad', 'rawalpindi']);
    expect(c.regions[0].bbox).toEqual({ south: 33.4, west: 72.8, north: 33.85, east: 73.45 });
    // No areas listed yet: each city centre is a start point.
    expect(c.regions[0].areas.map((a) => a.name)).toEqual(['Islamabad', 'Rawalpindi']);
  });

  it('skips broken rows instead of failing, and gives up only when nothing is usable', () => {
    const c = parseCatalog(
      [...lahoreRows.regions, { id: 'Bad Id', name: 'X' }, { id: 'empty', name: 'No cities' }, null],
      [
        ...lahoreRows.cities,
        { id: 'bad-box', region_id: 'lahore', name: 'X', center_lat: 31, center_lng: 74, south: 32, west: 74, north: 31, east: 75 },
        { id: 'bad-centre', region_id: 'lahore', name: 'X', center_lat: 'abc', center_lng: 74, south: 30, west: 73, north: 32, east: 75 },
        { id: 'orphan', region_id: 'nowhere', name: 'X', center_lat: 31, center_lng: 74, south: 30, west: 73, north: 32, east: 75 },
      ]
    )!;
    expect(c.regions.map((r) => r.id)).toEqual(['lahore']);
    expect(c.cities.map((x) => x.id)).toEqual(['lahore']);
    expect(parseCatalog([], [])).toBeNull();
    expect(parseCatalog(null, undefined)).toBeNull();
    expect(parseCatalog([{ id: 'x1', name: 'X', collections: 'nonsense' }], [{ ...lahoreRows.cities[0], region_id: 'x1', areas: 'nonsense' }])!.regions[0].collections).toEqual([]);
  });

  it('keeps the built-in list when the database sends nothing usable', () => {
    setCatalog(parseCatalog([], []));
    expect(getCatalog()).toBe(BUILT_IN_CATALOG);
  });
});

describe('a city added later works everywhere in the app', () => {
  it('is found by position, with its own areas and start point', () => {
    expect(regionFor(LAHORE)).toBeNull();
    withLahore();
    expect(regionFor(LAHORE)).toBe('lahore');
    expect(nearestArea(LAHORE)?.name).toBe('Gulberg');
    expect(defaultArea('lahore').name).toBe('Gulberg');
    expect(cityFor(LAHORE)).toEqual({ city: 'lahore', review: false });
    expect(cityName('lahore', 'ur')).toBe('لاہور');
    // Existing cities are unaffected.
    expect(cityFor({ lat: 33.7205, lng: 73.0552 }, 'F-7').city).toBe('islamabad');
    expect(cityFor({ lat: 24.86, lng: 67.03 }).city).toBe('karachi');
  });

  it('labels places "Area, City" only where a region has more than one city', () => {
    withLahore();
    expect(cityNeedsLabel('lahore')).toBe(false);
    expect(cityNeedsLabel('islamabad')).toBe(true);
    expect(placeWhere(makePlace({ area: 'Gulberg', city: 'lahore' }), 'en')).toBe('Gulberg');
    expect(placeWhere(makePlace({ area: 'Gulberg', city: 'lahore' }), 'ur')).toBe('گلبرگ');
    expect(placeWhere(makePlace({ area: 'F-7', city: 'islamabad' }), 'en')).toBe('F-7, Islamabad');
    expect(placeWhere(makePlace({ area: 'Gulberg, Lahore', city: 'lahore' }), 'en')).toBe('Gulberg, Lahore');
    // A city not listed anywhere yet: just the area.
    expect(placeWhere(makePlace({ area: 'Saddar', city: 'peshawar' }), 'en')).toBe('Saddar');
  });

  it('shows the new city as a tab in the area list', async () => {
    withLahore();
    const onPick = jest.fn();
    await renderWithApp(<AreaPicker visible onClose={() => {}} onPick={onPick} />, {
      location: { coords: LAHORE, label: 'Gulberg', region: 'lahore', city: 'lahore', source: 'gps', permission: 'granted' },
    });
    expect(screen.getByTestId('region-lahore')).toBeTruthy();
    expect(screen.getByTestId('region-karachi')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('area-Model Town'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Model Town', city: 'lahore' }));
  });

  it('opens the area list on the first city when the user is somewhere not listed', async () => {
    await renderWithApp(<AreaPicker visible onClose={() => {}} onPick={() => {}} />, {
      location: { coords: { lat: 30.18, lng: 66.97 }, label: 'Jinnah Town', region: null, cityLabel: 'Quetta', source: 'gps', permission: 'granted' },
    });
    expect(screen.getByTestId('area-Clifton')).toBeTruthy();
  });

  it('labels a place card in the new city', async () => {
    withLahore();
    await renderWithApp(<KindLabel place={makePlace({ area: 'Gulberg', city: 'lahore', cuisine: undefined })} />);
    expect(screen.getByText(/Restaurant · Gulberg$/)).toBeTruthy();
  });
});
