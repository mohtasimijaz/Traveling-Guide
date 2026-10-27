import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AreaPicker, BudgetChips, CategoryTiles } from '@/components/Controls';
import { PlaceCard } from '@/components/PlaceCards';
import { Banner, Button, FadeIn, PressScale, PulseDot, SectionTitle, Skeleton, Txt } from '@/components/ui';
import { useNearby } from '@/hooks/useNearby';
import { applyFilters, sortPlaces } from '@/lib/filters';
import { greetingKey, type StringKey } from '@/lib/i18n';
import { localAreaName } from '@/lib/karachi';
import type { Category, PriceBand } from '@/lib/types';
import { useApp } from '@/state/AppContext';
import { colors, radius } from '@/theme';

const COLLECTIONS: { key: string; title: StringKey; sub: StringKey; query: string; category: Category; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'food', title: 'collection_food_streets', sub: 'collection_food_streets_sub', query: 'food street', category: 'eat', icon: 'restaurant' },
  { key: 'beach', title: 'collection_beaches', sub: 'collection_beaches_sub', query: 'beach', category: 'visit', icon: 'sunny' },
  { key: 'heritage', title: 'collection_heritage', sub: 'collection_heritage_sub', query: 'heritage', category: 'visit', icon: 'business' },
  { key: 'malls', title: 'collection_malls', sub: 'collection_malls_sub', query: 'mall', category: 'visit', icon: 'bag-handle' },
];

const NEAR_RADIUS = 3000;

export default function Home() {
  const insets = useSafeAreaInsets();
  const { t, lang, location, chooseArea, enableLocation, track } = useApp();
  const areaName = localAreaName(location.label, lang);
  const [category, setCategory] = useState<Category>('eat');
  const [budget, setBudget] = useState<PriceBand | undefined>();
  const [areaOpen, setAreaOpen] = useState(false);
  const nearby = useNearby(location.coords, NEAR_RADIUS, category);

  const near = useMemo(
    () => sortPlaces(applyFilters(nearby.places, { category, maxBand: budget }, location.coords), 'distance').slice(0, 12),
    [nearby.places, category, budget, location.coords]
  );

  const openSearch = (params: Record<string, string> = {}) => router.push({ pathname: '/search', params: { category, ...(budget ? { band: String(budget) } : {}), ...params } });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.sand }}
      contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 120, paddingHorizontal: 20, gap: 20 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={nearby.reload} tintColor={colors.sea} />}
      showsVerticalScrollIndicator={false}
    >
      <FadeIn style={styles.topRow}>
        <PressScale onPress={() => setAreaOpen(true)} accessibilityRole="button" accessibilityLabel={t('changeArea')} style={styles.locRow} testID="location-button">
          <PulseDot />
          <View>
            <Txt size={12} color={colors.muted} w="medium">
              {t('youreIn')}
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Txt w="bold" size={15} numberOfLines={1} testID="location-label">
                {lang === 'ur' ? `${areaName}، کراچی` : `${areaName}, Karachi`}
              </Txt>
              <Ionicons name="chevron-down" size={16} color={colors.ink} />
            </View>
          </View>
        </PressScale>
        <PressScale onPress={() => router.push('/events')} accessibilityRole="button" accessibilityLabel={t('eventsTitle')} style={styles.eventsBtn} testID="events-button">
          <Ionicons name="calendar-outline" size={20} color={colors.sand} />
        </PressScale>
      </FadeIn>

      {location.source === 'outside' ? (
        // GPS works but the phone is in another city (e.g. a tester in Rawalpindi): GPS can't help, so offer the area list.
        <PressScale onPress={() => setAreaOpen(true)} accessibilityRole="button" testID="location-banner">
          <Banner text={`${t('outsideKarachi', { area: areaName })} ${t('changeArea')} →`} />
        </PressScale>
      ) : location.source !== 'gps' ? (
        <PressScale onPress={() => void enableLocation()} accessibilityRole="button" testID="location-banner">
          <Banner
            text={`${t(location.permission === 'granted' ? 'showingArea' : 'locationOff', { area: areaName })} ${t('useMyLocation')} →`}
          />
        </PressScale>
      ) : null}

      <FadeIn delay={60} style={{ gap: 4 }}>
        <Txt size={14} color={colors.muted} w="medium">
          {t(greetingKey(new Date()))}
        </Txt>
        <Txt w="extrabold" size={28} style={{ lineHeight: 33, letterSpacing: -0.6 }} accessibilityRole="header">
          {t(`headline_${category}` as StringKey)}
        </Txt>
      </FadeIn>

      <FadeIn delay={120}>
        <PressScale onPress={() => openSearch()} accessibilityRole="search" accessibilityLabel={t('searchPlaceholder')} style={styles.search} testID="home-search">
          <Ionicons name="search" size={20} color={colors.ink} />
          <Txt size={15} color="#6B7A81" style={{ flex: 1 }}>
            {t('searchPlaceholder')}
          </Txt>
          <View style={styles.searchBtn}>
            <Ionicons name="options-outline" size={18} color={colors.white} />
          </View>
        </PressScale>
      </FadeIn>

      <FadeIn delay={180}>
        <CategoryTiles
          selected={category}
          onSelect={(c) => {
            setCategory(c);
            setBudget(undefined);
            track('category', { payload: { category: c } });
          }}
        />
      </FadeIn>

      {category === 'eat' || category === 'stay' ? (
        <FadeIn delay={240} style={{ gap: 10 }}>
          <Txt w="bold" size={13} color={colors.muted}>
            {t(category === 'stay' ? 'budgetPerNight' : 'budgetPerPerson')}
          </Txt>
          <BudgetChips
            category={category}
            value={budget}
            onChange={(b) => {
              setBudget(b);
              track('filter', { payload: { band: b ?? null, category } });
            }}
          />
        </FadeIn>
      ) : null}

      <FadeIn delay={300} style={{ gap: 12 }}>
        <SectionTitle title={t('nearYou')} action={t('seeAll')} onAction={() => openSearch()} />
        {nearby.fromCache ? <Banner text={t('offline')} tone="warn" /> : null}
        {nearby.slow ? <Banner text={t('slowLoading')} /> : null}
        {nearby.loading && !near.length ? (
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <Skeleton style={{ width: 214, height: 220, borderRadius: radius.lg }} />
            <Skeleton style={{ width: 120, height: 220, borderRadius: radius.lg }} />
          </View>
        ) : nearby.error && !near.length ? (
          <View style={styles.inlineError}>
            <Txt w="bold" size={15}>
              {t('errorTitle')}
            </Txt>
            <Txt size={13} color={colors.muted}>
              {t('errorBody')}
            </Txt>
            <Button label={t('retry')} variant="outline" onPress={nearby.reload} style={{ height: 44 }} testID="home-retry" />
          </View>
        ) : near.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: 20, paddingBottom: 4 }} style={{ marginHorizontal: -20 }}>
            {near.map((p) => (
              <PlaceCard key={p.id} place={p} distanceM={p.distanceM} />
            ))}
          </ScrollView>
        ) : (
          <View style={styles.inlineError}>
            <Txt w="bold" size={15}>
              {t('noResultsTitle')}
            </Txt>
            <Button label={t('searchAllKarachi')} variant="outline" onPress={() => openSearch({ radius: '25000' })} style={{ height: 44 }} />
          </View>
        )}
      </FadeIn>

      <FadeIn delay={360} style={{ gap: 12 }}>
        <SectionTitle title={t('collections')} />
        {COLLECTIONS.map((c, i) => (
          <PressScale
            key={c.key}
            onPress={() => router.push({ pathname: '/search', params: { q: c.query, category: c.category, radius: '25000' } })}
            accessibilityRole="button"
            accessibilityLabel={t(c.title)}
            testID={`collection-${c.key}`}
            style={[styles.collection, i % 2 === 1 && { backgroundColor: colors.sea }]}
          >
            <View style={[styles.collectionSun, i % 2 === 1 && { backgroundColor: colors.coral }]} />
            <View style={{ flex: 1, gap: 3 }}>
              <Txt w="bold" size={11} color={i % 2 === 1 ? '#FFD9C9' : colors.coral} style={{ letterSpacing: 0.6 }}>
                {t('collections').toUpperCase()}
              </Txt>
              <Txt w="extrabold" size={17} color={colors.sand}>
                {t(c.title)}
              </Txt>
              <Txt size={13} color={colors.mutedOnDark}>
                {t(c.sub)}
              </Txt>
            </View>
            <Ionicons name={c.icon} size={26} color={colors.sand} />
          </PressScale>
        ))}
      </FadeIn>

      <AreaPicker visible={areaOpen} onClose={() => setAreaOpen(false)} onPick={chooseArea} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  locRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eventsBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  search: { height: 56, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: '#E6DFD3', flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 7 },
  searchBtn: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.sea, alignItems: 'center', justifyContent: 'center' },
  inlineError: { backgroundColor: colors.white, borderRadius: radius.lg, padding: 18, gap: 8, borderWidth: 1, borderColor: colors.line },
  collection: { backgroundColor: colors.ink, borderRadius: 24, padding: 20, flexDirection: 'row', alignItems: 'center', gap: 16, overflow: 'hidden' },
  collectionSun: { position: 'absolute', right: -30, top: -30, width: 110, height: 110, borderRadius: 55, backgroundColor: colors.coral, opacity: 0.85 },
});
