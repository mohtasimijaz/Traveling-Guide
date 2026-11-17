import { describe, expect, it, vi } from 'vitest';
import { googleCall, handle, parseRequest, toPlaces, TYPES, type Deps } from '../supabase/functions/google-places/index';

const RWP = { lat: 33.596, lng: 73.053 };
const googleAnswer = {
  places: [
    { id: 'ChIJ1', displayName: { text: 'Savour Foods' }, location: { latitude: 33.5962, longitude: 73.0531 }, types: ['restaurant', 'food'], primaryType: 'restaurant', formattedAddress: 'Saddar, Rawalpindi' },
    { id: 'ChIJ2', displayName: { text: 'Habib Bank' }, location: { latitude: 33.597, longitude: 73.054 }, types: ['bank'] },
    { id: 'broken', displayName: {}, location: { latitude: 'x' } },
  ],
};

function deps(over: Partial<Deps> = {}): Deps & { fetch: ReturnType<typeof vi.fn> } {
  return {
    apiKey: 'test-key',
    takeQuota: vi.fn(async () => true),
    fetch: vi.fn(async () => ({ ok: true, status: 200, json: async () => googleAnswer })),
    ...over,
  } as Deps & { fetch: ReturnType<typeof vi.fn> };
}

describe('requests from the app', () => {
  it('accepts nearby and search requests inside Pakistan', () => {
    expect(parseRequest({ mode: 'nearby', ...RWP, radius: 3000, category: 'eat' })).toEqual({ mode: 'nearby', ...RWP, radius: 3000, category: 'eat' });
    expect(parseRequest({ mode: 'search', ...RWP, query: '  Savour  ' })).toMatchObject({ mode: 'search', query: 'Savour' });
  });

  it.each([
    ['no body', null],
    ['unknown mode', { mode: 'details', ...RWP }],
    ['outside Pakistan (Dubai)', { mode: 'nearby', lat: 25.2, lng: 55.27 }],
    ['huge radius', { mode: 'nearby', ...RWP, radius: 50000 }],
    ['tiny radius', { mode: 'nearby', ...RWP, radius: 10 }],
    ['one-letter search', { mode: 'search', ...RWP, query: 'a' }],
    ['no position', { mode: 'search', query: 'savour' }],
  ])('refuses %s', (_n, body) => expect(parseRequest(body)).toBeNull());

  it('drops an unknown category instead of failing', () => {
    expect(parseRequest({ mode: 'nearby', ...RWP, category: 'casino' })?.category).toBeUndefined();
  });
});

describe('the call to Google', () => {
  it('asks for the nearest places of the tab’s types, within the radius', () => {
    const c = googleCall({ mode: 'nearby', ...RWP, radius: 2500, category: 'need' });
    expect(c.url).toBe('https://places.googleapis.com/v1/places:searchNearby');
    expect(c.body).toMatchObject({ includedTypes: TYPES.need, rankPreference: 'DISTANCE', maxResultCount: 20, locationRestriction: { circle: { radius: 2500 } }, regionCode: 'pk' });
  });

  it('searches by text with a preference for places near the user', () => {
    const c = googleCall({ mode: 'search', ...RWP, query: 'nihari' });
    expect(c.url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(c.body).toMatchObject({ textQuery: 'nihari', locationBias: { circle: { radius: 30000 } } });
  });

  it('sends the key in a header, never in the address, and asks only for the cheaper fields', async () => {
    const d = deps();
    await handle({ mode: 'nearby', ...RWP }, d);
    const [url, init] = d.fetch.mock.calls[0];
    expect(url).not.toContain('test-key');
    expect(init.headers['X-Goog-Api-Key']).toBe('test-key');
    expect(init.headers['X-Goog-FieldMask']).toBe('places.id,places.displayName,places.location,places.types,places.primaryType,places.formattedAddress');
    expect(init.headers['X-Goog-FieldMask']).not.toMatch(/rating|photos|reviews|openingHours|priceLevel/);
  });
});

describe('the answer to the app', () => {
  it('keeps only usable places with the fields the app needs', () => {
    expect(toPlaces(googleAnswer)).toEqual([
      { id: 'ChIJ1', name: 'Savour Foods', lat: 33.5962, lng: 73.0531, types: ['restaurant', 'food'], primaryType: 'restaurant', address: 'Saddar, Rawalpindi' },
      { id: 'ChIJ2', name: 'Habib Bank', lat: 33.597, lng: 73.054, types: ['bank'], primaryType: undefined, address: undefined },
    ]);
    expect(toPlaces(null)).toEqual([]);
    expect(toPlaces({ places: 'nope' })).toEqual([]);
  });

  it('returns places when everything is in order', async () => {
    const r = await handle({ mode: 'nearby', ...RWP, category: 'eat' }, deps());
    expect(r.status).toBe(200);
    expect(r.json.places.map((p) => p.name)).toEqual(['Savour Foods', 'Habib Bank']);
    expect(r.json.reason).toBeUndefined();
  });

  it('never calls Google once the daily cap is used up', async () => {
    const d = deps({ takeQuota: vi.fn(async () => false) });
    expect((await handle({ mode: 'nearby', ...RWP }, d)).json).toEqual({ places: [], reason: 'cap' });
    expect(d.fetch).not.toHaveBeenCalled();
  });

  it('does nothing (and spends nothing) before the key is set', async () => {
    const d = deps({ apiKey: '' });
    expect((await handle({ mode: 'nearby', ...RWP }, d)).json.reason).toBe('not_configured');
    expect(d.takeQuota).not.toHaveBeenCalled();
    expect(d.fetch).not.toHaveBeenCalled();
  });

  it('refuses bad requests without spending any allowance', async () => {
    const d = deps();
    expect((await handle({ mode: 'nearby', lat: 25.2, lng: 55.27 }, d)).status).toBe(400);
    expect(d.takeQuota).not.toHaveBeenCalled();
  });

  it('answers "no places" when Google fails or is unreachable, so the app simply carries on', async () => {
    expect((await handle({ mode: 'nearby', ...RWP }, deps({ fetch: vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) })) }))).json).toEqual({ places: [], reason: 'google_error' });
    expect((await handle({ mode: 'nearby', ...RWP }, deps({ fetch: vi.fn(async () => { throw new Error('network'); }) }))).json).toEqual({ places: [], reason: 'google_error' });
  });
});
