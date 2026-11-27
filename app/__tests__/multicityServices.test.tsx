import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';
import { DEFAULT_PLANNER_SETTINGS } from '@/lib/fares';
import type { Plan } from '@/lib/planner';
import { PlacesService, SEARCH_MAX_M } from '@/services/placesService';
import { deletePlan, loadPlans, savePlan, type PlanForm } from '@/services/plans';
import { loadPlannerSettings } from '@/services/settings';
import { setCatalog } from '@/lib/regions';
import { AppProvider, useApp } from '@/state/AppContext';

jest.mock('@/services/supabase', () => ({ getSupabase: jest.fn(() => null) }));
jest.mock('@/services/location', () => ({
  getPermission: jest.fn(async () => 'granted'),
  requestPermission: jest.fn(async () => 'granted'),
  currentPosition: jest.fn(async () => null),
  lastKnownPosition: jest.fn(async () => null),
  watchPosition: jest.fn(async () => () => {}),
  areaLabel: jest.fn(async () => ({ area: 'F-7', exact: true })),
  approximateOnly: jest.fn(async () => false),
}));
jest.mock('@/services/tracking', () => ({
  getDeviceId: jest.fn(async () => 'device-1'),
  tracker: { setContext: jest.fn(), restore: jest.fn(async () => {}), start: jest.fn(), stop: jest.fn(), track: jest.fn(), flush: jest.fn(async () => {}) },
}));

const { getSupabase } = jest.requireMock('@/services/supabase');
const location = jest.requireMock('@/services/location');

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  getSupabase.mockReturnValue(null);
  location.currentPosition.mockResolvedValue(null);
  location.lastKnownPosition.mockResolvedValue(null);
  location.watchPosition.mockResolvedValue(() => {});
  location.approximateOnly.mockResolvedValue(false);
  location.areaLabel.mockResolvedValue({ area: 'F-7', exact: true });
});

describe('saved plans', () => {
  const form: PlanForm = { start: { lat: 33.72, lng: 73.05 }, startLabel: 'F-7', people: 2, budget: 5000, startMin: 600, endMin: 1260, interests: ['food'], transport: 'rickshaw' };
  const plan = { stops: [], total: 100 } as unknown as Plan;

  it('saves newest first, keeps at most 10, and deletes', async () => {
    for (let i = 0; i < 12; i++) await savePlan({ ...form, budget: 1000 + i }, plan);
    const list = await loadPlans();
    expect(list).toHaveLength(10);
    expect(list[0].form.budget).toBe(1011);
    expect(new Set(list.map((p) => p.id)).size).toBe(10);
    const after = await deletePlan(list[0].id);
    expect(after).toHaveLength(9);
    expect(after.some((p) => p.id === list[0].id)).toBe(false);
  });

  it('survives a corrupt or odd store', async () => {
    await AsyncStorage.setItem('kg.plans.v1', '{not json');
    expect(await loadPlans()).toEqual([]);
    await AsyncStorage.setItem('kg.plans.v1', JSON.stringify([null, { id: 1 }, { id: 'ok', form, plan: { stops: [] } }]));
    expect((await loadPlans()).map((p) => p.id)).toEqual(['ok']);
  });
});

describe('planner prices', () => {
  const sbWith = (result: unknown) => ({
    from: jest.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => result }) }) })),
  });

  it('uses defaults without a server', async () => {
    expect(await loadPlannerSettings()).toEqual(DEFAULT_PLANNER_SETTINGS);
  });

  it("uses the admin's prices and remembers them for offline use", async () => {
    getSupabase.mockReturnValue(sbWith({ data: { value: { petrol_per_litre: 290, bus_fare: 60 } }, error: null }));
    expect(await loadPlannerSettings()).toMatchObject({ petrolPerLitre: 290, busFare: 60, rickshawBase: DEFAULT_PLANNER_SETTINGS.rickshawBase });
    await waitFor(async () => expect(await AsyncStorage.getItem('kg.plannerSettings.v1')).toContain('290'));
    getSupabase.mockReturnValue(sbWith({ data: null, error: { message: 'offline' } }));
    expect((await loadPlannerSettings()).petrolPerLitre).toBe(290);
  });

  it('falls back when the server throws', async () => {
    getSupabase.mockReturnValue({ from: () => { throw new Error('down'); } });
    expect(await loadPlannerSettings()).toEqual(DEFAULT_PLANNER_SETTINGS);
  });
});

describe('search stays in the user’s region', () => {
  it('drops same-name places in another city', async () => {
    const F7 = { lat: 33.7205, lng: 73.0552 };
    const row = (id: string, lat: number, lng: number) => ({ id, name: 'Saddar Nihari', category: 'eat', kind: 'restaurant', lat, lng, price_status: 'estimated' });
    const sb = { rpc: jest.fn(async () => ({ data: [row('pindi', 33.596, 73.053), row('karachi', 24.8607, 67.0292)], error: null })) } as any;
    const svc = new PlacesService({ fetchJson: jest.fn(async () => ({ features: [] })) as any, getSupabase: () => sb, overpassEndpoints: [], photonUrl: 'p' });
    const r = await svc.search('saddar nihari', F7);
    expect(r.map((p) => p.id)).toEqual(['pindi']);
    expect(SEARCH_MAX_M).toBe(80000);
  });
});

function Probe() {
  const { location, chooseArea, chooseRegion } = useApp();
  return (
    <>
      <Text testID="spot-label">{`${location.spot ?? ''}|${location.coords.lat}`}</Text>
      <Text testID="precision">{`${location.accuracyM ?? ''}|${location.approximate ? 'approx' : 'precise'}`}</Text>
      <Text testID="where">{`${location.label}|${location.region}|${location.city}|${location.source}${location.cityLabel ? `|${location.cityLabel}` : ''}`}</Text>
      <Text testID="pick" onPress={() => chooseArea({ name: 'Raja Bazaar', nameUr: 'راجہ بازار', lat: 33.6132, lng: 73.0562, city: 'rawalpindi' })} />
      <Text testID="region" onPress={() => chooseRegion('karachi')} />
    </>
  );
}

const where = (s: Awaited<ReturnType<typeof render>>) => s.getByTestId('where').props.children as string;

describe('location and region', () => {
  it('detects Islamabad from GPS and labels the city from the area', async () => {
    location.currentPosition.mockResolvedValue({ lat: 33.7205, lng: 73.0552 });
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(where(s)).toBe('F-7|twin|islamabad|gps'));
  });

  it('uses the exact GPS position, names the street, and follows the user as they move', async () => {
    let onFix: (p: { lat: number; lng: number }) => void = () => {};
    location.watchPosition.mockImplementation(async (cb: typeof onFix) => {
      onFix = cb;
      return () => {};
    });
    location.lastKnownPosition.mockResolvedValue({ lat: 33.5005, lng: 73.1025 }); // a reading from a few minutes ago
    location.currentPosition.mockResolvedValue({ lat: 33.499, lng: 73.106 }); // the precise fix
    location.areaLabel.mockResolvedValue({ area: 'Bahria Town Phase-8', spot: 'Street 30', exact: true });
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(s.getByTestId('spot-label').props.children).toBe('Street 30|33.499'));
    expect(where(s)).toBe('Bahria Town Phase-8|twin|rawalpindi|gps');
    expect(location.watchPosition).toHaveBeenCalledTimes(1);
    // Walking 50 m: the position (and so every distance) moves with the user, without a new street lookup.
    const lookups = location.areaLabel.mock.calls.length;
    await act(async () => onFix({ lat: 33.4995, lng: 73.106 }));
    expect(s.getByTestId('spot-label').props.children).toBe('Street 30|33.4995');
    expect(location.areaLabel.mock.calls.length).toBe(lookups);
    // 400 m further: a new street name is looked up.
    location.areaLabel.mockResolvedValue({ area: 'Bahria Town Phase-8', spot: 'Linear Commercial', exact: true });
    await act(async () => onFix({ lat: 33.503, lng: 73.106 }));
    await waitFor(() => expect(s.getByTestId('spot-label').props.children).toBe('Linear Commercial|33.503'));
  });

  it('keeps trying to name the street when the map services do not answer', async () => {
    jest.useFakeTimers();
    try {
      location.currentPosition.mockResolvedValue({ lat: 33.4995, lng: 73.1045, accuracyM: 8 });
      location.areaLabel.mockResolvedValueOnce({ area: 'Bahria Town', exact: false });
      location.areaLabel.mockResolvedValue({ area: 'Bahria Town Phase-8', spot: 'Street 42, Sector F Safari Homes', exact: true });
      const s = await render(<AppProvider><Probe /></AppProvider>);
      await waitFor(() => expect(location.areaLabel).toHaveBeenCalledTimes(1));
      expect(s.getByTestId('spot-label').props.children).toBe('|33.4995');
      await act(async () => {
        jest.advanceTimersByTime(16000);
      });
      await waitFor(() => expect(s.getByTestId('spot-label').props.children).toBe('Street 42, Sector F Safari Homes|33.4995'));
      expect(where(s)).toBe('Bahria Town Phase-8|twin|rawalpindi|gps');
      expect(s.getByTestId('precision').props.children).toBe('8|precise');
    } finally {
      jest.useRealTimers();
    }
  });

  it('notices when the phone shares only an approximate location', async () => {
    location.currentPosition.mockResolvedValue({ lat: 33.4995, lng: 73.1045, accuracyM: 2000 });
    location.approximateOnly.mockResolvedValue(true);
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(s.getByTestId('precision').props.children).toBe('2000|approx'));
  });

  it('does not move an area picked by hand when GPS updates', async () => {
    let onFix: (p: { lat: number; lng: number }) => void = () => {};
    location.watchPosition.mockImplementation(async (cb: typeof onFix) => {
      onFix = cb;
      return () => {};
    });
    location.currentPosition.mockResolvedValue({ lat: 33.7205, lng: 73.0552 });
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(where(s)).toContain('|gps'));
    await act(async () => s.getByTestId('pick').props.onPress());
    await act(async () => onFix({ lat: 33.7206, lng: 73.0553 }));
    expect(where(s)).toBe('Raja Bazaar|twin|rawalpindi|area');
  });

  it('"Use my current location" goes back to GPS from an area picked by hand, and follows the user again', async () => {
    let onFix: (p: { lat: number; lng: number }) => void = () => {};
    location.watchPosition.mockImplementation(async (cb: typeof onFix) => {
      onFix = cb;
      return () => {};
    });
    location.currentPosition.mockResolvedValue({ lat: 33.7205, lng: 73.0552 });
    function Back() {
      const { enableLocation } = useApp();
      return <Text testID="back-to-gps" onPress={() => void enableLocation()} />;
    }
    const s = await render(<AppProvider><Probe /><Back /></AppProvider>);
    await waitFor(() => expect(where(s)).toBe('F-7|twin|islamabad|gps'));
    await act(async () => s.getByTestId('pick').props.onPress());
    expect(where(s)).toBe('Raja Bazaar|twin|rawalpindi|area');
    // Without closing the app:
    await act(async () => s.getByTestId('back-to-gps').props.onPress());
    await waitFor(() => expect(where(s)).toBe('F-7|twin|islamabad|gps'));
    expect(location.requestPermission).toHaveBeenCalled();
    // Live tracking works again: walking 400 m moves the position.
    await act(async () => onFix({ lat: 33.7241, lng: 73.0552 }));
    expect(s.getByTestId('spot-label').props.children).toContain('33.7241');
  });

  it('detects Rawalpindi from GPS', async () => {
    location.currentPosition.mockResolvedValue({ lat: 33.6132, lng: 73.0562 });
    location.areaLabel.mockResolvedValue({ area: 'Raja Bazaar', exact: true });
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(where(s)).toBe('Raja Bazaar|twin|rawalpindi|gps'));
  });

  it('remembers a picked area and its region, even for names in both cities', async () => {
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(where(s)).toContain('|karachi|'));
    await act(async () => s.getByTestId('pick').props.onPress());
    expect(where(s)).toBe('Raja Bazaar|twin|rawalpindi|area');
    const saved = JSON.parse((await AsyncStorage.getItem('kg.settings.v1'))!);
    expect(saved).toMatchObject({ area: 'Raja Bazaar', region: 'twin' });
    await act(async () => s.getByTestId('region').props.onPress());
    expect(where(s)).toBe('Saddar|karachi|karachi|area');
  });

  it('remembers a place picked from search (not in the area list) across restarts', async () => {
    location.getPermission.mockResolvedValue('denied');
    function Picker() {
      const { location: loc, chooseArea } = useApp();
      return (
        <>
          <Text testID="spot">{`${loc.label}|${loc.region}|${loc.city}|${loc.coords.lat}`}</Text>
          <Text testID="pick-place" onPress={() => chooseArea({ name: 'Faisal Mosque', nameUr: 'Faisal Mosque', lat: 33.7295, lng: 73.0375, city: 'islamabad' })} />
        </>
      );
    }
    const first = await render(<AppProvider><Picker /></AppProvider>);
    await act(async () => first.getByTestId('pick-place').props.onPress());
    expect(first.getByTestId('spot').props.children).toBe('Faisal Mosque|twin|islamabad|33.7295');
    expect(JSON.parse((await AsyncStorage.getItem('kg.settings.v1'))!)).toMatchObject({ area: 'Faisal Mosque', region: 'twin', point: { lat: 33.7295, lng: 73.0375, city: 'islamabad' } });
    await first.unmount();
    const again = await render(<AppProvider><Picker /></AppProvider>);
    await waitFor(() => expect(again.getByTestId('spot').props.children).toBe('Faisal Mosque|twin|islamabad|33.7295'));
    location.getPermission.mockResolvedValue('granted');
  });

  it('restores "Saddar" in the right city after a restart', async () => {
    await AsyncStorage.setItem('kg.settings.v1', JSON.stringify({ lang: 'en', onboarded: true, consent: false, area: 'Saddar', region: 'twin' }));
    location.getPermission.mockResolvedValueOnce('denied');
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(where(s)).toBe('Saddar|twin|rawalpindi|area'));
  });

  it('in a city not added yet, still uses the real position (no more "outside our cities")', async () => {
    await AsyncStorage.setItem('kg.settings.v1', JSON.stringify({ lang: 'en', onboarded: true, consent: false, region: 'twin', area: 'F-7' }));
    location.currentPosition.mockResolvedValue({ lat: 31.52, lng: 74.35 }); // Lahore
    location.areaLabel.mockResolvedValue({ area: 'Gulberg', cityName: 'Lahore', exact: true });
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(where(s)).toBe('Gulberg|null|undefined|gps|Lahore'));
  });

  it('picks up a city added to the database, without an app update', async () => {
    const rows = {
      regions: [{ id: 'lahore', name: 'Lahore', name_ur: 'لاہور', collections: [], sort: 30 }],
      cities: [{ id: 'lahore', region_id: 'lahore', name: 'Lahore', name_ur: 'لاہور', center_lat: 31.52, center_lng: 74.36, south: 31.3, west: 74.1, north: 31.7, east: 74.6, areas: [{ name: 'Gulberg', lat: 31.51, lng: 74.35 }], sort: 30 }],
    };
    getSupabase.mockReturnValue({
      auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      from: (table: 'regions' | 'cities') => ({ select: () => ({ eq: async () => ({ data: rows[table], error: null }) }) }),
    });
    location.currentPosition.mockResolvedValue({ lat: 31.52, lng: 74.35 });
    location.areaLabel.mockResolvedValue({ area: 'Gulberg', cityName: 'Lahore', exact: true });
    const s = await render(<AppProvider><Probe /></AppProvider>);
    await waitFor(() => expect(where(s)).toBe('Gulberg|lahore|lahore|gps|Lahore'));
    // Remembered for next time, even offline.
    expect(await AsyncStorage.getItem('kg.catalog.v1')).toContain('Gulberg');
    setCatalog(null);
  });
});
