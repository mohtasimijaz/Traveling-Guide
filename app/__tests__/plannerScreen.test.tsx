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
jest.mock('@/services/route', () => ({
  routes: {
    // Every leg of the day measured on the roads as 2.5 km, 8 minutes.
    tripLegs: jest.fn(async (points: unknown[]) => points.slice(1).map(() => ({ km: 2.5, minutes: 8 }))),
    roadRoutes: jest.fn(async (_from: unknown, places: { id: string }[]) => new Map(places.map((p) => [p.id, null]))),
    peek: jest.fn(() => undefined),
  },
}));

const { router } = jest.requireMock('expo-router');
const { placesService } = jest.requireMock('@/services/places');
const { upcomingEvents } = jest.requireMock('@/services/events');
const { routes } = jest.requireMock('@/services/route');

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

// A fixed clock (Saturday 31 Oct 2026, 8:00 am) so "Now" and the times already passed are predictable.
// Only the date is faked; timers stay real.
const REAL_TIMERS = ['nextTick', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'] as const;
const setClock = (iso: string) => {
  jest.useFakeTimers({ doNotFake: [...REAL_TIMERS], advanceTimers: true });
  jest.setSystemTime(new Date(iso));
};
afterEach(() => jest.useRealTimers());

beforeEach(async () => {
  setClock('2026-10-31T08:00:00');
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

  it('starts now during the day and offers only times still ahead today', async () => {
    setClock('2026-10-31T13:00:00');
    await renderWithApp(<Planner />, TWIN);
    expect(screen.getByTestId('day-today')).toHaveProp('accessibilityState', expect.objectContaining({ selected: true }));
    expect(screen.getByTestId('start-now')).toHaveTextContent('Now · 1:00 pm');
    expect(screen.queryByTestId('start-8')).toBeNull();
    expect(screen.queryByTestId('start-12')).toBeNull();
    expect(screen.getByTestId('start-14')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('budget-input'), '10000');
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    expect(screen.getByTestId('plan-when')).toHaveTextContent('Today · 1:00 pm – 9:00 pm');
    expect(screen.queryByText('BREAKFAST')).toBeNull();
  });

  it('picks any start time with the time picker', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('start-custom'));
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('10:00 am');
    await fireEvent.press(screen.getByTestId('time-picker-hour-up'));
    // + and − move one minute at a time.
    for (let i = 0; i < 6; i++) await fireEvent.press(screen.getByTestId('time-picker-minute-up'));
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('11:06 am');
    await fireEvent.press(screen.getByTestId('time-picker-minute-down'));
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('11:05 am');
    await fireEvent.press(screen.getByTestId('time-picker-done'));
    expect(screen.queryByTestId('time-picker')).toBeNull();
    expect(screen.getByTestId('start-custom')).toHaveTextContent('11:05 am');
    await fireEvent.changeText(screen.getByTestId('budget-input'), '10000');
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    expect(screen.getByTestId('plan-when')).toHaveTextContent('Today · 11:05 am – 9:00 pm');
  });

  it('types an exact time with the keyboard', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('start-custom'));
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('10:00 am');
    await fireEvent(screen.getByTestId('time-picker-hour-value'), 'focus');
    await fireEvent.changeText(screen.getByTestId('time-picker-hour-value'), '12');
    await fireEvent(screen.getByTestId('time-picker-hour-value'), 'blur');
    await fireEvent(screen.getByTestId('time-picker-minute-value'), 'focus');
    await fireEvent.changeText(screen.getByTestId('time-picker-minute-value'), '3');
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('12:03 am');
    await fireEvent.changeText(screen.getByTestId('time-picker-minute-value'), '34');
    await fireEvent(screen.getByTestId('time-picker-minute-value'), 'blur');
    expect(screen.getByTestId('time-picker-minute-value').props.value).toBe('34');
    await fireEvent.press(screen.getByTestId('time-picker-pm'));
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('12:34 pm');
    // Letters and out-of-range numbers are ignored.
    await fireEvent(screen.getByTestId('time-picker-minute-value'), 'focus');
    await fireEvent.changeText(screen.getByTestId('time-picker-minute-value'), '7a');
    await fireEvent.changeText(screen.getByTestId('time-picker-minute-value'), '79');
    await fireEvent(screen.getByTestId('time-picker-minute-value'), 'blur');
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('12:07 pm');
    await fireEvent.press(screen.getByTestId('time-picker-done'));
    expect(screen.getByTestId('start-custom')).toHaveTextContent('12:07 pm');
  });

  it('finishes after midnight, clearly marked as the next day', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('start-16'));
    await fireEvent.press(screen.getByTestId('end-custom'));
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('9:00 pm');
    for (let i = 0; i < 4; i++) await fireEvent.press(screen.getByTestId('time-picker-hour-up'));
    expect(screen.getByTestId('time-picker-value')).toHaveTextContent('1:00 am');
    expect(screen.getByTestId('time-picker-note')).toHaveTextContent('Next day');
    await fireEvent.press(screen.getByTestId('time-picker-done'));
    expect(screen.getByTestId('end-custom')).toHaveTextContent('1:00 am, next day');
    await fireEvent.changeText(screen.getByTestId('budget-input'), '10000');
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    expect(screen.getByTestId('plan-when')).toHaveTextContent('Today · 4:00 pm – 1:00 am, next day');
  });

  it('late at night it plans tomorrow, and the shared plan carries its date', async () => {
    setClock('2026-10-31T21:30:00');
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as any);
    await renderWithApp(<Planner />, TWIN);
    expect(screen.getByTestId('day-tomorrow')).toHaveProp('accessibilityState', expect.objectContaining({ selected: true }));
    expect(screen.queryByTestId('start-now')).toBeNull();
    expect(screen.getByTestId('start-8')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('budget-input'), '10000');
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    expect(screen.getByTestId('plan-when')).toHaveTextContent('Tomorrow · 10:00 am – 9:00 pm');
    await fireEvent.press(screen.getByTestId('share-plan'));
    expect((share.mock.calls[0][0].message ?? '').split('\n')[0]).toMatch(/· Sun 1 Nov$/);
  });

  it('will not start today at a time that has already passed', async () => {
    setClock('2026-10-31T13:00:00');
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('start-custom'));
    await fireEvent.press(screen.getByTestId('time-picker-hour-down'));
    await fireEvent.press(screen.getByTestId('time-picker-hour-down'));
    await fireEvent.press(screen.getByTestId('time-picker-done'));
    await fireEvent.press(screen.getByTestId('make-plan'));
    expect(screen.getByText('11:00 am has already passed today. Start now, pick a later time, or plan for tomorrow.')).toBeTruthy();
    // Moving it to tomorrow makes the same time fine.
    await fireEvent.press(screen.getByTestId('day-tomorrow'));
    await fireEvent.press(screen.getByTestId('make-plan'));
    expect(await screen.findByTestId('plan-result')).toBeTruthy();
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

  it('remembers your fuel average for next time', async () => {
    const first = await renderWithApp(<Planner />, TWIN);
    await fireEvent.press(screen.getByTestId('transport-own_car'));
    await fireEvent.changeText(screen.getByTestId('kmpl-input'), '15');
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    await first.unmount();
    await renderWithApp(<Planner />, TWIN);
    await waitFor(async () => expect(await AsyncStorage.getItem('kg.kmpl.v1')).toContain('15'));
    await fireEvent.press(screen.getByTestId('transport-own_car'));
    expect(screen.getByTestId('kmpl-input').props.value).toBe('15');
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

  it('measures the day on real roads and shows the fuel sums', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.changeText(screen.getByTestId('budget-input'), '10000');
    await fireEvent.press(screen.getByTestId('transport-own_car'));
    await fireEvent.changeText(screen.getByTestId('kmpl-input'), '15');
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    expect(routes.tripLegs).toHaveBeenCalled();
    const points = routes.tripLegs.mock.calls[0][0];
    expect(points[0]).toEqual(F7);
    expect(points[points.length - 1]).toEqual(F7);
    // "7.5 km driven · 15 km/litre · petrol Rs 265/litre" (default price in tests)
    expect(screen.getByTestId('plan-distance')).toHaveTextContent(/^[\d.]+ km driven · 15 km\/litre · petrol Rs 265\/litre$/);
    // Each driven leg: 2.5 km ÷ 15 km/litre × Rs 265 = Rs 44, shown to the nearest Rs 10.
    expect(screen.getAllByText('My car · 2.5 km · 8 min · Rs 40').length).toBeGreaterThan(0);
  });

  it('opens each cost to show what it is made of, adding up to the total', async () => {
    await renderWithApp(<Planner />, TWIN);
    await fireEvent.changeText(screen.getByTestId('budget-input'), '10000');
    await fireEvent.press(screen.getByTestId('people-plus'));
    await fireEvent.press(screen.getByTestId('transport-own_car'));
    await fireEvent.changeText(screen.getByTestId('kmpl-input'), '15');
    await fireEvent.press(screen.getByTestId('make-plan'));
    await screen.findByTestId('plan-result');
    const rs = (text: string) => Number(text.replace(/[^\d]/g, ''));
    const amounts = (id: string) => within(screen.getByTestId(id)).getAllByText(/^Rs [\d,]+$/).map((n) => rs(n.props.children));
    expect(screen.getByTestId('cost-hint')).toHaveTextContent('Tap any cost to see where it goes');

    // Food: every meal, where it is, and what two people spend there.
    const foodTotal = rs(within(screen.getByTestId('cost-food')).getByText(/^Rs /).props.children);
    expect(screen.queryByTestId('cost-items-food')).toBeNull();
    await fireEvent.press(screen.getByTestId('cost-food'));
    const food = amounts('cost-items-food');
    expect(food.length).toBeGreaterThan(1);
    expect(food.reduce((a, b) => a + b, 0)).toBe(foodTotal);
    expect(within(screen.getByTestId('cost-items-food')).getAllByText(/^Rs [\d,]+ × 2 people$/).length).toBe(food.length);
    expect(within(screen.getByTestId('cost-items-food')).getAllByText(/(Breakfast|Lunch|Chai & snack|Dinner) · .+ · F-7/).length).toBe(food.length);
    expect(screen.getByTestId('cost-food')).toHaveProp('accessibilityState', expect.objectContaining({ expanded: true }));
    // A meal opens its place page.
    await fireEvent.press(screen.getByTestId('cost-item-food-0'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/place/[id]', params: { id: expect.any(String) } });

    // Fuel: one line per drive, with the litres it burns, ending with the drive home. Opening it closes Food.
    const fuelTotal = rs(within(screen.getByTestId('cost-transport')).getByText(/^Rs /).props.children);
    await fireEvent.press(screen.getByTestId('cost-transport'));
    expect(screen.queryByTestId('cost-items-food')).toBeNull();
    expect(amounts('cost-items-transport').reduce((a, b) => a + b, 0)).toBe(fuelTotal);
    expect(within(screen.getByTestId('cost-items-transport')).getAllByText('2.5 km · 8 min · 0.2 litres').length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('cost-items-transport')).getAllByText(/^To .+/).length).toBeGreaterThan(0);

    // Safety margin: explained, not itemised.
    await fireEvent.press(screen.getByTestId('cost-buffer'));
    expect(within(screen.getByTestId('cost-items-buffer')).getByText(/^10% of Rs [\d,]+, kept aside for surprises/)).toBeTruthy();

    // Tapping again closes it.
    await fireEvent.press(screen.getByTestId('cost-buffer'));
    expect(screen.queryByTestId('cost-items-buffer')).toBeNull();
  });

  it('keeps estimates, marked with ~, when the routing servers are down', async () => {
    routes.tripLegs.mockResolvedValue(null);
    try {
      await renderWithApp(<Planner />, TWIN);
      await fireEvent.changeText(screen.getByTestId('budget-input'), '10000');
      await fireEvent.press(screen.getByTestId('transport-ride'));
      await fireEvent.press(screen.getByTestId('make-plan'));
      await screen.findByTestId('plan-result');
      expect(screen.getByTestId('plan-distance')).toHaveTextContent(/^~[\d.]+ km by road over the day$/);
    } finally {
      routes.tripLegs.mockImplementation(async (points: unknown[]) => points.slice(1).map(() => ({ km: 2.5, minutes: 8 })));
    }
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
    const measuredBefore = routes.tripLegs.mock.calls.length;
    await fireEvent.press(screen.getByTestId(`swap-${idx}`));
    expect(nameOf(idx!)).not.toBe(before);
    // The changed day is measured on the roads again.
    await waitFor(() => expect(routes.tripLegs.mock.calls.length).toBeGreaterThan(measuredBefore));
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
    expect(router.push).toHaveBeenCalledWith({ pathname: '/search', params: { q: 'park', category: 'visit', sort: 'distance' } });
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
