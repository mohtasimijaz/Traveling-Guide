import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES, SearchField } from '@/components/Controls';
import { PlaceRow } from '@/components/PlaceCards';
import { Banner, Button, Chip, EmptyState, IconButton, PressScale, Skeleton, Txt } from '@/components/ui';
import { useNearby } from '@/hooks/useNearby';
import { applyFilters, dedupePlaces, sortPlaces, type RankedPlace } from '@/lib/filters';
import type { StringKey } from '@/lib/i18n';
import { bandLabel } from '@/lib/price';
import type { Category, Place, PriceBand, SortKey } from '@/lib/types';
import { placesService } from '@/services/places';
import { useApp } from '@/state/AppContext';
import { colors } from '@/theme';

const RADII = [1000, 3000, 5000, 10000, 25000];
const SORTS: SortKey[] = ['distance', 'price', 'rating', 'relevance'];

const parseCategory = (v: unknown): Category | undefined => (CATEGORIES.includes(v as Category) ? (v as Category) : undefined);
const parseBand = (v: unknown): PriceBand | undefined => {
  const n = Number(v);
  return n >= 1 && n <= 4 ? (n as PriceBand) : undefined;
};

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ q?: string; category?: string; band?: string; radius?: string }>();
  const { t, lang, location, track } = useApp();
  const [query, setQuery] = useState(typeof params.q === 'string' ? params.q : '');
  const [debounced, setDebounced] = useState(query);
  const [category, setCategory] = useState<Category | undefined>(parseCategory(params.category));
  const [band, setBand] = useState<PriceBand | undefined>(parseBand(params.band));
  const [radius, setRadius] = useState<number>(RADII.includes(Number(params.radius)) ? Number(params.radius) : 3000);
  const [openNow, setOpenNow] = useState(false);
  const [sort, setSort] = useState<SortKey>(params.q ? 'relevance' : 'distance');
  // Results are stored with the query they answer, so "searching" is simply "answer is for another query".
  const [answer, setAnswer] = useState<{ query: string; places: Place[]; failed: boolean }>({ query: '', places: [], failed: false });
  const lastTracked = useRef('');

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim()), 400);
    return () => clearTimeout(id);
  }, [query]);

  const nearby = useNearby(location.coords, Math.min(radius, 10000), category);

  // Free-text search across the user's region (database + OpenStreetMap search).
  useEffect(() => {
    if (!debounced) return;
    const controller = new AbortController();
    placesService
      .search(debounced, location.coords, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setAnswer({ query: debounced, places: r, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ query: debounced, places: [], failed: true });
      });
    return () => controller.abort();
  }, [debounced, location.coords]);

  const searching = !!debounced && answer.query !== debounced;
  const remote = useMemo(() => (debounced && answer.query === debounced ? answer.places : []), [answer, debounced]);
  const searchFailed = !!debounced && answer.query === debounced && answer.failed;

  const results: RankedPlace[] = useMemo(() => {
    const pool = debounced ? dedupePlaces([...remote, ...nearby.places]) : nearby.places;
    // With a query we search the whole region unless the user picked a distance on purpose.
    const useRadius = !debounced || radius !== 3000;
    const filtered = applyFilters(pool, { category, maxBand: band, openNow, query: debounced, radiusM: useRadius ? radius : undefined }, location.coords);
    return sortPlaces(filtered, sort).slice(0, 200);
  }, [debounced, remote, nearby.places, category, band, openNow, radius, sort, location.coords]);

  // With a query, search results stand on their own: don't wait for the (possibly slow) nearby list.
  const loading = debounced ? searching && !results.length : nearby.loading && !nearby.places.length;

  useEffect(() => {
    if (!debounced || searching || lastTracked.current === debounced) return;
    lastTracked.current = debounced;
    track('search', { query: debounced, payload: { results: results.length, category: category ?? null } });
  }, [debounced, searching, results.length, category, track]);

  const nextRadius = () => setRadius(RADII[(RADII.indexOf(radius) + 1) % RADII.length]);
  const nextSort = () => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length]);
  const nextBand = () => setBand(band === undefined ? 1 : band === 4 ? undefined : ((band + 1) as PriceBand));

  const header = (
    <View style={{ gap: 14, paddingBottom: 12 }}>
      <View style={styles.topRow}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} bg={colors.white} testID="back" />
        <SearchField value={query} onChangeText={setQuery} placeholder={t('searchPlaceholder')} autoFocus={!params.q && !params.category} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }} style={{ marginHorizontal: -20, flexGrow: 0 }}>
        {CATEGORIES.map((c) => (
          <Chip key={c} label={t(`cat_${c}` as StringKey)} selected={category === c} onPress={() => setCategory(category === c ? undefined : c)} testID={`filter-cat-${c}`} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }} style={{ marginHorizontal: -20, flexGrow: 0 }}>
        {category !== 'need' && category !== 'visit' ? (
          <Chip label={band ? bandLabel(band, category ?? 'eat', lang) : t('anyBudget')} selected={!!band} onPress={nextBand} testID="filter-budget" />
        ) : null}
        <Chip label={t('withinKm', { km: radius / 1000 })} selected={radius !== 3000} onPress={nextRadius} testID="filter-radius" />
        <Chip label={t('openNow')} selected={openNow} onPress={() => setOpenNow(!openNow)} testID="filter-open" />
      </ScrollView>
      <View style={styles.countRow}>
        <Txt size={14} color={colors.muted} testID="result-count">
          {debounced ? t('placesFound', { count: results.length }) : t('placesWithin', { count: results.length, km: radius / 1000 })}
        </Txt>
        <PressScale onPress={nextSort} accessibilityRole="button" style={styles.sortBtn} testID="sort">
          <Txt w="bold" size={13}>
            {t(`sort_${sort}` as StringKey)}
          </Txt>
          <Ionicons name="swap-vertical" size={14} color={colors.ink} />
        </PressScale>
      </View>
      {nearby.fromCache ? <Banner text={t('offline')} tone="warn" /> : null}
      {nearby.slow ? <Banner text={t('slowLoading')} /> : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.sand }}>
      <FlatList
        data={loading ? [] : results}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => <PlaceRow place={item} distanceM={item.distanceM} />}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <View style={{ gap: 12 }}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} style={{ height: 124 }} />
              ))}
            </View>
          ) : nearby.error && (searchFailed || !debounced) ? (
            <EmptyState icon="cloud-offline-outline" title={t('errorTitle')} body={t('errorBody')} action={<Button label={t('retry')} onPress={nearby.reload} testID="retry" />} />
          ) : (
            <EmptyState
              icon="search-outline"
              title={t('noResultsTitle')}
              body={t('noResultsBody')}
              action={
                <View style={{ gap: 10, alignSelf: 'stretch' }}>
                  <Button label={t('searchAllKarachi')} onPress={() => setRadius(25000)} testID="widen" />
                  <Button label={t('addMissingPlace')} variant="outline" onPress={() => router.push('/add-place')} />
                </View>
              }
            />
          )
        }
        ListFooterComponent={
          results.length ? (
            <PressScale onPress={() => router.push('/add-place')} accessibilityRole="button" style={{ paddingVertical: 20, alignItems: 'center' }}>
              <Txt w="bold" size={14} color={colors.sea}>
                {t('addMissingPlace')}
              </Txt>
            </PressScale>
          ) : undefined
        }
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 110 }}
        initialNumToRender={8}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
      {results.length ? (
        <PressScale
          onPress={() => router.push({ pathname: '/(tabs)/map', params: { q: debounced, category: category ?? '', band: band ? String(band) : '' } })}
          accessibilityRole="button"
          style={[styles.mapBtn, { bottom: insets.bottom + 24 }]}
          testID="show-map"
        >
          <Ionicons name="map-outline" size={20} color={colors.coral} />
          <Txt w="extrabold" size={15} color={colors.sand}>
            {t('showOnMap')}
          </Txt>
        </PressScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6 },
  mapBtn: { position: 'absolute', alignSelf: 'center', height: 52, paddingHorizontal: 22, borderRadius: 26, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 10 },
});
