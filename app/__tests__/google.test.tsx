import { screen } from '@testing-library/react-native';
import React from 'react';
import { KindLabel } from '@/components/PlaceBits';
import { googleToPlace, mergeGoogle, sameName, type GooglePlaceRow } from '@/lib/google';
import { googleMapsDirectionsUrl } from '@/lib/navigation';
import type { KeyValueStorage } from '@/lib/tracking';
import type { Place } from '@/lib/types';
import { PlacesService } from '@/services/placesService';
import { makePlace, renderWithApp } from '../test-utils/helpers';

const RWP = { lat: 33.596, lng: 73.053 };
const north = (m: number) => ({ lat: RWP.lat + m / 111320, lng: RWP.lng });

const g = (over: Partial<GooglePlaceRow> = {}): GooglePlaceRow => ({ id: 'ChIJabc', name: 'Savour Foods', ...RWP, types: ['restaurant', 'food'], primaryType: 'restaurant', address: 'Saddar, Rawalpindi', ...over });

describe('Google places in the app', () => {
  it('become app places marked as from Google, with our own labels and price estimate', () => {
    const p = googleToPlace(g())!;
    expect(p).toMatchObject({ id: 'google:ChIJabc', googleId: 'ChIJabc', name: 'Savour Foods', category: 'eat', kind: 'restaurant', city: 'rawalpindi', source: 'google', address: 'Saddar, Rawalpindi' });
    expect(p.area).toBeTruthy();
    expect(p.priceStatus).toBe('estimated');
  });

  it.each([
    [{ primaryType: 'fast_food_restaurant', types: [] }, 'eat', 'fast_food'],
    [{ primaryType: 'lodging', types: [] }, 'stay', 'hotel'],
    [{ primaryType: undefined, types: ['point_of_interest', 'mosque'] }, 'need', 'place_of_worship'],
    [{ primaryType: 'shopping_mall', types: [] }, 'visit', 'mall'],
    [{ primaryType: 'atm', types: [] }, 'need', 'atm'],
  ])('sorts %o into the right tab', (over, category, kind) => {
    expect(googleToPlace(g(over as Partial<GooglePlaceRow>))).toMatchObject({ category, kind });
  });

  it('skips Google results the app has no tab for, or that are broken', () => {
    expect(googleToPlace(g({ primaryType: 'car_wash', types: ['car_wash'] }))).toBeNull();
    expect(googleToPlace(g({ name: '' }))).toBeNull();
    expect(googleToPlace(g({ lat: Number.NaN }))).toBeNull();
  });

  it('recognises the same place under slightly different names', () => {
    expect(sameName('Savour Foods', 'Savour Foods Saddar')).toBe(true);
    expect(sameName('Habib Bank Limited', 'HBL Habib Bank')).toBe(true);
    expect(sameName('Savour Foods', 'Kabul Restaurant')).toBe(false);
  });

  it("adds only places we don't already have, and keeps our own copy", () => {
    const own = [makePlace({ id: 'osm:1', name: 'Savour Foods', ...RWP })];
    const google = [googleToPlace(g({ name: 'Savour Foods Saddar' }))!, googleToPlace(g({ id: 'ChIJnew', name: 'Kashmiri Tea Stall', ...north(60) }))!];
    expect(mergeGoogle(own, google).map((p) => p.id)).toEqual(['osm:1', 'google:ChIJnew']);
    // Same name far away is a different branch.
    expect(mergeGoogle(own, [googleToPlace(g({ id: 'ChIJfar', ...north(2000) }))!])).toHaveLength(2);
  });

  it("navigates to Google's exact place", () => {
    const url = googleMapsDirectionsUrl(googleToPlace(g())!, 'walk');
    expect(url).toContain('destination_place_id=ChIJabc');
    expect(url).toContain('travelmode=walking');
    expect(googleMapsDirectionsUrl(makePlace())).not.toContain('destination_place_id');
  });

  it("shows Google's credit on its places only", async () => {
    await renderWithApp(<KindLabel place={googleToPlace(g())!} />);
    expect(screen.getByTestId('google-mark')).toHaveTextContent('Google Maps');
    await renderWithApp(<KindLabel place={makePlace()} />);
    expect(screen.queryByTestId('google-mark')).toBeNull();
  });
});

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}

const dbRow = (id: string, name: string, at = RWP) => ({ id, name, category: 'eat', kind: 'restaurant', lat: at.lat, lng: at.lng, price_status: 'estimated' });
const sbWith = (rows: unknown[] | 'fail') => ({ rpc: jest.fn(async () => (rows === 'fail' ? { data: null, error: { message: 'down' } } : { data: rows, error: null })) }) as any;

function service(rows: unknown[] | 'fail', google: { nearby?: jest.Mock; search?: jest.Mock }, storage = memoryStorage()) {
  const g = { nearby: google.nearby ?? jest.fn(async () => []), search: google.search ?? jest.fn(async () => []) };
  const svc = new PlacesService({
    getSupabase: () => sbWith(rows),
    fetchJson: jest.fn(async () => ({ elements: [] })) as any,
    overpassEndpoints: [],
    photonUrl: 'p',
    storage,
    retryDelayMs: 0,
    google: g,
  });
  return { svc, g, storage };
}

describe('when the app asks Google', () => {
  const kashmiri = googleToPlace(g({ id: 'ChIJk', name: 'Kashmiri Tea Stall', ...north(50), primaryType: 'cafe', types: ['cafe'] }))!;

  it("doesn't ask Google where our own data is rich", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => dbRow(`p${i}`, `Place ${i}`, north(i * 50)));
    const { svc, g: google } = service(rows, {});
    const r = await svc.nearby({ center: RWP, radiusM: 3000, category: 'eat' });
    expect(r.places).toHaveLength(12);
    expect(google.nearby).not.toHaveBeenCalled();
  });

  it('fills in from Google where few of our places are close by, without duplicates', async () => {
    const rows = [dbRow('own1', 'Savour Foods'), dbRow('far', 'Far Place', north(5000))];
    const nearby = jest.fn(async () => [googleToPlace(g({ name: 'Savour Foods' }))!, kashmiri]);
    const { svc } = service(rows, { nearby });
    const r = await svc.nearby({ center: RWP, radiusM: 10000, category: 'eat' });
    expect(nearby).toHaveBeenCalledWith(RWP, 10000, 'eat');
    expect(r.places.map((p) => p.id)).toEqual(['own1', 'far', 'google:ChIJk']);
  });

  it('shows Google places if our own sources fail, and fails only when everything fails', async () => {
    const { svc } = service('fail', { nearby: jest.fn(async () => [kashmiri]) });
    expect((await svc.nearby({ center: RWP, radiusM: 3000 })).places.map((p) => p.id)).toEqual(['google:ChIJk']);
    const { svc: broken } = service('fail', { nearby: jest.fn(async () => { throw new Error('google down'); }) });
    // Database, live map servers and Google all failed: an error, so the screen offers "Try again".
    await expect(broken.nearby({ center: RWP, radiusM: 3000 })).rejects.toThrow();
  });

  it('keeps going without Google when Google is unavailable', async () => {
    const { svc } = service([dbRow('own1', 'Savour Foods')], { nearby: jest.fn(async () => { throw new Error('cap'); }) });
    expect((await svc.nearby({ center: RWP, radiusM: 3000 })).places.map((p) => p.id)).toEqual(['own1']);
  });

  it('never saves Google places in the offline cache', async () => {
    const { svc, storage } = service([dbRow('own1', 'Savour Foods')], { nearby: jest.fn(async () => [kashmiri]) });
    await svc.nearby({ center: RWP, radiusM: 3000 });
    await new Promise((r) => setTimeout(r, 0));
    const saved = [...storage.data.entries()].filter(([k]) => !k.endsWith('index'));
    expect(saved.length).toBe(1);
    expect(saved[0][1]).toContain('own1');
    expect(saved[0][1]).not.toContain('google:');
  });

  it('asks Google once per area, not on every screen visit', async () => {
    const nearby = jest.fn(async () => [kashmiri]);
    const { svc } = service([], { nearby });
    await svc.nearby({ center: RWP, radiusM: 3000 });
    await svc.nearby({ center: RWP, radiusM: 3000 });
    expect(nearby).toHaveBeenCalledTimes(1);
  });

  it('adds Google matches to a name search that finds little', async () => {
    const search = jest.fn(async () => [googleToPlace(g({ id: 'ChIJm', name: 'Mughal Darbar', primaryType: 'restaurant' }))!]);
    const { svc } = service([], { search });
    const r = await svc.search('mughal darbar', RWP);
    expect(search).toHaveBeenCalledWith('mughal darbar', RWP);
    expect(r.map((p) => p.id)).toContain('google:ChIJm');
    expect(svc.getKnown('google:ChIJm')?.name).toBe('Mughal Darbar');
  });

  it("doesn't ask Google when our own search already finds plenty", async () => {
    const search = jest.fn(async () => [] as Place[]);
    const sb = { rpc: jest.fn(async () => ({ data: Array.from({ length: 8 }, (_, i) => dbRow(`s${i}`, `Savour Foods ${i}`, north(i * 30))), error: null })) } as any;
    const svc = new PlacesService({ getSupabase: () => sb, fetchJson: jest.fn(async () => ({ features: [] })) as any, overpassEndpoints: [], photonUrl: 'p', google: { nearby: jest.fn(), search } });
    expect((await svc.search('savour', RWP)).length).toBe(8);
    expect(search).not.toHaveBeenCalled();
  });
});
