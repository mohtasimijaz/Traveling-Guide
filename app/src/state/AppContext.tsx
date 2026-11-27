import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState, useColorScheme } from 'react-native';
import { haversineM } from '@/lib/geo';
import { translate, type Lang, type StringKey } from '@/lib/i18n';
import { cityById, cityFor, defaultArea, findArea, nearestArea, regionFor, setCatalog, type Area } from '@/lib/regions';
import type { TrackData, TrackEventType } from '@/lib/tracking';
import type { CityId, LatLng, Place, RegionId } from '@/lib/types';
import { cachedCatalog, fetchCatalog } from '@/services/catalog';
import { loadFavorites, saveFavorites, syncFavorite } from '@/services/favorites';
import { approximateOnly, areaLabel, currentPosition, getPermission, lastKnownPosition, requestPermission, watchPosition, type Fix, type PermissionState } from '@/services/location';
import { placesService } from '@/services/places';
import { getSupabase } from '@/services/supabase';
import { getDeviceId, tracker } from '@/services/tracking';
import { checkForUpdate } from '@/services/updates';
import { applyScheme, currentScheme, resolveScheme, type Scheme, type ThemeMode } from '@/theme';

const SETTINGS_KEY = 'kg.settings.v1';

interface Settings {
  lang: Lang;
  onboarded: boolean;
  consent: boolean;
  /** Light, dark, or the same as the phone (the default). */
  theme?: ThemeMode;
  /** Area picked by hand when GPS is off. */
  area?: string;
  /** Region of that area (several cities have a "Saddar"). */
  region?: RegionId;
  /** Position of a place picked from search ("Faisal Mosque"), which isn't in the area list. */
  point?: { lat: number; lng: number; city?: CityId };
}

export type LocationSource = 'gps' | 'area' | 'default';

export interface UserLocation {
  coords: LatLng;
  label: string;
  /** The listed region the user is in, or null in a city we haven't added yet (places then come live from OpenStreetMap). */
  region: RegionId | null;
  /** Listed city the user is in, for labels only. */
  city?: CityId;
  /** City name from the map, for cities we haven't listed ("Lahore"). */
  cityLabel?: string;
  /** With GPS: the street and block the user is on right now ("Street 42, Sector F Safari Homes"). */
  spot?: string;
  /** With GPS: how accurate the position is, in metres, as the phone reports it. */
  accuracyM?: number;
  /** True when the phone shares only an approximate location (Android "Precise" switched off). */
  approximate?: boolean;
  source: LocationSource;
  permission: PermissionState;
}

export interface Session {
  userId: string;
  email?: string;
}

interface AppValue {
  ready: boolean;
  lang: Lang;
  setLang: (l: Lang) => void;
  /** The theme picked in Profile, and the one actually showing. */
  themeMode: ThemeMode;
  scheme: Scheme;
  setThemeMode: (m: ThemeMode) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  onboarded: boolean;
  consent: boolean;
  completeOnboarding: (consent: boolean) => Promise<void>;
  location: UserLocation;
  refreshLocation: () => Promise<void>;
  enableLocation: () => Promise<PermissionState>;
  chooseArea: (area: Area) => void;
  chooseRegion: (region: RegionId) => void;
  /** Changes when a newer city list arrives from the database. */
  catalogVersion: number;
  favorites: Place[];
  isFavorite: (id: string) => boolean;
  toggleFavorite: (place: Place) => void;
  session: Session | null;
  track: (type: TrackEventType, data?: TrackData) => void;
}

const AppContext = createContext<AppValue | null>(null);

const regionOf = (a: Area): RegionId | null => cityById(a.city)?.regionId ?? regionFor(a);

const areaLocation = (a: Area, source: LocationSource, permission: PermissionState): UserLocation => ({
  coords: { lat: a.lat, lng: a.lng },
  label: a.name,
  region: regionOf(a),
  city: a.city,
  source,
  permission,
});

const defaultLocation = (permission: PermissionState = 'undetermined', region?: RegionId): UserLocation =>
  areaLocation(defaultArea(region), 'default', permission);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>({ lang: 'en', onboarded: false, consent: false });
  const [location, setLocation] = useState<UserLocation>(defaultLocation());
  const [favorites, setFavorites] = useState<Place[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [catalogVersion, setCatalogVersion] = useState(0);
  const settingsRef = useRef(settings);
  const locationRef = useRef(location);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  const persistSettings = useCallback((next: Settings) => {
    settingsRef.current = next;
    setSettings(next);
    AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  // Where the street name was last looked up, so it is refreshed after the user moves 150 m, not on every reading.
  const labelledAt = useRef<LatLng | null>(null);
  const labelling = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const labelAgain = useRef<(pos: LatLng, attempt: number) => Promise<void>>(async () => {});
  const labelGps = useCallback(async (pos: LatLng, attempt = 0) => {
    if (labelling.current) return;
    labelling.current = true;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    let where: Awaited<ReturnType<typeof areaLabel>>;
    try {
      where = await areaLabel(pos);
    } finally {
      labelling.current = false;
    }
    if (where.exact) {
      labelledAt.current = pos;
      const city = cityFor(pos, where.area, where.cityName).city;
      setLocation((cur) =>
        cur.source === 'gps' && haversineM(cur.coords, pos) < 300 ? { ...cur, label: where.area || cur.label, spot: where.spot, city, cityLabel: where.cityName } : cur
      );
    } else if (attempt < 5) {
      // No map service answered (weak signal, busy server): keep the current name and try again shortly,
      // from wherever the user is by then.
      retryTimer.current = setTimeout(() => {
        const cur = locationRef.current;
        if (cur.source === 'gps') void labelAgain.current(cur.coords, attempt + 1);
      }, 15000 * (attempt + 1));
    }
  }, []);
  useEffect(() => {
    labelAgain.current = labelGps;
  }, [labelGps]);

  /** The user's exact GPS position: places, distances and directions are all measured from here, in any city. */
  const applyGps = useCallback(
    (fix: Fix, permission: PermissionState) => {
      const pos: LatLng = { lat: fix.lat, lng: fix.lng };
      const region = regionFor(pos);
      setLocation((cur) => {
        // Still in the same neighbourhood: keep its name while the new street name is looked up.
        if (cur.source === 'gps' && haversineM(cur.coords, pos) < 300) return { ...cur, coords: pos, region, permission, accuracyM: fix.accuracyM };
        const near = nearestArea(pos, region)?.name ?? '';
        return { coords: pos, label: near, region, city: cityFor(pos, near).city, source: 'gps', permission, accuracyM: fix.accuracyM, approximate: cur.approximate };
      });
      const last = labelledAt.current;
      if (!last || haversineM(last, pos) > 150 || locationRef.current.source !== 'gps') void labelGps(pos);
    },
    [labelGps]
  );

  // Live GPS while the app is on screen, so the position (and every distance) follows the user.
  const stopWatch = useRef<(() => void) | null>(null);
  const watchToken = useRef(0);
  const stopWatching = useCallback(() => {
    watchToken.current++;
    stopWatch.current?.();
    stopWatch.current = null;
  }, []);
  const startWatching = useCallback(async () => {
    if (stopWatch.current) return;
    const token = ++watchToken.current;
    stopWatch.current = () => {};
    const stop = await watchPosition((p) => {
      // An area picked by hand stays until the user taps "use my location" again.
      if (locationRef.current.source === 'gps') applyGps(p, 'granted');
    });
    if (watchToken.current !== token) stop();
    else stopWatch.current = stop;
  }, [applyGps]);

  const resolveLocation = useCallback(
    async (permission: PermissionState, area?: string, savedRegion?: RegionId, point?: Settings['point']) => {
      const chosen: Area | undefined = findArea(area, savedRegion) ?? (area && point ? { name: area, nameUr: area, lat: point.lat, lng: point.lng, city: point.city ?? '' } : undefined);
      if (permission === 'granted') {
        // The phone's last reading shows at once; the exact GPS fix replaces it a moment later.
        const quick = await lastKnownPosition();
        if (quick) applyGps(quick, permission);
        const pos = await currentPosition();
        if (pos) applyGps(pos, permission);
        if (pos || quick) {
          void startWatching();
          const approximate = await approximateOnly();
          setLocation((cur) => (cur.source === 'gps' ? { ...cur, approximate } : cur));
          return;
        }
      }
      if (chosen) setLocation(areaLocation(chosen, 'area', permission));
      else setLocation(defaultLocation(permission, savedRegion));
    },
    [applyGps, startWatching]
  );

  // Load saved settings, favourites and session once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let saved: Settings = { lang: 'en', onboarded: false, consent: false };
      try {
        const raw = await AsyncStorage.getItem(SETTINGS_KEY);
        if (raw) saved = { ...saved, ...JSON.parse(raw) };
      } catch {
        // Corrupt settings: start fresh.
      }
      const [favs, deviceId, permission, cached] = await Promise.all([loadFavorites(), getDeviceId(), getPermission(), cachedCatalog()]);
      if (cancelled) return;
      // The last city list we saw, until the database sends a newer one.
      if (cached) setCatalog(cached);
      setSettings(saved);
      setFavorites(favs);
      // Saved places open instantly, including ones from Google, which aren't stored anywhere else.
      placesService.remember(favs);
      tracker.setContext({ deviceId, enabled: saved.consent });
      await tracker.restore();
      tracker.start();
      const sb = getSupabase();
      if (sb) {
        const { data } = await sb.auth.getSession().catch(() => ({ data: { session: null } }));
        const s = data.session;
        if (s) {
          setSession({ userId: s.user.id, email: s.user.email ?? undefined });
          tracker.setContext({ userId: s.user.id });
        }
      }
      setReady(true);
      if (saved.consent) tracker.track('app_open');
      void resolveLocation(permission, saved.area, saved.region, saved.point);
      fetchCatalog()
        .then((fresh) => {
          if (!fresh || cancelled) return;
          setCatalog(fresh);
          setCatalogVersion((v) => v + 1);
          // Newly added cities: re-label where the user already is.
          setLocation((cur) => ({
            ...cur,
            region: regionFor(cur.coords),
            city: cur.source === 'gps' ? cityFor(cur.coords, cur.label, cur.cityLabel).city : cur.city,
          }));
        })
        .catch(() => {});
    })();
    return () => {
      cancelled = true;
      tracker.stop();
    };
  }, [resolveLocation]);

  // Keep the session in sync with Supabase auth.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const { data } = sb.auth.onAuthStateChange((_event, s) => {
      setSession(s ? { userId: s.user.id, email: s.user.email ?? undefined } : null);
      tracker.setContext({ userId: s?.user.id ?? null });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // In the background: upload queued events and stop GPS. Back on screen: find the user's exact position
  // again (they may have moved), unless they picked an area by hand, and pick up any app update.
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    const openedAt = Date.now();
    void checkForUpdate(openedAt);
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        void tracker.flush();
        stopWatching();
        return;
      }
      if (locationRef.current.source !== 'area') void refreshRef.current();
      void checkForUpdate(openedAt);
    });
    return () => {
      sub.remove();
      stopWatching();
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [stopWatching]);

  const t = useCallback((key: StringKey, vars?: Record<string, string | number>) => translate(settings.lang, key, vars), [settings.lang]);

  const setLang = useCallback((lang: Lang) => persistSettings({ ...settingsRef.current, lang }), [persistSettings]);

  // Theme: every colour is read while rendering, so switching the palette here, before the screens
  // render, is enough; they all re-render because this context's value changes with it.
  const phoneScheme = useColorScheme();
  const themeMode: ThemeMode = settings.theme ?? 'system';
  const scheme = resolveScheme(themeMode, phoneScheme);
  if (currentScheme() !== scheme) applyScheme(scheme);
  const setThemeMode = useCallback((theme: ThemeMode) => persistSettings({ ...settingsRef.current, theme }), [persistSettings]);

  const completeOnboarding = useCallback(
    async (consent: boolean) => {
      persistSettings({ ...settingsRef.current, onboarded: true, consent });
      tracker.setContext({ enabled: consent });
      if (consent) tracker.track('app_open', { payload: { first: true } });
    },
    [persistSettings]
  );

  const refreshLocation = useCallback(async () => {
    const permission = await getPermission();
    await resolveLocation(permission, settingsRef.current.area, settingsRef.current.region, settingsRef.current.point);
  }, [resolveLocation]);

  useEffect(() => {
    refreshRef.current = refreshLocation;
  }, [refreshLocation]);

  const enableLocation = useCallback(async () => {
    const permission = await requestPermission();
    await resolveLocation(permission, settingsRef.current.area, settingsRef.current.region, settingsRef.current.point);
    return permission;
  }, [resolveLocation]);

  const chooseArea = useCallback(
    (area: Area) => {
      const region = regionOf(area) ?? undefined;
      // Places from search aren't in the area list, so their position is saved with them.
      const listed = findArea(area.name, region);
      persistSettings({ ...settingsRef.current, area: area.name, region, point: listed ? undefined : { lat: area.lat, lng: area.lng, city: area.city || undefined } });
      setLocation((cur) => areaLocation(area, 'area', cur.permission));
    },
    [persistSettings]
  );

  const chooseRegion = useCallback((region: RegionId) => chooseArea(defaultArea(region)), [chooseArea]);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  const isFavorite = useCallback((id: string) => favoriteIds.has(id), [favoriteIds]);

  const favoritesRef = useRef(favorites);
  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);
  const toggleFavorite = useCallback((place: Place) => {
    // Side effects stay outside the state updater, which React may run twice in development.
    const cur = favoritesRef.current;
    const exists = cur.some((p) => p.id === place.id);
    const next = exists ? cur.filter((p) => p.id !== place.id) : [place, ...cur];
    favoritesRef.current = next;
    setFavorites(next);
    saveFavorites(next).catch(() => {});
    syncFavorite(place.id, !exists).catch(() => {});
    if (!exists) tracker.track('save_place', { placeId: place.id });
  }, []);

  const track = useCallback((type: TrackEventType, data: TrackData = {}) => {
    const c = locationRef.current.coords;
    tracker.track(type, { lat: c.lat, lng: c.lng, ...data });
  }, []);

  const value = useMemo<AppValue>(
    () => ({
      ready,
      lang: settings.lang,
      setLang,
      themeMode,
      scheme,
      setThemeMode,
      t,
      onboarded: settings.onboarded,
      consent: settings.consent,
      completeOnboarding,
      location,
      refreshLocation,
      enableLocation,
      chooseArea,
      chooseRegion,
      catalogVersion,
      favorites,
      isFavorite,
      toggleFavorite,
      session,
      track,
    }),
    [ready, settings, setLang, themeMode, scheme, setThemeMode, t, completeOnboarding, location, refreshLocation, enableLocation, chooseArea, chooseRegion, catalogVersion, favorites, isFavorite, toggleFavorite, session, track]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppValue {
  const v = useContext(AppContext);
  if (!v) throw new Error('useApp must be used inside AppProvider');
  return v;
}

/** Test helper: lets component tests provide a fake app state. */
export const AppContextForTests = AppContext;
