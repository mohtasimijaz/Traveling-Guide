import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AreaPicker, BudgetChips, CategoryTiles } from '@/components/Controls';
import { PlaceCard } from '@/components/PlaceCards';
import { Banner, Button, FadeIn, PressScale, PulseDot, SectionTitle, Skeleton, Txt } from '@/components/ui';
import { useNearby } from '@/hooks/useNearby';
import { applyFilters, sortByRoad, sortPlaces } from '@/lib/filters';
import { useRoadRoutes } from '@/hooks/useRoadRoutes';
import { greetingKey, type StringKey } from '@/lib/i18n';
import { cityName, localAreaName, NEARBY_COLLECTIONS, regionById, regionName } from '@/lib/regions';
import type { Category, PriceBand } from '@/lib/types';
import { collectionPhotoKey, PHOTOS } from '@/lib/photos';
import { useApp } from '@/state/AppContext';
import { PhotoShade } from '@/components/PhotoShade';
import { colors, radius, themed } from '@/theme';


const NEAR_RADIUS = 3000;

/** "Street 30, Bahria Town Phase-8": skips empty and repeated parts. */
function joinPlace(parts: (string | undefined)[], lang: 'en' | 'ur'): string {
  const out: string[] = [];
  for (const p of parts) if (p && !out.some((o) => o.toLowerCase() === p.toLowerCase())) out.push(p);
  return out.join(lang === 'ur' ? '، ' : ', ');
}

export default function Home() {
  const insets = useSafeAreaInsets();
  const { t, lang, location, chooseArea, enableLocation, track } = useApp();
  // Listed city name, or the map's name for a city we haven't added yet.
  const city = cityName(location.city, lang) || location.cityLabel || '';
  const areaName = localAreaName(location.label, lang, location.region) || city || t('yourLocation');
  const placeName = regionName(location.region, lang) || city || areaName;
  const region = regionById(location.region);
  const collections = region?.collections.length ? region.collections : NEARBY_COLLECTIONS;
  const [category, setCategory] = useState<Category>('eat');
  const [budget, setBudget] = useState<PriceBand | undefined>();
  const [areaOpen, setAreaOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  /** Back to the phone's own location after picking an area by hand. */
  const goToMyLocation = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const permission = await enableLocation();
      // Android and iOS stop asking after "Don't allow": the phone's settings are the only way back.
      if (permission !== 'granted') await Linking.openSettings().catch(() => {});
    } finally {
      setLocating(false);
    }
  };
  const nearby = useNearby(location.coords, NEAR_RADIUS, category);

  const closest = useMemo(
    () => sortPlaces(applyFilters(nearby.places, { category, maxBand: budget }, location.coords), 'distance').slice(0, 12),
    [nearby.places, category, budget, location.coords]
  );
  const trip = useRoadRoutes(location.coords, closest);
  const near = sortByRoad(closest, trip);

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
          <View style={{ flexShrink: 1 }}>
            <Txt size={12} color={colors.muted} w="medium" testID="location-accuracy">
              {location.source === 'gps' && location.accuracyM && !location.approximate
                ? `${t('youreIn')} · ${t('accurateTo', { m: Math.max(1, Math.round(location.accuracyM)) })}`
                : t('youreIn')}
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Txt w="bold" size={15} numberOfLines={2} style={{ flexShrink: 1 }} testID="location-label">
                {joinPlace(location.source === 'gps' && location.spot ? [location.spot, areaName] : [areaName, city], lang)}
              </Txt>
              <Ionicons name="chevron-down" size={16} color={colors.ink} />
            </View>
          </View>
        </PressScale>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {location.source !== 'gps' ? (
            <PressScale
              onPress={() => void goToMyLocation()}
              accessibilityRole="button"
              accessibilityLabel={t('useCurrentLocation')}
              accessibilityState={{ busy: locating }}
              style={styles.locateBtn}
              testID="locate-button"
            >
              {locating ? <ActivityIndicator size="small" color={colors.sea} /> : <Ionicons name="locate" size={21} color={colors.sea} />}
            </PressScale>
          ) : null}
          <PressScale onPress={() => router.push('/events')} accessibilityRole="button" accessibilityLabel={t('eventsTitle', { city: placeName })} style={styles.eventsBtn} testID="events-button">
            <Ionicons name="calendar-outline" size={20} color={colors.cream} />
          </PressScale>
        </View>
      </FadeIn>

      {location.source === 'gps' && location.approximate ? (
        // Android "Precise" off: the phone only says the user is somewhere within a few km.
        <PressScale onPress={() => void Linking.openSettings().catch(() => {})} accessibilityRole="button" testID="approximate-banner">
          <Banner text={`${t('approximateOnly')} →`} />
        </PressScale>
      ) : location.source === 'gps' && !location.region ? (
        // A city we haven't added yet: places still come, live from OpenStreetMap, around the real position.
        <View testID="city-coming-soon">
          <Banner text={t('cityComingSoon', { city: city || areaName })} />
        </View>
      ) : location.source !== 'gps' ? (
        <PressScale onPress={() => void goToMyLocation()} accessibilityRole="button" testID="location-banner">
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
          <Txt size={15} color={colors.muted} style={{ flex: 1 }}>
            {t('searchPlaceholder')}
          </Txt>
          <View style={styles.searchBtn}>
            <Ionicons name="options-outline" size={18} color={colors.white} />
          </View>
        </PressScale>
      </FadeIn>

      <FadeIn delay={150}>
        <PressScale onPress={() => router.push('/planner')} accessibilityRole="button" accessibilityLabel={t('planMyDay')} style={styles.planCard} testID="plan-day-card">
          <View style={styles.planIcon}>
            <Ionicons name="sparkles" size={22} color={colors.ink} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt w="extrabold" size={16} color={colors.ink}>
              {t('planMyDay')}
            </Txt>
            <Txt size={13} color={colors.planText}>
              {t('planMyDaySub')}
            </Txt>
          </View>
          <Ionicons name="arrow-forward" size={20} color={colors.ink} />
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
              <PlaceCard key={p.id} place={p} trip={trip(p)} />
            ))}
          </ScrollView>
        ) : (
          <View style={styles.inlineError}>
            <Txt w="bold" size={15}>
              {t('noResultsTitle')}
            </Txt>
            <Button label={t('searchAllKarachi')} variant="outline" onPress={() => openSearch({ radius: '50000' })} style={{ height: 44 }} />
          </View>
        )}
      </FadeIn>

      <FadeIn delay={360} style={{ gap: 12 }}>
        <SectionTitle title={t('collections')} />
        {collections.map((c, i) => (
          <PressScale
            key={c.key}
            onPress={() => router.push({ pathname: '/search', params: { q: c.query, category: c.category, sort: 'distance' } })}
            accessibilityRole="button"
            accessibilityLabel={lang === 'ur' ? c.titleUr : c.title}
            testID={`collection-${c.key}`}
            style={[styles.collection, i % 2 === 1 && { backgroundColor: colors.sea }]}
          >
            <Image source={PHOTOS[collectionPhotoKey(c)]} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessibilityIgnoresInvertColors aria-hidden testID={`collection-photo-${c.key}`} />
            <PhotoShade direction="up" />
            <View style={styles.collectionIcon}>
              <Ionicons name={c.icon as keyof typeof Ionicons.glyphMap} size={20} color={colors.white} />
            </View>
            <View style={{ gap: 3 }}>
              <Txt w="bold" size={11} color="#FFD9C9" style={{ letterSpacing: 0.6 }}>
                {t('collections').toUpperCase()}
              </Txt>
              <Txt w="extrabold" size={19} color={colors.white}>
                {lang === 'ur' ? c.titleUr : c.title}
              </Txt>
              <Txt w="semibold" size={13} color="#E6EEF1">
                {lang === 'ur' ? c.subUr : c.sub}
              </Txt>
            </View>
          </PressScale>
        ))}
      </FadeIn>

      <AreaPicker
        visible={areaOpen}
        onClose={() => setAreaOpen(false)}
        onPick={chooseArea}
        onUseMyLocation={() => void goToMyLocation()}
        usingMyLocation={location.source === 'gps'}
      />
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  locRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1, marginRight: 12 },
  locateBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.sea, alignItems: 'center', justifyContent: 'center' },
  eventsBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.inkBg, alignItems: 'center', justifyContent: 'center' },
  search: { height: 56, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.fieldBorder, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 7 },
  searchBtn: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.sea, alignItems: 'center', justifyContent: 'center' },
  planCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.planCard, borderRadius: 20, padding: 16 },
  planIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  inlineError: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 18, gap: 8, borderWidth: 1, borderColor: colors.line },
  collection: { backgroundColor: colors.inkBg, borderRadius: 24, padding: 18, height: 168, justifyContent: 'flex-end', overflow: 'hidden' },
  collectionIcon: { position: 'absolute', right: 14, top: 14, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(11,31,42,0.45)', alignItems: 'center', justifyContent: 'center' },
}));
