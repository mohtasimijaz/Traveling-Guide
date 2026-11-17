import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AreaPicker } from '@/components/Controls';
import { parseCatalog } from '@/lib/catalogRows';
import { BUILT_IN_CATALOG, setCatalog } from '@/lib/regions';
import type { Place } from '@/lib/types';
import { makePlace, renderWithApp } from '../test-utils/helpers';

jest.mock('@/services/places', () => ({ placesService: { search: jest.fn(async () => []) } }));
const { placesService } = jest.requireMock('@/services/places');

const TWIN = { location: { coords: { lat: 33.6, lng: 73.06 }, label: 'Linear Commercial', region: 'twin', city: 'rawalpindi', source: 'gps', permission: 'granted' } };

const faisal = makePlace({ id: 'osm:way/1', name: 'Faisal Mosque', category: 'visit', kind: 'attraction', area: 'E-7', city: 'islamabad', lat: 33.7295, lng: 73.0375 });
const centaurus = makePlace({ id: 'osm:way/2', name: 'Centaurus Mall', category: 'visit', kind: 'mall', area: 'F-8', city: 'islamabad', lat: 33.7077, lng: 73.0498 });
const karachiFaisal = makePlace({ id: 'osm:way/3', name: 'Faisal Mosque Karachi', category: 'visit', kind: 'attraction', area: 'PECHS', city: 'karachi', lat: 24.87, lng: 67.06 });
const unlabelledPindi = makePlace({ id: 'osm:node/4', name: 'Faisal Tikka', area: undefined, city: undefined, lat: 33.6, lng: 73.05 });

async function openAndType(text: string, over: Record<string, unknown> = TWIN) {
  const onPick = jest.fn();
  await renderWithApp(<AreaPicker visible onClose={() => {}} onPick={onPick} />, over);
  await fireEvent.changeText(screen.getByTestId('search-input'), text);
  return onPick;
}

beforeEach(() => {
  jest.clearAllMocks();
  setCatalog(null);
});

describe('searching for a place in "Choose your area"', () => {
  it('shows a search box for the selected city', async () => {
    await renderWithApp(<AreaPicker visible onClose={() => {}} onPick={() => {}} />, TWIN);
    expect(screen.getByPlaceholderText('Search any place or area in Islamabad & Rawalpindi')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('region-karachi'));
    expect(screen.getByPlaceholderText('Search any place or area in Karachi')).toBeTruthy();
  });

  it('finds places from the database in that city only, and moves the user there when picked', async () => {
    placesService.search.mockResolvedValue([faisal, karachiFaisal, unlabelledPindi]);
    const onPick = await openAndType('faisal');
    expect(await screen.findByTestId('place-osm:way/1')).toBeTruthy();
    expect(screen.getByText('E-7, Islamabad')).toBeTruthy();
    // Unlabelled places count when they lie inside the city.
    expect(screen.getByTestId('place-osm:node/4')).toBeTruthy();
    expect(screen.queryByTestId('place-osm:way/3')).toBeNull();
    // The search runs around the city's start point (F-7), not the phone.
    expect(placesService.search).toHaveBeenCalledWith('faisal', { lat: 33.7205, lng: 73.0552 });
    await fireEvent.press(screen.getByTestId('place-osm:way/1'));
    expect(onPick).toHaveBeenCalledWith({ name: 'Faisal Mosque', nameUr: 'Faisal Mosque', lat: 33.7295, lng: 73.0375, city: 'islamabad' });
  });

  it('lists matching areas first, straight away, then places', async () => {
    placesService.search.mockResolvedValue([centaurus]);
    const onPick = await openAndType('F-8');
    expect(screen.getByText('AREAS')).toBeTruthy();
    expect(screen.getByTestId('area-F-8')).toBeTruthy();
    expect(await screen.findByText('PLACES')).toBeTruthy();
    expect(screen.getByTestId('place-osm:way/2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('area-F-8'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'F-8', city: 'islamabad' }));
  });

  it('searches the other city when the user switches tab', async () => {
    placesService.search.mockImplementation(async (_q: string, at: { lat: number }) => (at.lat < 30 ? [karachiFaisal] : [faisal]));
    await openAndType('faisal');
    expect(await screen.findByTestId('place-osm:way/1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('region-karachi'));
    expect(await screen.findByTestId('place-osm:way/3')).toBeTruthy();
    expect(screen.queryByTestId('place-osm:way/1')).toBeNull();
    expect(placesService.search).toHaveBeenLastCalledWith('faisal', { lat: 24.8607, lng: 67.0292 });
  });

  it('says so when nothing matches, and shows the area list again when cleared', async () => {
    placesService.search.mockResolvedValue([karachiFaisal]);
    await openAndType('zzzz');
    expect(await screen.findByText('No place with that name in Islamabad & Rawalpindi yet.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('search-input'), '');
    expect(screen.getByText('ISLAMABAD')).toBeTruthy();
    expect(screen.getByTestId('area-Blue Area')).toBeTruthy();
  });

  it('waits for two letters and survives a failed search', async () => {
    placesService.search.mockRejectedValue(new Error('offline'));
    // One letter: matching areas show at once (F-6, F-7…), but the database isn't asked yet.
    await openAndType('f');
    expect(screen.getByTestId('area-F-7')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 500));
    expect(placesService.search).not.toHaveBeenCalled();
    expect(screen.queryByTestId('area-search-status')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('search-input'), 'faisal');
    expect(screen.getByText('Searching…')).toBeTruthy();
    expect(await screen.findByText('No place with that name in Islamabad & Rawalpindi yet.')).toBeTruthy();
  });

  it('works the same for a city added to the database later', async () => {
    const extra = parseCatalog(
      [{ id: 'lahore', name: 'Lahore', name_ur: 'لاہور' }],
      [{ id: 'lahore', region_id: 'lahore', name: 'Lahore', center_lat: 31.52, center_lng: 74.36, south: 31.3, west: 74.1, north: 31.7, east: 74.6, areas: [{ name: 'Gulberg', lat: 31.51, lng: 74.35 }] }]
    )!;
    setCatalog({ regions: [...BUILT_IN_CATALOG.regions, ...extra.regions], cities: [...BUILT_IN_CATALOG.cities, ...extra.cities] });
    const badshahi: Place = makePlace({ id: 'osm:way/9', name: 'Badshahi Mosque', category: 'visit', kind: 'attraction', area: 'Walled City', city: 'lahore', lat: 31.588, lng: 74.31 });
    placesService.search.mockResolvedValue([badshahi, faisal]);
    const onPick = jest.fn();
    await renderWithApp(<AreaPicker visible onClose={() => {}} onPick={onPick} />, TWIN);
    await fireEvent.press(screen.getByTestId('region-lahore'));
    await fireEvent.changeText(screen.getByTestId('search-input'), 'mosque');
    await fireEvent.press(await screen.findByTestId('place-osm:way/9'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Badshahi Mosque', city: 'lahore' }));
    expect(screen.queryByTestId('place-osm:way/1')).toBeNull();
    setCatalog(null);
  });
});

describe('placesService is asked only after typing pauses', () => {
  it('debounces quick typing into one search', async () => {
    placesService.search.mockResolvedValue([faisal]);
    await openAndType('fa');
    await fireEvent.changeText(screen.getByTestId('search-input'), 'fai');
    await fireEvent.changeText(screen.getByTestId('search-input'), 'faisal');
    await waitFor(() => expect(placesService.search).toHaveBeenCalledTimes(1));
    expect(placesService.search).toHaveBeenCalledWith('faisal', expect.anything());
  });
});
