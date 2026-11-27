import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES } from '@/components/Controls';
import { MapView, type MapHandle } from '@/components/MapView';
import { distanceText, PlaceImage, PriceBadge } from '@/components/PlaceBits';
import { openPlace } from '@/components/PlaceCards';
import { Banner, Button, Chip, IconButton, Txt } from '@/components/ui';
import { useNearby } from '@/hooks/useNearby';
import { useRoadRoute } from '@/hooks/useRoadRoutes';
import { useStableCenter } from '@/hooks/useStableCenter';
import { tripMode } from '@/lib/route';
import { applyFilters, dedupePlaces, sortPlaces } from '@/lib/filters';
import type { StringKey } from '@/lib/i18n';
import { PIN_COLORS, toPins } from '@/lib/mapHtml';
import { googleMapsDirectionsUrl } from '@/lib/navigation';
import type { Category, Place, PriceBand } from '@/lib/types';
import { placesService } from '@/services/places';
import { useApp } from '@/state/AppContext';
import { colors, radius, shadow, themed } from '@/theme';

const MAP_RADIUS = 5000;

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ q?: string; category?: string; band?: string }>();
  const { t, location, track } = useApp();
  const map = useRef<MapHandle>(null);
  const [category, setCategory] = useState<Category | undefined>(CATEGORIES.includes(params.category as Category) ? (params.category as Category) : undefined);
  const [query, setQuery] = useState<string>(typeof params.q === 'string' ? params.q : '');
  const band = Number(params.band) >= 1 && Number(params.band) <= 4 ? (Number(params.band) as PriceBand) : undefined;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [answer, setAnswer] = useState<{ query: string; places: Place[] }>({ query: '', places: [] });

  // Parameters change when "Show on map" is tapped again from another search. Adjusting state
  // while rendering (instead of in an effect) avoids an extra render with stale filters.
  const [seenParams, setSeenParams] = useState({ q: params.q, category: params.category });
  if (seenParams.q !== params.q || seenParams.category !== params.category) {
    setSeenParams({ q: params.q, category: params.category });
    setQuery(typeof params.q === 'string' ? params.q : '');
    if (CATEGORIES.includes(params.category as Category)) setCategory(params.category as Category);
  }

  const nearby = useNearby(location.coords, MAP_RADIUS, category);

  const searchCenter = useStableCenter(location.coords);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    placesService
      .search(query, searchCenter, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setAnswer({ query, places: r });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [query, searchCenter]);

  const places = useMemo(() => {
    const searchResults = query && answer.query === query ? answer.places : [];
    const pool = query ? dedupePlaces([...searchResults, ...nearby.places]) : nearby.places;
    return sortPlaces(applyFilters(pool, { category, maxBand: band, query, radiusM: query ? undefined : MAP_RADIUS }, location.coords), query ? 'relevance' : 'distance');
  }, [nearby.places, answer, category, band, query, location.coords]);

  // Google's terms allow its places on Google's own map only, so this map shows our own places.
  const pins = useMemo(() => toPins(places.filter((p) => p.source !== 'google')), [places]);
  const selected = places.find((p) => p.id === selectedId) ?? null;

  useEffect(() => {
    if (mapReady) map.current?.setPins(pins, selectedId);
    // selectedId is sent separately below so pins don't redraw on every tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins, mapReady]);

  // The map ends just above the floating menu bar (same position as TabBar: bottom offset + 68 px tall).
  const mapBottom = Math.max(insets.bottom, 12) + 6 + 68 + 10;
  const sheetBottom = insets.bottom + 92;
  const [sheetHeight, setSheetHeight] = useState(0);
  // While the place card is open it covers the bottom of the map; tell the map, so a selected pin is
  // centred in the part that is still visible. Sent before "select" so the move takes it into account.
  const sheetCover = selectedId ? Math.max(0, sheetHeight + sheetBottom - mapBottom) : 0;
  useEffect(() => {
    if (mapReady) map.current?.setBottomInset(sheetCover);
  }, [sheetCover, mapReady]);

  useEffect(() => {
    if (mapReady) map.current?.select(selectedId);
  }, [selectedId, mapReady]);

  // The blue dot follows the user live; the map only re-centres when they have really moved (a new
  // area or 1 km+), so it doesn't jump back while they are looking around.
  const mapCenter = useStableCenter(location.coords, 1000);
  useEffect(() => {
    if (mapReady) map.current?.setUser(location.coords);
  }, [location.coords, mapReady]);
  useEffect(() => {
    if (mapReady) map.current?.center(mapCenter, 14);
  }, [mapCenter, mapReady]);

  const selectedTrip = useRoadRoute(location.coords, selected);
  const navigate = (p: Place) => {
    track('navigate', { placeId: p.id, payload: { from: 'map' } });
    Linking.openURL(googleMapsDirectionsUrl(p, tripMode(location.coords, p))).catch(() => {});
  };

  const legend = [
    { label: 'Under 1k', color: PIN_COLORS.band1 },
    { label: '1k–2.5k', color: PIN_COLORS.band2 },
    { label: '2.5k+', color: PIN_COLORS.band3 },
    { label: t('freeEntry'), color: PIN_COLORS.free },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.sand }}>
      {/* The controls sit in a solid header and the map starts below it, so no pin can end up under
          the phone's notch or behind the search bar, where taps don't reach it. */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]} testID="map-header">
        <View style={styles.searchRow}>
          <View style={[styles.searchPill, shadow]}>
            <Ionicons name="search" size={18} color={colors.ink} />
            <Txt w="semibold" size={15} numberOfLines={1} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/search', params: { q: query, category: category ?? '' } })}>
              {query || t('searchPlaceholder')}
            </Txt>
            {query ? <IconButton icon="close" label="Clear" size={30} onPress={() => setQuery('')} /> : null}
          </View>
          <View style={shadow}>
            <IconButton icon="locate" label={t('useMyLocation')} onPress={() => map.current?.center(location.coords, 15)} testID="recenter" />
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }} style={{ marginHorizontal: -20, flexGrow: 0 }}>
          {CATEGORIES.map((c) => (
            <Chip key={c} label={t(`cat_${c}` as StringKey)} selected={category === c} onPress={() => setCategory(category === c ? undefined : c)} testID={`map-cat-${c}`} />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 20 }} style={{ marginHorizontal: -20, flexGrow: 0 }}>
          {legend.map((l) => (
            <View key={l.label} style={styles.legend}>
              <View style={[styles.legendDot, { backgroundColor: l.color }]} />
              <Txt w="bold" size={12}>
                {l.label}
              </Txt>
            </View>
          ))}
        </ScrollView>
        {mapFailed ? <Banner text={t('errorBody')} tone="warn" /> : null}
        {nearby.error && !places.length ? <Banner text={t('errorTitle')} tone="warn" /> : null}
      </View>

      {/* Ends above the floating menu bar, so pins near the bottom stay tappable too. */}
      <View style={[styles.mapArea, { marginBottom: mapBottom }]} testID="map-area">
        <MapView
          ref={map}
          initialCenter={location.coords}
          initialZoom={14}
          user={location.coords}
          pins={pins}
          onSelect={(id) => {
            setSelectedId(id);
            if (id) track('view_place', { placeId: id, payload: { from: 'map_pin' } });
          }}
          onReady={() => setMapReady(true)}
          onError={() => setMapFailed(true)}
        />
      </View>

      {selected ? (
        <View style={[styles.sheet, shadow, { bottom: sheetBottom }]} onLayout={(e) => setSheetHeight(e.nativeEvent.layout.height)} testID="map-sheet">
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <PlaceImage place={selected} width={72} height={72} style={{ borderRadius: 20 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Txt w="extrabold" size={17} numberOfLines={1}>
                {selected.name}
              </Txt>
              <Txt size={13} color={colors.muted}>
                {selectedTrip ? distanceText(selectedTrip, t) : ''}
              </Txt>
              <PriceBadge place={selected} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label={t('viewDetails')} variant="outline" style={{ flex: 1, height: 52 }} onPress={() => openPlace(selected.id)} testID="map-details" />
            <Button label={t('navigateShort')} icon="navigate" style={{ flex: 1, height: 52 }} onPress={() => navigate(selected)} testID="map-navigate" />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  header: { paddingHorizontal: 20, paddingBottom: 12, gap: 10, backgroundColor: colors.sand, zIndex: 2 },
  mapArea: { flex: 1, marginHorizontal: 12, borderRadius: 24, overflow: 'hidden', backgroundColor: colors.mapBg },
  searchRow: { flexDirection: 'row', gap: 10 },
  searchPill: { flex: 1, height: 50, borderRadius: 17, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  legend: { height: 32, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  sheet: { position: 'absolute', left: 12, right: 12, backgroundColor: colors.card, borderRadius: 30, padding: 18, gap: 14 },
}));
