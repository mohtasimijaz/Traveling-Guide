import { fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { Linking } from 'react-native';
import Credits from '@/app/credits';
import { Illustration } from '@/components/Illustration';
import { collectionPhotoKey, PHOTO_CREDITS, PHOTOS, placePhotoKey } from '@/lib/photos';
import { BUILT_IN_CATALOG, NEARBY_COLLECTIONS } from '@/lib/regions';
import { renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }));

// The app has no Node type definitions; these tests only need a few file functions.
declare const require: (m: string) => any;
declare const __dirname: string;
const { existsSync, readdirSync, statSync } = require('fs') as {
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  statSync: (p: string) => { size: number };
};
const { join } = require('path') as { join: (...p: string[]) => string };
const DIR = join(__dirname, '..', 'assets', 'photos');

describe('photos used instead of drawings', () => {
  it('every photo file exists, is small enough for slow connections, and nothing unused is shipped', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.webp'));
    expect(files.sort()).toEqual(Object.keys(PHOTOS).map((k) => `${k}.webp`).sort());
    for (const f of files) {
      expect(statSync(join(DIR, f)).size).toBeLessThan(250 * 1024);
    }
    const total = files.reduce((a, f) => a + statSync(join(DIR, f)).size, 0);
    expect(total).toBeLessThan(3 * 1024 * 1024);
  });

  it('every photo is credited with an author, an open licence and its source, as the licences require', () => {
    expect(PHOTO_CREDITS.map((c) => c.file).sort()).toEqual(Object.keys(PHOTOS).sort());
    for (const c of PHOTO_CREDITS) {
      expect(c.creator.trim().length).toBeGreaterThan(1);
      expect(c.license).toMatch(/^(CC0 1\.0|CC BY [\d.]+|CC BY-SA [\d.]+|Public domain)$/);
      expect(c.source).toMatch(/^https:\/\//);
      if (!c.license.startsWith('CC0')) expect(c.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
    }
  });

  it.each([
    ['eat', 'restaurant', 'eat_restaurant'],
    ['eat', 'cafe', 'eat_cafe'],
    ['eat', 'fast_food', 'eat_fast_food'],
    ['eat', 'ice_cream', 'eat_ice_cream'],
    ['eat', 'bakery', 'eat_bakery'],
    ['eat', undefined, 'eat_restaurant'],
    ['stay', 'guest_house', 'stay_hotel'],
    ['visit', 'beach', 'visit_beach'],
    ['visit', 'park', 'visit_park'],
    ['visit', 'viewpoint', 'visit_viewpoint'],
    ['visit', 'mall', 'visit_mall'],
    ['visit', 'marketplace', 'visit_market'],
    ['visit', 'museum', 'visit_museum'],
    ['visit', 'historic', 'visit_landmark'],
    ['need', 'fuel', 'need_fuel'],
    ['need', 'pharmacy', 'need_pharmacy'],
    ['need', 'hospital', 'need_hospital'],
    ['need', 'atm', 'need_atm'],
    ['need', 'bank', 'need_atm'],
    ['need', 'place_of_worship', 'need_mosque'],
    ['need', 'supermarket', 'need_supermarket'],
    ['need', 'police', 'visit_market'],
  ] as const)('%s / %s shows %s', (category, kind, expected) => {
    expect(placePhotoKey(category, kind)).toBe(expected);
  });

  it('every collection has its own photo, and collections of cities added later get a fitting one', () => {
    const all = [...BUILT_IN_CATALOG.regions.flatMap((r) => r.collections), ...NEARBY_COLLECTIONS];
    for (const c of all) expect(PHOTOS[collectionPhotoKey(c)]).toBeTruthy();
    expect(new Set(all.map((c) => collectionPhotoKey(c))).size).toBe(all.length);
    const lahore = (key: string, query: string, category: 'eat' | 'visit') => collectionPhotoKey({ key, query, category });
    expect(lahore('lahore_food', 'food street', 'eat')).toBe('col_food_nearby');
    expect(lahore('lahore_parks', 'park', 'visit')).toBe('col_parks_nearby');
    expect(lahore('lahore_markets', 'bazaar', 'visit')).toBe('col_markets_nearby');
    expect(lahore('lahore_forts', 'heritage', 'visit')).toBe('col_heritage_nearby');
    expect(existsSync(join(DIR, 'welcome.webp'))).toBe(true);
  });
});

describe('sample photos are clearly labelled', () => {
  it('says "Sample photo" on cards, and only shows an icon on small thumbnails', async () => {
    await renderWithApp(<Illustration category="eat" kind="cafe" width={214} height={128} />);
    expect(screen.getByTestId('sample-photo-eat_cafe')).toBeTruthy();
    expect(screen.getByText('Sample photo')).toBeTruthy();
    expect(screen.getByLabelText('Sample photo, not of this place')).toBeTruthy();
  });

  it('small list thumbnails keep the label for screen readers', async () => {
    await renderWithApp(<Illustration category="need" kind="fuel" width={96} height={104} />);
    expect(screen.queryByText('Sample photo')).toBeNull();
    expect(screen.getByLabelText('Sample photo, not of this place')).toBeTruthy();
  });
});

describe('Photo credits screen', () => {
  it('lists every photo with its author and licence, and opens the original source', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderWithApp(<Credits />);
    expect(screen.getByText('Photo credits')).toBeTruthy();
    for (const c of PHOTO_CREDITS) expect(screen.getByTestId(`credit-${c.file}`)).toBeTruthy();
    const first = PHOTO_CREDITS[0];
    expect(screen.getByText(`${first.creator} · ${first.license}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`credit-${first.file}`));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\//));
  });
});
