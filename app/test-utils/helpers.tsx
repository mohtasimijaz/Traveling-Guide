import { render } from '@testing-library/react-native';
import React from 'react';
import { translate, type Lang } from '@/lib/i18n';
import type { Place } from '@/lib/types';
import { AppContextForTests } from '@/state/AppContext';

export function makePlace(over: Partial<Place> = {}): Place {
  return {
    id: 'osm:node/1',
    name: 'Saddar Biryani Corner',
    category: 'eat',
    kind: 'restaurant',
    cuisine: 'biryani',
    area: 'Saddar',
    lat: 24.8607,
    lng: 67.0292,
    priceBand: 1,
    priceStatus: 'estimated',
    source: 'osm',
    ...over,
  };
}

export function fakeApp(over: Record<string, unknown> = {}) {
  const lang = (over.lang as Lang) ?? 'en';
  return {
    ready: true,
    lang,
    setLang: jest.fn(),
    themeMode: 'system',
    scheme: 'light',
    setThemeMode: jest.fn(),
    t: (k: any, v?: any) => translate(lang, k, v),
    onboarded: true,
    consent: true,
    completeOnboarding: jest.fn(async () => {}),
    location: { coords: { lat: 24.8607, lng: 67.0292 }, label: 'Saddar', region: 'karachi', city: 'karachi', source: 'gps', permission: 'granted' },
    refreshLocation: jest.fn(async () => {}),
    enableLocation: jest.fn(async () => 'granted'),
    chooseArea: jest.fn(),
    chooseRegion: jest.fn(),
    favorites: [],
    isFavorite: () => false,
    toggleFavorite: jest.fn(),
    session: null,
    track: jest.fn(),
    ...over,
  };
}

/** Renders inside a fake app context. Testing Library 14 renders asynchronously, so await it. */
export async function renderWithApp(ui: React.ReactElement, over: Record<string, unknown> = {}) {
  const app = fakeApp(over);
  const utils = await render(<AppContextForTests.Provider value={app as any}>{ui}</AppContextForTests.Provider>);
  return { ...utils, app };
}
