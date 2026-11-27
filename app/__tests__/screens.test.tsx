import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Linking, Share } from 'react-native';
import Home from '@/app/(tabs)/index';
import PlaceDetails from '@/app/place/[id]';
import SearchScreen from '@/app/search';
import Welcome from '@/app/welcome';
import { makePlace, renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('@/lib/config', () => ({ hasBackend: () => false, config: { supabaseUrl: '', supabaseAnonKey: '', overpassEndpoints: [], photonUrl: '' } }));
jest.mock('@/services/places', () => ({
  placesService: { getKnown: jest.fn(), byId: jest.fn(), nearby: jest.fn(), search: jest.fn(async () => []), remember: jest.fn() },
}));
jest.mock('@/services/photos', () => ({ photosFor: jest.fn(async () => []) }));
jest.mock('@/services/route', () => ({
  routes: {
    // Default: no routing server answers, so screens fall back to a clearly labelled straight line.
    roadRoutes: jest.fn(async (_from: unknown, places: { id: string }[]) => new Map(places.map((p) => [p.id, null]))),
    peek: jest.fn(() => undefined),
  },
}));

const { router, useLocalSearchParams } = jest.requireMock('expo-router');
const { placesService } = jest.requireMock('@/services/places');
const { routes } = jest.requireMock('@/services/route');

const SADDAR = { lat: 24.8607, lng: 67.0292 };
const north = (km: number) => ({ lat: SADDAR.lat + km * 0.008993, lng: SADDAR.lng });

beforeEach(() => {
  jest.clearAllMocks();
  useLocalSearchParams.mockReturnValue({});
});

describe('Welcome', () => {
  it('requires consent, or an explicit opt-out, before continuing', async () => {
    const { app } = await renderWithApp(<Welcome />, { onboarded: false });
    await fireEvent.press(screen.getByTestId('lang-ur'));
    expect(app.setLang).toHaveBeenCalledWith('ur');
    await fireEvent.press(screen.getByTestId('start'));
    await fireEvent.press(screen.getByTestId('consent-continue'));
    expect(screen.getByTestId('consent-error')).toBeTruthy();
    expect(app.completeOnboarding).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('consent-checkbox'));
    await fireEvent.press(screen.getByTestId('consent-continue'));
    expect(app.completeOnboarding).toHaveBeenCalledWith(true);
    expect(await screen.findByTestId('allow-location')).toBeTruthy();
  });

  it('lets people continue without sharing data', async () => {
    const { app } = await renderWithApp(<Welcome />, { onboarded: false });
    await fireEvent.press(screen.getByTestId('start'));
    await fireEvent.press(screen.getByTestId('consent-skip'));
    expect(app.completeOnboarding).toHaveBeenCalledWith(false);
  });

  it('asks for location and then opens the app', async () => {
    const { app } = await renderWithApp(<Welcome />, { onboarded: false });
    await fireEvent.press(screen.getByTestId('start'));
    await fireEvent.press(screen.getByTestId('consent-skip'));
    await fireEvent.press(await screen.findByTestId('allow-location'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(tabs)'));
    expect(app.enableLocation).toHaveBeenCalled();
  });

  it('can pick an area by hand instead of GPS', async () => {
    const { app } = await renderWithApp(<Welcome />, { onboarded: false });
    await fireEvent.press(screen.getByTestId('start'));
    await fireEvent.press(screen.getByTestId('consent-skip'));
    await fireEvent.press(await screen.findByTestId('pick-area'));
    await fireEvent.press(await screen.findByTestId('area-Clifton'));
    expect(app.chooseArea).toHaveBeenCalledWith(expect.objectContaining({ name: 'Clifton' }));
    expect(router.replace).toHaveBeenCalledWith('/(tabs)');
  });
});

describe('Place details', () => {
  const place = makePlace({ ...north(0.6), phone: '+922112345678', openingHours: 'Mo-Su 00:00-24:00', priceMin: 800, priceMax: 1000, priceStatus: 'confirmed', priceConfirmations: 4 });

  beforeEach(() => {
    useLocalSearchParams.mockReturnValue({ id: place.id });
    placesService.getKnown.mockReturnValue(place);
  });

  it('opens a real website', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    placesService.getKnown.mockReturnValue({ ...place, website: 'https://example.pk/' });
    await renderWithApp(<PlaceDetails />);
    await fireEvent.press(screen.getByText('example.pk'));
    expect(open).toHaveBeenCalledWith('https://example.pk/');
  });

  it('never opens a javascript: or intent: link, even if one reaches the place', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    placesService.getKnown.mockReturnValue({ ...place, website: 'javascript:alert(1)' });
    await renderWithApp(<PlaceDetails />);
    await fireEvent.press(screen.getByText('javascript:alert(1)'));
    expect(open).not.toHaveBeenCalled();
  });

  it('shows price, distance, walking time and hours', async () => {
    await renderWithApp(<PlaceDetails />);
    expect(screen.getByTestId('place-name')).toHaveTextContent('Saddar Biryani Corner');
    expect(screen.getByTestId('price-label')).toHaveTextContent(/Rs 800–1,000/);
    expect(screen.getByText('Confirmed by 4 people')).toBeTruthy();
    expect(screen.getByText('~10 min')).toBeTruthy();
    expect(screen.getByText('Open 24 hours')).toBeTruthy();
  });

  it('measures the road first (never a straight line as if it were exact), then shows road distance and time', async () => {
    let answer: (r: Map<string, unknown>) => void = () => {};
    routes.roadRoutes.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    await renderWithApp(<PlaceDetails />);
    expect(screen.getByTestId('distance-kind')).toHaveTextContent(/Checking road distance/);
    expect(screen.queryByText('600 m')).toBeNull();
    await act(async () => answer(new Map([[place.id, { distanceM: 1240, minutes: 17 }]])));
    expect(screen.getByTestId('distance-kind')).toHaveTextContent('by road');
    expect(screen.getByText('1.2 km')).toBeTruthy();
    expect(screen.getByText('~17 min')).toBeTruthy();
    expect(routes.roadRoutes).toHaveBeenCalledWith(expect.anything(), [expect.objectContaining({ id: place.id })], expect.anything(), expect.any(Function));
  });

  it('labels the straight line clearly when no routing server answers', async () => {
    await renderWithApp(<PlaceDetails />);
    await waitFor(() => expect(screen.getByTestId('distance-kind')).toHaveTextContent('straight line'));
    expect(screen.getByText('600 m')).toBeTruthy();
    expect(screen.getByText('~10 min')).toBeTruthy();
  });

  it('shows a tidied address', async () => {
    placesService.getKnown.mockReturnValue({ ...place, address: 'Shop 2,, Civic Center Bahria Town Civic Center Bahria Town, Islamabad' });
    await renderWithApp(<PlaceDetails />);
    expect(screen.getByText('Shop 2, Civic Center Bahria Town, Islamabad')).toBeTruthy();
  });

  it('Navigate opens Google Maps walking directions and is tracked', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { app } = await renderWithApp(<PlaceDetails />);
    await fireEvent.press(screen.getByTestId('navigate'));
    expect(open).toHaveBeenCalledWith(`https://www.google.com/maps/dir/?api=1&destination=${place.lat.toFixed(6)},67.029200&travelmode=walking`);
    expect(app.track).toHaveBeenCalledWith('navigate', expect.objectContaining({ placeId: place.id }));
    expect(app.track).toHaveBeenCalledWith('view_place', expect.objectContaining({ placeId: place.id }));
  });

  it('calls, shares and saves', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as any);
    const { app } = await renderWithApp(<PlaceDetails />);
    await fireEvent.press(screen.getByTestId('call'));
    expect(open).toHaveBeenCalledWith('tel:+922112345678');
    await fireEvent.press(screen.getByTestId('share'));
    expect(share.mock.calls[0][0]).toEqual({ message: expect.stringContaining('Saddar Biryani Corner') });
    await fireEvent.press(screen.getByTestId('save'));
    expect(app.toggleFavorite).toHaveBeenCalledWith(place);
  });

  it('loads unknown places by id and handles places that no longer exist', async () => {
    placesService.getKnown.mockReturnValue(undefined);
    placesService.byId.mockResolvedValueOnce(null);
    await renderWithApp(<PlaceDetails />);
    expect(await screen.findByText("Couldn't load places")).toBeTruthy();
  });

  it('hides the call button when there is no phone number', async () => {
    placesService.getKnown.mockReturnValue({ ...place, phone: undefined });
    await renderWithApp(<PlaceDetails />);
    expect(screen.queryByTestId('call')).toBeNull();
  });
});

describe('Search', () => {
  const pool = [
    makePlace({ id: 'a', name: 'Cheap Biryani', ...north(0.4), priceBand: 1, openingHours: 'Mo-Su 00:00-24:00' }),
    makePlace({ id: 'b', name: 'Fancy Grill', ...north(1.2), priceBand: 3, cuisine: 'barbecue', openingHours: 'Mo-Su off' }),
    makePlace({ id: 'c', name: 'Guest House', category: 'stay', kind: 'guest_house', ...north(2), priceBand: 2, cuisine: undefined }),
    makePlace({ id: 'd', name: 'Far Away Cafe', kind: 'cafe', ...north(6), priceBand: 2, cuisine: undefined }),
  ];

  beforeEach(() => {
    placesService.nearby.mockResolvedValue({ places: pool, fromCache: false });
  });

  it('lists nearby places and narrows them with filters', async () => {
    await renderWithApp(<SearchScreen />);
    expect(await screen.findByTestId('place-row-a')).toBeTruthy();
    expect(screen.getByTestId('result-count')).toHaveTextContent('3 places within 3 km');
    await fireEvent.press(screen.getByTestId('filter-cat-eat'));
    expect(screen.getByTestId('result-count')).toHaveTextContent('2 places within 3 km');
    await fireEvent.press(screen.getByTestId('filter-budget')); // under Rs 1,000
    expect(screen.queryByTestId('place-row-b')).toBeNull();
    expect(screen.getByTestId('place-row-a')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('filter-radius')); // 3 km → 5 km
    await fireEvent.press(screen.getByTestId('filter-radius')); // → 10 km
    await waitFor(() => expect(placesService.nearby).toHaveBeenLastCalledWith(expect.objectContaining({ radiusM: 10000 })));
  });

  it('"Open now" hides places that are closed', async () => {
    await renderWithApp(<SearchScreen />);
    await screen.findByTestId('place-row-b');
    await fireEvent.press(screen.getByTestId('filter-open'));
    expect(screen.queryByTestId('place-row-b')).toBeNull();
    expect(screen.getByTestId('place-row-a')).toBeTruthy();
  });

  it('a typed search covers the whole city and its distance chip says so; a picked distance is then applied by road', async () => {
    useLocalSearchParams.mockReturnValue({ category: 'stay' });
    const hotel = makePlace({ id: 'h', name: 'De-Mall', category: 'stay', kind: 'hotel', ...north(10), priceBand: 3, cuisine: undefined });
    placesService.search.mockResolvedValue([hotel]);
    routes.roadRoutes.mockImplementation(async (_from: unknown, places: { id: string }[]) => new Map(places.map((p) => [p.id, { distanceM: 14000, minutes: 24 }])));
    try {
      await renderWithApp(<SearchScreen />);
      expect(screen.getByTestId('filter-radius')).toHaveTextContent('Within 3 km');
      await fireEvent.changeText(screen.getByTestId('search-input'), 'mall');
      expect(await screen.findByTestId('place-row-h', {}, { timeout: 2000 })).toBeTruthy();
      // Never "Within 3 km" above a hotel 14 km away.
      expect(screen.getByTestId('filter-radius')).toHaveTextContent('Any distance');
      await fireEvent.press(screen.getByTestId('filter-radius')); // → 1 km
      await fireEvent.press(screen.getByTestId('filter-radius')); // → 3 km
      expect(screen.getByTestId('filter-radius')).toHaveTextContent('Within 3 km');
      expect(await screen.findByText('No places found within 3 km')).toBeTruthy();
      expect(screen.queryByTestId('place-row-h')).toBeNull();
      // 5 → 10 km: still too far by road (14 km).
      await fireEvent.press(screen.getByTestId('widen-radius'));
      await fireEvent.press(screen.getByTestId('widen-radius'));
      expect(await screen.findByText('No places found within 10 km')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('widen-radius')); // → 25 km
      expect(await screen.findByTestId('place-row-h')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('filter-radius')); // → 50 km
      expect(screen.getByTestId('filter-radius')).toHaveTextContent('Within 50 km');
      await waitFor(() => expect(placesService.nearby).toHaveBeenLastCalledWith(expect.objectContaining({ radiusM: 50000, category: 'stay' })));
      await fireEvent.press(screen.getByTestId('filter-radius')); // → back to the whole city
      expect(screen.getByTestId('filter-radius')).toHaveTextContent('Any distance');
    } finally {
      routes.roadRoutes.mockImplementation(async (_from: unknown, places: { id: string }[]) => new Map(places.map((p) => [p.id, null])));
    }
  });

  it('says "nearest" when the database had more places than one list holds', async () => {
    const many = Array.from({ length: 300 }, (_, i) => makePlace({ id: `m${i}`, name: `Place ${i}`, ...north(0.2 + i * 0.008) }));
    placesService.nearby.mockResolvedValue({ places: many, fromCache: false });
    await renderWithApp(<SearchScreen />);
    await screen.findByTestId('place-row-m0');
    expect(screen.getByTestId('result-count')).toHaveTextContent(/^Nearest \d+ places within 3 km$/);
  });

  it('browsing goes up to 50 km, then starts again at 1 km', async () => {
    await renderWithApp(<SearchScreen />);
    await screen.findByTestId('place-row-a');
    // 3 km (start) → 5 → 10 → 25 → 50 → 1 → 3 km.
    for (let i = 0; i < 4; i++) await fireEvent.press(screen.getByTestId('filter-radius'));
    expect(screen.getByTestId('filter-radius')).toHaveTextContent('Within 50 km');
    await fireEvent.press(screen.getByTestId('filter-radius'));
    expect(screen.getByTestId('filter-radius')).toHaveTextContent('Within 1 km');
    await fireEvent.press(screen.getByTestId('filter-radius'));
    expect(screen.getByTestId('filter-radius')).toHaveTextContent('Within 3 km');
    await waitFor(() => expect(placesService.nearby).toHaveBeenCalledWith(expect.objectContaining({ radiusM: 50000 })));
  });

  it('searches all of Karachi as you type, tracks the search and shows outside places', async () => {
    placesService.search.mockResolvedValue([makePlace({ id: 'z', name: 'Javed Nihari', ...north(9), source: 'photon', cuisine: 'nihari' })]);
    const { app } = await renderWithApp(<SearchScreen />);
    await fireEvent.changeText(screen.getByTestId('search-input'), 'nihari');
    expect(await screen.findByTestId('place-row-z', {}, { timeout: 2000 })).toBeTruthy();
    expect(placesService.search).toHaveBeenCalledWith('nihari', SADDAR, expect.anything());
    await waitFor(() => expect(app.track).toHaveBeenCalledWith('search', expect.objectContaining({ query: 'nihari' })));
  });

  it('shows search results even while the nearby list is still loading (slow map servers)', async () => {
    placesService.nearby.mockReturnValue(new Promise(() => {})); // never resolves
    placesService.search.mockResolvedValue([makePlace({ id: 'n1', name: 'Javed Nihari', ...north(3), cuisine: 'nihari' })]);
    await renderWithApp(<SearchScreen />);
    await fireEvent.changeText(screen.getByTestId('search-input'), 'nihari');
    expect(await screen.findByTestId('place-row-n1', {}, { timeout: 2000 })).toBeTruthy();
  });

  it('says clearly when nothing is within the distance, and offers the next distance up', async () => {
    placesService.nearby.mockResolvedValue({ places: [], fromCache: false });
    await renderWithApp(<SearchScreen />);
    expect(await screen.findByText('No places found within 3 km')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('widen-radius'));
    await waitFor(() => expect(placesService.nearby).toHaveBeenLastCalledWith(expect.objectContaining({ radiusM: 5000 })));
    expect(screen.getByTestId('filter-radius')).toHaveTextContent('Within 5 km');
  });

  it('"Within 5 km" never lists a place that is 7.2 km away by road', async () => {
    useLocalSearchParams.mockReturnValue({ category: 'eat', radius: '5000' });
    const winding = makePlace({ id: 'w', name: 'Student biryani', ...north(4.6) });
    placesService.nearby.mockResolvedValue({ places: [winding], fromCache: false });
    const byRoad = async (_from: unknown, places: { id: string }[]) => new Map(places.map((p) => [p.id, { distanceM: 7200, minutes: 17 }]));
    routes.roadRoutes.mockImplementation(byRoad);
    try {
      await renderWithApp(<SearchScreen />);
      expect(await screen.findByText('No places found within 5 km')).toBeTruthy();
      expect(screen.getByText('Nothing matches within 5 km of you by road. Try a bigger distance.')).toBeTruthy();
      expect(screen.getByTestId('result-count')).toHaveTextContent('0 places within 5 km');
      expect(screen.queryByTestId('place-row-w')).toBeNull();
      await fireEvent.press(screen.getByTestId('widen-radius'));
      expect(await screen.findByTestId('place-row-w')).toBeTruthy();
      expect(screen.getByTestId('result-count')).toHaveTextContent('1 place within 10 km');
    } finally {
      routes.roadRoutes.mockImplementation(async (_from: unknown, places: { id: string }[]) => new Map(places.map((p) => [p.id, null])));
    }
  });

  it('shows an error with retry when loading fails', async () => {
    placesService.nearby.mockRejectedValue(new Error('offline'));
    await renderWithApp(<SearchScreen />);
    expect(await screen.findByText("Couldn't load places")).toBeTruthy();
    placesService.nearby.mockResolvedValue({ places: pool, fromCache: false });
    await fireEvent.press(screen.getByTestId('retry'));
    expect(await screen.findByTestId('place-row-a')).toBeTruthy();
  });

  it('warns when showing saved offline results', async () => {
    placesService.nearby.mockResolvedValue({ places: pool, fromCache: true });
    await renderWithApp(<SearchScreen />);
    expect(await screen.findByText("You're offline. Showing saved results.")).toBeTruthy();
  });
});

describe('Home', () => {
  describe('going back to my current location', () => {
    const KARACHI_AREA = { location: { coords: SADDAR, label: 'Saddar', region: 'karachi', city: 'karachi', source: 'area', permission: 'granted' } };
    beforeEach(() => placesService.nearby.mockResolvedValue({ places: [], fromCache: false }));

    it('shows a locate button while viewing a picked area, and it returns to GPS', async () => {
      const { app } = await renderWithApp(<Home />, KARACHI_AREA as any);
      await fireEvent.press(screen.getByTestId('locate-button'));
      expect(app.enableLocation).toHaveBeenCalledTimes(1);
    });

    it('hides the locate button when the app already follows the phone', async () => {
      await renderWithApp(<Home />, { location: { ...KARACHI_AREA.location, source: 'gps' } } as any);
      expect(screen.queryByTestId('locate-button')).toBeNull();
    });

    it('offers "Use my current location" at the top of "Choose your area"', async () => {
      const { app } = await renderWithApp(<Home />, KARACHI_AREA as any);
      await fireEvent.press(screen.getByTestId('location-button'));
      expect(screen.getByText('Use my current location')).toBeTruthy();
      expect(screen.getByText('Show places around where you are right now')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('use-current-location'));
      expect(app.enableLocation).toHaveBeenCalledTimes(1);
    });

    it('shows that the current location is already in use', async () => {
      await renderWithApp(<Home />, { location: { ...KARACHI_AREA.location, source: 'gps' } } as any);
      await fireEvent.press(screen.getByTestId('location-button'));
      expect(screen.getByText("You're using your current location")).toBeTruthy();
      expect(screen.getByTestId('use-current-location')).toHaveProp('accessibilityState', expect.objectContaining({ selected: true }));
    });

    it('opens the phone settings when location permission has been refused', async () => {
      const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
      const { app } = await renderWithApp(<Home />, KARACHI_AREA as any);
      app.enableLocation.mockResolvedValue('denied');
      await fireEvent.press(screen.getByTestId('location-banner'));
      await waitFor(() => expect(open).toHaveBeenCalled());
    });
  });

  it('shows nearby places for the chosen category and budget', async () => {
    placesService.nearby.mockResolvedValue({
      places: [makePlace({ id: 'a', name: 'Cheap Eats', ...north(0.4), priceBand: 1 }), makePlace({ id: 'b', name: 'Pricey Eats', ...north(0.8), priceBand: 4 })],
      fromCache: false,
    });
    const { app } = await renderWithApp(<Home />);
    expect(await screen.findByTestId('place-card-a')).toBeTruthy();
    expect(screen.getByTestId('place-card-b')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('budget-1'));
    expect(screen.queryByTestId('place-card-b')).toBeNull();
    expect(app.track).toHaveBeenCalledWith('filter', expect.objectContaining({ payload: { band: 1, category: 'eat' } }));
    await fireEvent.press(screen.getByTestId('category-stay'));
    await waitFor(() => expect(placesService.nearby).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'stay' })));
    expect(screen.getByText('Need a place to stay tonight?')).toBeTruthy();
  });

  it('opens search from the search bar and collections', async () => {
    placesService.nearby.mockResolvedValue({ places: [], fromCache: false });
    await renderWithApp(<Home />);
    await fireEvent.press(screen.getByTestId('home-search'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/search', params: { category: 'eat' } });
    await fireEvent.press(screen.getByTestId('collection-beaches'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/search', params: { q: 'beach', category: 'visit', sort: 'distance' } });
  });

  it('in a city not added yet, uses the real position and says the city is coming', async () => {
    const LAHORE = { lat: 31.5204, lng: 74.3587 };
    placesService.nearby.mockResolvedValue({ places: [], fromCache: false });
    await renderWithApp(<Home />, { location: { coords: LAHORE, label: 'Gulberg', region: null, cityLabel: 'Lahore', source: 'gps', permission: 'granted' } });
    expect(screen.getByTestId('location-label')).toHaveTextContent('Gulberg, Lahore');
    expect(screen.getByText(/We're still adding Lahore/)).toBeTruthy();
    expect(screen.queryByTestId('location-banner')).toBeNull();
    // Places are asked for around the real position, not a listed city.
    expect(placesService.nearby).toHaveBeenCalledWith(expect.objectContaining({ center: LAHORE }));
    // Generic cards instead of another city's collections.
    expect(screen.getByText('Food streets nearby')).toBeTruthy();
    expect(screen.queryByText('Food streets of Karachi')).toBeNull();
  });

  it('nudges the user to turn on location when it is off', async () => {
    placesService.nearby.mockResolvedValue({ places: [], fromCache: false });
    const { app } = await renderWithApp(<Home />, { location: { coords: SADDAR, label: 'Saddar', region: 'karachi', city: 'karachi', source: 'default', permission: 'denied' } });
    await fireEvent.press(screen.getByTestId('location-banner'));
    expect(app.enableLocation).toHaveBeenCalled();
  });
});
