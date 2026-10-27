import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';
import { translate, type Lang, type StringKey } from '@/lib/i18n';
import { DEFAULT_LOCATION, findArea, isInKarachi, type KarachiArea } from '@/lib/karachi';
import type { TrackData, TrackEventType } from '@/lib/tracking';
import type { LatLng, Place } from '@/lib/types';
import { loadFavorites, saveFavorites, syncFavorite } from '@/services/favorites';
import { areaLabel, currentPosition, getPermission, requestPermission, type PermissionState } from '@/services/location';
import { getSupabase } from '@/services/supabase';
import { getDeviceId, tracker } from '@/services/tracking';

const SETTINGS_KEY = 'kg.settings.v1';

interface Settings {
  lang: Lang;
  onboarded: boolean;
  consent: boolean;
  /** Area picked by hand when GPS is off. */
  area?: string;
}

export type LocationSource = 'gps' | 'area' | 'default' | 'outside';

export interface UserLocation {
  coords: LatLng;
  label: string;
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
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  onboarded: boolean;
  consent: boolean;
  completeOnboarding: (consent: boolean) => Promise<void>;
  location: UserLocation;
  refreshLocation: () => Promise<void>;
  enableLocation: () => Promise<PermissionState>;
  chooseArea: (area: KarachiArea) => void;
  favorites: Place[];
  isFavorite: (id: string) => boolean;
  toggleFavorite: (place: Place) => void;
  session: Session | null;
  track: (type: TrackEventType, data?: TrackData) => void;
}

const AppContext = createContext<AppValue | null>(null);

const defaultLocation = (permission: PermissionState = 'undetermined'): UserLocation => ({
  coords: { lat: DEFAULT_LOCATION.lat, lng: DEFAULT_LOCATION.lng },
  label: DEFAULT_LOCATION.name,
  source: 'default',
  permission,
});

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>({ lang: 'en', onboarded: false, consent: false });
  const [location, setLocation] = useState<UserLocation>(defaultLocation());
  const [favorites, setFavorites] = useState<Place[]>([]);
  const [session, setSession] = useState<Session | null>(null);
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

  const resolveLocation = useCallback(async (permission: PermissionState, area?: string) => {
    if (permission === 'granted') {
      const pos = await currentPosition();
      if (pos && isInKarachi(pos)) {
        setLocation({ coords: pos, label: 'Karachi', source: 'gps', permission });
        const label = await areaLabel(pos);
        setLocation((cur) => (cur.coords === pos ? { ...cur, label } : cur));
        return;
      }
      if (pos) {
        // Outside Karachi (e.g. testing from elsewhere): show the city centre instead.
        const chosen = findArea(area) ?? DEFAULT_LOCATION;
        setLocation({ coords: { lat: chosen.lat, lng: chosen.lng }, label: chosen.name, source: 'outside', permission });
        return;
      }
    }
    const chosen = findArea(area);
    if (chosen) setLocation({ coords: { lat: chosen.lat, lng: chosen.lng }, label: chosen.name, source: 'area', permission });
    else setLocation(defaultLocation(permission));
  }, []);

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
      const [favs, deviceId, permission] = await Promise.all([loadFavorites(), getDeviceId(), getPermission()]);
      if (cancelled) return;
      setSettings(saved);
      setFavorites(favs);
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
      void resolveLocation(permission, saved.area);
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

  // Upload queued events when the app goes to the background.
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state !== 'active') void tracker.flush();
    });
    return () => sub.remove();
  }, []);

  const t = useCallback((key: StringKey, vars?: Record<string, string | number>) => translate(settings.lang, key, vars), [settings.lang]);

  const setLang = useCallback((lang: Lang) => persistSettings({ ...settingsRef.current, lang }), [persistSettings]);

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
    await resolveLocation(permission, settingsRef.current.area);
  }, [resolveLocation]);

  const enableLocation = useCallback(async () => {
    const permission = await requestPermission();
    await resolveLocation(permission, settingsRef.current.area);
    return permission;
  }, [resolveLocation]);

  const chooseArea = useCallback(
    (area: KarachiArea) => {
      persistSettings({ ...settingsRef.current, area: area.name });
      setLocation((cur) => ({ coords: { lat: area.lat, lng: area.lng }, label: area.name, source: 'area', permission: cur.permission }));
    },
    [persistSettings]
  );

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
      t,
      onboarded: settings.onboarded,
      consent: settings.consent,
      completeOnboarding,
      location,
      refreshLocation,
      enableLocation,
      chooseArea,
      favorites,
      isFavorite,
      toggleFavorite,
      session,
      track,
    }),
    [ready, settings, setLang, t, completeOnboarding, location, refreshLocation, enableLocation, chooseArea, favorites, isFavorite, toggleFavorite, session, track]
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
