import { fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { Linking } from 'react-native';
import Credits from '@/app/credits';
import { Illustration } from '@/components/Illustration';
import { PHOTO_KEYS, placePhotoKey, type PhotoSubject } from '@/lib/photoMatch';
import { collectionPhotoKey, PHOTO_ALIASES, PHOTO_CREDITS, PHOTO_VARIANTS, PHOTOS, placePhotoFile } from '@/lib/photos';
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
    // Aliases reuse a photo the app already ships, so they have no file of their own.
    const shipped = Object.keys(PHOTOS).filter((k) => !(k in PHOTO_ALIASES));
    expect(files.sort()).toEqual(shipped.map((k) => `${k}.webp`).sort());
    for (const f of files) {
      expect(statSync(join(DIR, f)).size).toBeLessThan(250 * 1024);
    }
    const total = files.reduce((a, f) => a + statSync(join(DIR, f)).size, 0);
    expect(total).toBeLessThan(10 * 1024 * 1024);
  });

  it('every photo is credited with an author, an open licence and its source, as the licences require', () => {
    expect(PHOTO_CREDITS.map((c) => c.file).sort()).toEqual(Object.keys(PHOTOS).sort());
    for (const c of PHOTO_CREDITS) {
      expect(c.creator.trim().length).toBeGreaterThan(1);
      expect(c.license).toMatch(/^(CC0 1\.0|CC BY [\d.]+|CC BY-SA [\d.]+|Public domain)$/);
      expect(c.source).toMatch(/^https:\/\//);
      if (c.license.startsWith('CC BY')) expect(c.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
    }
  });

  it('every kind of place has its own photo', () => {
    for (const k of PHOTO_KEYS) expect(PHOTOS[k]).toBeTruthy();
  });

  // Real places from the database: the photo shows what the place actually is.
  const eat = (name: string, kind = 'restaurant', cuisine?: string): PhotoSubject => ({ category: 'eat', name, kind, cuisine });
  const visit = (name: string, kind = 'attraction', city = 'islamabad'): PhotoSubject => ({ category: 'visit', name, kind, city });
  const need = (name: string, kind: string): PhotoSubject => ({ category: 'need', name, kind });
  it.each([
    [eat("Dunkin' Donuts", 'fast_food'), 'food_donuts'],
    [eat('KFC', 'fast_food'), 'food_fried_chicken'],
    [eat('Soft Swirl', 'ice_cream'), 'food_ice_cream'],
    [eat("McDonald's", 'fast_food'), 'food_burger'],
    [eat('Student Biryani'), 'food_biryani'],
    [eat('Savour Foods', 'restaurant', 'pulao'), 'food_pulao'],
    [eat('Waris Nihari'), 'food_nihari'],
    [eat('Quetta Hotel', 'cafe'), 'food_chai_dhaba'],
    [eat('Gola Kabab House'), 'food_bbq'],
    [eat('Pani Puri Corner', 'fast_food'), 'food_chaat'],
    [eat('Italian Juice Corner', 'cafe'), 'food_juice'],
    [eat('Bismillah Hotel'), 'food_desi'],
    [eat('Daleem E Khas'), 'food_nihari'],
    [eat('Tandori'), 'food_bbq'],
    [eat('OPTP', 'fast_food'), 'food_fries'],
    [eat('Cheezious', 'fast_food'), 'food_pizza'],
    [eat('Afghan Tikka House'), 'food_bbq'],
    [eat('Kabuli Afghan Restaurant'), 'food_pulao'],
    [eat('Afghani Naan Tandoor Shop'), 'food_naan'],
    [eat('Afghani Chappati'), 'food_naan'],
    [eat('Hadia Crispy Fries', 'fast_food'), 'food_fries'],
    [eat('Crispy Roll Point', 'fast_food'), 'food_roll'],
    [eat('Royale Shakes & Snacks'), 'food_juice'],
    [eat('Kaybees Snacks'), 'food_samosa'],
    [eat('Snacks Five Bar. B. Q & Fast Food'), 'food_bbq'],
    [eat('New Queta Hotel', 'cafe'), 'food_chai_dhaba'],
    [eat('Espresso', 'cafe'), 'food_coffee'],
    [eat('Unnamed place', 'restaurant'), 'food_restaurant'],
    [{ category: 'stay', name: 'Islamabad Serena Hotel', kind: 'hotel' }, 'stay_luxury'],
    [{ category: 'stay', name: 'Ramadan Plaza', kind: 'hotel' }, 'stay_hotel'],
    [{ category: 'stay', name: 'Quetta Chai Hotel', kind: 'hotel' }, 'food_chai_dhaba'],
    [{ category: 'stay', name: 'Green Valley Guest House', kind: 'guest_house' }, 'stay_guest_house'],
    [{ category: 'stay', name: 'Handi Corner', kind: 'hotel' }, 'food_desi'],
    [{ category: 'stay', name: 'Hotel United', kind: 'hotel' }, 'stay_hotel'],
    [{ category: 'stay', name: 'Saad Corner', kind: 'apartment' }, 'stay_apartment'],
    [visit('Eiffel Tower', 'attraction', 'rawalpindi'), 'visit_eiffel'],
    [visit('Mazar-e-Quaid', 'attraction', 'karachi'), 'visit_mazar_quaid'],
    [visit('Pakistan Monument'), 'visit_pakistan_monument'],
    [visit('Faisal Masjid'), 'visit_faisal_mosque'],
    [visit('Ladies Park', 'park'), 'visit_park'],
    [visit('Merewether Tower', 'monument', 'karachi'), 'visit_merewether'],
    [visit('Frere Hall', 'historic', 'karachi'), 'visit_frere_hall'],
    [visit('Lions', 'attraction'), 'visit_zoo'],
    [visit('Rawal Dam', 'attraction'), 'visit_lake'],
    [visit('Rohtas Fort', 'historic'), 'visit_fort'],
    [visit('Parsi Colony Park', 'park', 'karachi'), 'visit_park'],
    [visit('Heerjibhoy J. Behrana Parsi Fire Temple', 'attraction', 'karachi'), 'visit_temple'],
    [visit('Jaulian', 'historic'), 'visit_stupa'],
    // Monuments, gates and old buildings get a photo of their kind, never another landmark's.
    [visit('Some Old Gate', 'monument', 'rawalpindi'), 'visit_gate'],
    [visit('Teen Talwar', 'historic', 'karachi'), 'visit_monument'],
    [visit('Tank Chok', 'historic'), 'visit_display'],
    [visit('Aabpara Chowk', 'historic'), 'visit_monument'],
    [visit('DHA V Gate 1', 'historic'), 'visit_gate'],
    [visit('Sujan Singh Haveli', 'historic'), 'visit_haveli'],
    [visit('Giri Complex of Monuments', 'attraction'), 'visit_ruins'],
    [visit('Khanpur Cave', 'attraction'), 'visit_hills'],
    [visit('Bruti waterfalls & ponds (do not litter!)', 'attraction'), 'visit_waterfall'],
    [visit('Saidpur Village', 'historic'), 'visit_village'],
    [visit('Hazrat Hafiz Noor Mohammad', 'historic'), 'visit_shrine'],
    [visit('Bukhari Park', 'park'), 'visit_park'],
    [visit('Taxila Museum', 'museum'), 'visit_museum'],
    [visit('Descom Wedding Hall', 'attraction'), 'food_buffet'],
    [visit('Port Grand', 'attraction', 'karachi'), 'food_street'],
    [eat('Burns Road Food Street'), 'food_street'],
    // Homes and businesses listed as attractions by mistake: no photo rather than a wrong one.
    [visit('DHA IV: Riverside View South Block', 'attraction'), null],
    [visit('Kamran Home', 'attraction'), null],
    [visit('Faizan Enterprises', 'historic', 'karachi'), null],
    [need('ADIALA JAIL', 'police'), 'need_prison'],
    [need('Jail Chowrangi Police Station', 'police'), 'need_police'],
    [{ category: 'visit', name: 'Jail Chowrangi Street Market For Traveling Bags', kind: 'marketplace', city: 'karachi' }, 'visit_bazaar'],
    [need('Jail Road Pharmacy', 'pharmacy'), 'need_pharmacy'],
    [need('Jamia Masjid', 'place_of_worship'), 'need_mosque'],
    [need('St. Patrick Cathedral', 'place_of_worship'), 'visit_church'],
    [need('Imambargah Ali', 'place_of_worship'), 'need_imambargah'],
    [need('Parsi Dar-e-Meher', 'place_of_worship'), 'visit_temple'],
    [need('Meezan Bank', 'bank'), 'need_bank'],
    [need('HBL ATM', 'atm'), 'need_atm'],
    [need('Chughtai Lab', 'clinic'), 'need_lab'],
    [need('Smile Dental Clinic', 'clinic'), 'need_dental'],
    [need('Al-Shifa Eye Hospital', 'hospital'), 'need_eye'],
    [need('Attock Petroleum', 'fuel'), 'need_fuel'],
    [need('Super CNG Station', 'fuel'), 'need_cng'],
  ] as [PhotoSubject, string | null][])('%j shows %s', (place, expected) => {
    expect(placePhotoKey(place)).toBe(expected);
  });

  it('big groups have several photos, spread across places, and each place always gets the same one', () => {
    expect(PHOTO_VARIANTS.need_mosque).toBeGreaterThanOrEqual(3);
    for (const [key, n] of Object.entries(PHOTO_VARIANTS)) {
      for (let v = 2; v <= (n ?? 1); v++) expect(PHOTOS[`${key}_${v}` as keyof typeof PHOTOS]).toBeTruthy();
    }
    const mosques = Array.from({ length: 60 }, (_, i) => ({ id: `osm:node/${1000 + i}`, category: 'need' as const, kind: 'place_of_worship', name: 'Jamia Masjid' }));
    const files = mosques.map((m) => placePhotoFile(m)?.file);
    expect(new Set(files).size).toBe(PHOTO_VARIANTS.need_mosque);
    expect(placePhotoFile(mosques[7])?.file).toBe(files[7]);
    expect(placePhotoFile({ category: 'visit', kind: 'attraction', name: 'Kamran Home' })).toBeNull();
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
    await renderWithApp(<Illustration place={{ category: 'eat', kind: 'cafe', name: "Dunkin' Donuts" }} width={214} height={128} />);
    expect(screen.getByTestId('sample-photo-food_donuts')).toBeTruthy();
    expect(screen.getByText('Sample photo')).toBeTruthy();
    expect(screen.getByLabelText('Sample photo, not of this place')).toBeTruthy();
  });

  it('a place that says nothing about itself shows its category icon, not a photo of something else', async () => {
    await renderWithApp(<Illustration place={{ category: 'visit', kind: 'attraction', name: 'DHA IV: Riverside View South Block' }} width={300} height={200} />);
    expect(screen.getByTestId('no-photo', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Sample photo')).toBeNull();
  });

  it('small list thumbnails keep the label for screen readers', async () => {
    await renderWithApp(<Illustration place={{ category: 'need', kind: 'fuel', name: 'Attock Petroleum' }} width={96} height={104} />);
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
