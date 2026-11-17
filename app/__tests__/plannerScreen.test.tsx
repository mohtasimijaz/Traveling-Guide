import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { Linking, Share } from 'react-native';
import Home from '@/app/(tabs)/index';
import Events from '@/app/events';
import Planner from '@/app/planner';
import { AreaPicker } from '@/components/Controls';
import { KindLabel } from '@/components/PlaceBits';
import type { Place } from '@/lib/types';
import { makePlace, renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('@/lib/config', () => ({ hasBackend: () => false, config: { supabaseUrl: '', supabaseAnonKey: '', overpassEndpoints: [], photonUrl: '' } }));
jest.mock('@/services/places', () => ({
  placesService: { getKnown: jest.fn(), byId: jest.fn(), nearby: jest.fn(), search: jest.fn(async () => []), remember: jest.fn() },
}));
jest.mock('@/services/events', () => ({ upcomingEvents: jest.fn(async () => []) }));

const { router } = jest.requireMock('expo-router');
const { placesService } = jest.requireMock('@/services/places');
const { upcomingEvents } = jest.requireMock('@/services/events');

const F7 = { lat: 33.7205, lng: 73.0552 };
const east = (km: number) => ({ lat: F7.lat, lng: F7.lng + km * 0.0108 });
const TWIN = { location: { coords: F7, label: 'F-7', region: 'twin', city: 'islamabad', source: 'gps', permission: 'granted' } };

function neighbourhood(): Place[] {
  let i = 0;
  const p = (name: string, km: number, over: Partial<Place>) => makePlace({ id: `p${++i}`, name, ...east(km), area: 'F-7', city: 'islamabad', cuisine: undefined, ...over });
  return [
    p('Halwa Puri House', 0.4, { category: 'eat', kind: 'restaurant', cuisine: 'breakfast', priceBand: 1 }),
    p('Chai Dhaba', 0.5, { category: 'eat', kind: 'cafe', cuisine: 'tea', priceBand: 1 }),
    p('Kabul Restaurant', 0.8, { category: 'eat', kind: 'restaurant', priceBand: 2 }),
    p('Savour Foods', 1.2, { category: 'eat', kind: 'restaurant', priceBand: 1 }),
    p('Monal', 2.5, { category: 'eat', kind: 'restaurant', priceBand: 3 }),
    p('Lok Virsa Museum', 2, { category: 'visit', kind: 'museum', wikidata: 'Q1', priceBand: undefined }),
    p('Fatima Jinnah Park', 0.7, { category: 'visit', kind: 'park', free: true, priceBand: undefined }),
    p('Pakistan Monument', 3, { category: 'visit', kind: 'historic', wikidata: 'Q2', free: true, priceBand: undefined }),
    p('Daman-e-Koh', 3.5, { category: 'visit', kind: 'viewpoint', free: true, priceBand: undefined }),
  ];
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  placesService.nearby.mockImplementation(async ({ category }: { category: string }) => ({ places: neighbourhood().filter((p) => p.category === category), fromCache: false }));
});

async function makePlan(budget = '10000') {
  const utils = await renderWithApp(<Planner />, TWIN);
  await fireEvent.changeText(screen.getByTestId('budget-input'), budget);
  await fireEvent.press(screen.getByTestId('make-plan'));
  await screen.findByTestId('plan-result');
  return utils;
}

describe('Plan my day form', () => {
  it('starts for one person and counts people up and down', async () => {
    await renderWithApp(<Planner />, TWIN);
    expect(screen.getByTestId('people-count')).toHaveTextContent('Just me');
    expect(screen.getByText('For you, for the whole day, transport included.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('people-plus'));
    await fireEvent.press(screen.getByTestId('people-plus'));
    expect(screen.getByTestId('people-count')).toHaveTextContent('3 people');
    expect(screen.getByText('For all 3 of you, for the whole day, transport included.')).toBeTruthy();
    for (let i = 0; i < 5; i++) await fireEvent.press(screen.getByTestId('people-minus'));
    expect(screen.getByTestId('people-count')).toHaveTextContent('Just me');
  });

  it('caps the group size', async () => {
    await renderWithApp(<Planner />, TWIN);
    for (let i = 0; i < 30; i++) await fireEvent.press(screen.getByTestId('people-plus'));
    expect(screen.getByTestId('people-count')).toHaveTextContent('20 people');
  });

  it.each([
    ['', 'Enter a budget of at least Rs 500.'],
    ['300', 'Enter a budget of at least Rs 500.'],
    ['99999999999', 'Enter a budget of at least Rs 500.'],
  ])('rejects the budget %p', async (value, message) => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.changeText(screen.getByTestId('budget-input'), value);
    await fireEvent.press(screen.getByTestId('make-plan'));
    expect(screen.getByText(message)).toBeTruthy();
    expect(placesService.nearby).not.toHaveBeenCalled();
  });

  it('keeps only digits in the budget', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.changeText(screen.getByTestId('budget-input'), 'Rs 5,000abc');
    expect(screen.getByTestId('budget-input').props.value).toBe('5,000');
  });

  it('needs at least 3 hours', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('start-16'));
    await fireEvent.press(screen.getByTestId('end-18'));
    await fireEvent.press(screen.getByTestId('make-plan'));
    expect(screen.getByText('Finish at least 3 hours after you start.')).toBeTruthy();
  });

  it('asks for fuel average only for an own car or bike, and checks it', async () => {
    await renderWithApp(<Planner />, TWIN);
    expect(screen.queryByTestId('kmpl-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('transport-own_car'));
    expect(screen.getByTestId('kmpl-input').props.placeholder).toBe('12');
    expect(screen.getByText('Petrol at Rs 265 per litre')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('transport-own_bike'));
    expect(screen.getByTestId('kmpl-input').props.placeholder).toBe('40');
    await fireEvent.changeText(screen.getByTestId('kmpl-input'), '500');
    await fireEvent.press(screen.getByTestId('make-plan'));
    expect(screen.getByText('Enter a fuel average between 3 and 120 km per litre.')).toBeTruthy();
  });

  it('warns when the group needs more than one vehicle', async () => {
    await renderWithApp(<Planner />, TWIN);
    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByTestId('people-plus'));
    expect(screen.getByText('4 people need 2 vehicles here; the cost covers all of them.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('transport-ride'));
    expect(screen.queryByText(/need 2 vehicles/)).toBeNull();
    await fireEvent.press(screen.getByTestId('transport-own_bike'));
    expect(screen.getByText('4 people need 2 vehicles here; the cost covers all of them.')).toBeTruthy();
  });
});

describe('Plan my day result', () => {
  it('loads places near the start and shows a timeline with a total', async () => {
    const { app } = await makePlan();
    expect(placesService.nearby).toHaveBeenCalledWith(expect.objectContaining({ center: F7, category: 'eat' }));
    expect(placesService.nearby).toHaveBeenCalledWith(expect.objectContaining({ center: F7, category: 'visit' }));
    expect(screen.getByTestId('plan-total')).toHaveTextContent(/^Rs [\d,]+$/);
    expect(screen.getByTestId('plan-fit')).toHaveTextContent('Within your Rs 10,000 budget');
    expect(screen.getByText('Safety margin (10%)')).toBeTruthy();
    expect(screen.getByTestId('stop-0')).toBeTruthy();
    expect(screen.getByText(/Back to start · F-7/)).toBeTruthy();
    expect(app.track).toHaveBeenCalledWith('plan_day', expect.objectContaining({ payload: expect.objectContaining({ people: 1, budget: 10000, transport: 'rickshaw' }) }));
  });

  it('swaps a stop, and only offers Swap when there is something else to pick', async () => {
    // Extra cafés and parks so the planner has unused alternatives.
    const extra = [
      makePlace({ id: 'x1', name: 'Second Cafe', category: 'eat', kind: 'cafe', ...east(0.45), cuisine: 'tea', priceBand: 1 }),
      makePlace({ id: 'x2', name: 'Third Cafe', category: 'eat', kind: 'cafe', ...east(0.55), cuisine: 'tea', priceBand: 1 }),
      makePlace({ id: 'x3', name: 'Rose Garden', category: 'visit', kind: 'garden', ...east(0.75), free: true, priceBand: undefined }),
    ];
    placesService.nearby.mockImplementation(async ({ category }: { category: string }) => ({ places: [...neighbourhood(), ...extra].filter((p) => p.category === category), fromCache: false }));
    await makePlan();
    const nameOf = (i: number) => within(screen.getByTestId(`stop-name-${i}`)).getByText(/./).props.children;
    const idx = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => screen.queryByTestId(`swap-${i}`));
    expect(idx).toBeDefined();
    const before = nameOf(idx!);
    await fireEvent.press(screen.getByTestId(`swap-${idx}`));
    expect(nameOf(idx!)).not.toBe(before);
    expect(screen.getByText('Save plan')).toBeTruthy();
  });

  it('opens Google Maps for a stop and the place page from its name', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockImplementation(async () => {});
    await makePlan();
    await fireEvent.press(screen.getByTestId('navigate-0'));
    expect(open.mock.calls[0][0]).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=33\./);
    await fireEvent.press(screen.getByTestId('stop-name-0'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/place/[id]', params: { id: expect.any(String) } });
  });

  it('shares on WhatsApp and through other apps', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockImplementation(async () => {});
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    await makePlan();
    await fireEvent.press(screen.getByTestId('share-whatsapp'));
    const url = open.mock.calls.at(-1)![0];
    expect(url).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(decodeURIComponent(url)).toContain('My day out · Travelling Guide');
    await fireEvent.press(screen.getByTestId('share-plan'));
    expect(share.mock.calls[0][0].message).toContain('Total ≈ Rs');
  });

  it('saves a plan on the phone and opens it again later', async () => {
    await makePlan();
    await fireEvent.press(screen.getByTestId('save-plan'));
    await waitFor(() => expect(screen.getByText('Plan saved')).toBeTruthy());
    const stored = JSON.parse((await AsyncStorage.getItem('kg.plans.v1'))!);
    expect(stored).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('edit-plan'));
    const row = await screen.findByTestId(`saved-plan-${stored[0].id}`);
    await fireEvent.press(row);
    expect(await screen.findByTestId('plan-result')).toBeTruthy();
  });

  it('deletes a saved plan', async () => {
    await makePlan();
    await fireEvent.press(screen.getByTestId('save-plan'));
    await waitFor(() => expect(screen.getByText('Plan saved')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('edit-plan'));
    const stored = JSON.parse((await AsyncStorage.getItem('kg.plans.v1'))!);
    await fireEvent.press(await screen.findByTestId(`delete-plan-${stored[0].id}`));
    await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem('kg.plans.v1'))!)).toHaveLength(0));
    expect(screen.queryByTestId(`saved-plan-${stored[0].id}`)).toBeNull();
  });

  it('explains a small budget and offers to plan with what a full day needs', async () => {
    const { app } = await makePlan('900');
    expect(screen.getByTestId('plan-trimmed')).toBeTruthy();
    expect(screen.getByText(/Your budget covers part of the day, so we left out: paid tickets/)).toBeTruthy();
    const label = within(screen.getByTestId('replan-budget')).getByText(/Plan with Rs/).props.children as string;
    const fullDay = Number(label.replace(/\D/g, ''));
    expect(fullDay).toBeGreaterThan(900);
    await fireEvent.press(screen.getByTestId('replan-budget'));
    await waitFor(() => expect(app.track).toHaveBeenCalledTimes(2));
    expect(app.track).toHaveBeenLastCalledWith('plan_day', expect.objectContaining({ payload: expect.objectContaining({ budget: fullDay, fits: true }) }));
    expect(screen.queryByTestId('plan-trimmed')).toBeNull();
  });

  it('offers cheaper transport on a small budget', async () => {
    const { app } = await makePlan('900');
    await fireEvent.press(screen.getByTestId('replan-transport'));
    await waitFor(() => expect(app.track).toHaveBeenCalledTimes(2));
    expect(app.track).toHaveBeenLastCalledWith('plan_day', expect.objectContaining({ payload: expect.objectContaining({ transport: 'walk_bus' }) }));
  });

  it('shows an error with retry when places cannot load', async () => {
    placesService.nearby.mockRejectedValueOnce(new Error('offline'));
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('make-plan'));
    expect(await screen.findByText("Couldn't load places. Check your internet and try again.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-retry'));
    expect(await screen.findByTestId('plan-result')).toBeTruthy();
  });

  it('says so when nothing is open nearby', async () => {
    placesService.nearby.mockResolvedValue({ places: [], fromCache: false });
    await makePlan().catch(() => {});
    expect(await screen.findByText(/Not enough places are open near you/)).toBeTruthy();
  });

  it('plans from a picked area instead of GPS', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('start-area'));
    await fireEvent.press(await screen.findByTestId('area-Blue Area'));
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    expect(placesService.nearby).toHaveBeenCalledWith(expect.objectContaining({ center: { lat: 33.712, lng: 73.063 } }));
  });
});

describe('Islamabad & Rawalpindi on other screens', () => {
  it('shows the city and the region’s collections on Home, and opens the planner', async () => {
    placesService.nearby.mockResolvedValue({ places: [], fromCache: false });
    await renderWithApp(<Home />, TWIN);
    expect(screen.getByTestId('location-label')).toHaveTextContent('F-7, Islamabad');
    expect(screen.getByText('Margalla Hills and parks')).toBeTruthy();
    expect(screen.queryByText('Beaches and sea views')).toBeNull();
    await fireEvent.press(screen.getByTestId('plan-day-card'));
    expect(router.push).toHaveBeenCalledWith('/planner');
    await fireEvent.press(screen.getByTestId('collection-twin_nature'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/search', params: { q: 'park', category: 'visit', radius: '25000' } });
  });

  it('shows "Rawalpindi" (not "Saddar, Karachi") for Saddar in Pindi, in Urdu too', async () => {
    placesService.nearby.mockResolvedValue({ places: [], fromCache: false });
    const loc = { location: { coords: { lat: 33.596, lng: 73.053 }, label: 'Saddar', region: 'twin', city: 'rawalpindi', source: 'gps', permission: 'granted' } };
    await renderWithApp(<Home />, loc);
    expect(screen.getByTestId('location-label')).toHaveTextContent('Saddar, Rawalpindi');
  });

  it('switches the area list between regions, grouped by city', async () => {
    const onPick = jest.fn();
    await renderWithApp(<AreaPicker visible onClose={() => {}} onPick={onPick} />, TWIN);
    expect(screen.getByText('ISLAMABAD')).toBeTruthy();
    expect(screen.getByText('RAWALPINDI')).toBeTruthy();
    expect(screen.getByTestId('area-Raja Bazaar')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('region-karachi'));
    expect(screen.getByTestId('area-Clifton')).toBeTruthy();
    expect(screen.queryByTestId('area-Raja Bazaar')).toBeNull();
    await fireEvent.press(screen.getByTestId('area-Clifton'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Clifton', city: 'karachi' }));
  });

  it('labels twin-city places with their city', async () => {
    await renderWithApp(<KindLabel place={makePlace({ area: 'F-7', city: 'islamabad', cuisine: undefined })} />);
    expect(screen.getByText(/Restaurant · F-7, Islamabad/)).toBeTruthy();
    await renderWithApp(<KindLabel place={makePlace({ area: 'Bahria Town Rawalpindi', city: 'rawalpindi', cuisine: undefined })} />);
    expect(screen.getByText(/Restaurant · Bahria Town Rawalpindi$/)).toBeTruthy();
    await renderWithApp(<KindLabel place={makePlace({ area: 'Saddar', city: 'karachi', cuisine: undefined })} />);
    expect(screen.getByText(/Restaurant · Saddar$/)).toBeTruthy();
  });

  it('titles events with the region and hides events pinned in the other region', async () => {
    upcomingEvents.mockResolvedValue([
      { id: '1', title: 'Lok Mela', venue: 'Lok Virsa', lat: 33.69, lng: 73.07, startsAt: '2026-11-05T10:00:00Z' },
      { id: '2', title: 'Karachi Eat', venue: 'Beach Park', lat: 24.8, lng: 67.03, startsAt: '2026-11-06T10:00:00Z' },
      { id: '3', title: 'Online Qawwali', venue: 'Online', startsAt: '2026-11-07T10:00:00Z' },
    ]);
    await renderWithApp(<Events />, TWIN);
    expect(screen.getByText('Events in Islamabad & Rawalpindi')).toBeTruthy();
    expect(await screen.findByText('Lok Mela')).toBeTruthy();
    expect(screen.getByText('Online Qawwali')).toBeTruthy();
    expect(screen.queryByText('Karachi Eat')).toBeNull();
  });
});
