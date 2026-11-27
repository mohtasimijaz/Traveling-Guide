import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, FlatList, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { bandLabel, BANDS } from '@/lib/price';
import { cityName, defaultArea, getCatalog, inBBox, regionById, regionName, type Area, type Region } from '@/lib/regions';
import type { Category, CityId, Place, PriceBand, RegionId } from '@/lib/types';
import { placesService } from '@/services/places';
import { useApp } from '@/state/AppContext';
import { categoryStyle, colors, fonts, radius, themed } from '@/theme';
import { placeWhere } from './PlaceBits';
import { Chip, PressScale, Txt, useAnimatedValue } from './ui';

export const CATEGORIES: Category[] = ['eat', 'stay', 'visit', 'need'];

export function CategoryTiles({ selected, onSelect }: { selected?: Category; onSelect: (c: Category) => void }) {
  const { t } = useApp();
  return (
    <View style={styles.tiles}>
      {CATEGORIES.map((c) => {
        const on = selected === c;
        const s = categoryStyle[c];
        return (
          <PressScale
            key={c}
            onPress={() => onSelect(c)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t(`cat_${c}`)}
            testID={`category-${c}`}
            style={[styles.tile, { backgroundColor: on ? s.solid : s.tint }]}
          >
            <View style={[styles.tileIcon, { backgroundColor: on ? 'rgba(255,255,255,0.18)' : colors.tileBubble }]}>
              <Ionicons name={s.icon as keyof typeof Ionicons.glyphMap} size={22} color={on ? colors.white : s.text} />
            </View>
            <Txt w="bold" size={12} color={on ? colors.white : s.text}>
              {t(`cat_${c}`)}
            </Txt>
          </PressScale>
        );
      })}
    </View>
  );
}

export function BudgetChips({ category, value, onChange }: { category: Category; value?: PriceBand; onChange: (b?: PriceBand) => void }) {
  const { t, lang } = useApp();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} style={styles.bleed}>
      <Chip label={t('anyBudget')} selected={!value} onPress={() => onChange(undefined)} testID="budget-any" />
      {BANDS.map((b) => (
        <Chip key={b} label={bandLabel(b, category, lang)} selected={value === b} onPress={() => onChange(value === b ? undefined : b)} testID={`budget-${b}`} />
      ))}
    </ScrollView>
  );
}

export function SearchField({
  value,
  onChangeText,
  onSubmit,
  autoFocus,
  placeholder,
}: {
  value: string;
  onChangeText: (s: string) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
  placeholder: string;
}) {
  return (
    <View style={styles.searchField}>
      <Ionicons name="search" size={18} color={colors.sea} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        autoFocus={autoFocus}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        returnKeyType="search"
        autoCorrect={false}
        maxLength={100}
        accessibilityLabel={placeholder}
        testID="search-input"
        style={styles.searchInput}
      />
      {value ? (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
          <Ionicons name="close-circle" size={18} color={colors.placeholder} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Bottom sheet with a slide-up animation, used for forms and pickers. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const v = useAnimatedValue(0);
  useEffect(() => {
    Animated.spring(v, { toValue: visible ? 1 : 0, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
  }, [visible, v]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View
        style={[
          styles.sheet,
          { paddingBottom: insets.bottom + 18, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [400, 0] }) }] },
        ]}
      >
        <View style={styles.handle} />
        <View style={styles.sheetHeader}>
          <Txt w="extrabold" size={19} style={{ flex: 1 }} accessibilityRole="header">
            {title}
          </Txt>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
            <Ionicons name="close" size={24} color={colors.ink} />
          </Pressable>
        </View>
        {children}
      </Animated.View>
    </Modal>
  );
}

type AreaRow = { header: CityId } | { title: string } | { place: Place } | Area;

/** Areas of one region, with a city heading before each city's areas. */
export function areaRows(region: RegionId | null): AreaRow[] {
  const r = regionById(region) ?? getCatalog().regions[0];
  if (r.cities.length === 1) return r.areas;
  return r.cities.flatMap((city) => [{ header: city }, ...r.areas.filter((a) => a.city === city)]);
}

/** Places found in one region, never another city's ("Saddar" exists in Karachi and Rawalpindi). */
export function inRegion(p: Place, region: Region): boolean {
  return p.city ? region.cities.includes(p.city) : inBBox(p, region.bbox);
}

const SEARCH_DEBOUNCE_MS = 350;
const MAX_PLACE_RESULTS = 30;

/**
 * Areas and places in the selected city that match what the user typed. Places come from the
 * database (and the live map), so every city added later is searchable straight away.
 */
function useRegionSearch(region: Region, query: string) {
  const q = query.trim();
  const [found, setFound] = useState<{ key: string; places: Place[] } | null>(null);
  const key = `${region.id}|${q.toLowerCase()}`;
  useEffect(() => {
    if (q.length < 2) return;
    let alive = true;
    const id = setTimeout(() => {
      const start = defaultArea(region.id);
      placesService
        .search(q, { lat: start.lat, lng: start.lng })
        .then((all) => alive && setFound({ key, places: all.filter((p) => inRegion(p, region)).slice(0, MAX_PLACE_RESULTS) }))
        .catch(() => alive && setFound({ key, places: [] }));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [key, q, region]);
  const n = q.toLowerCase();
  const areas = n ? region.areas.filter((a) => a.name.toLowerCase().includes(n) || a.nameUr.includes(q)) : [];
  const places = found?.key === key ? found.places : [];
  return { areas, places, searching: q.length >= 2 && found?.key !== key };
}

export function AreaPicker({
  visible,
  onClose,
  onPick,
  onUseMyLocation,
  usingMyLocation,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (a: Area) => void;
  /** Shows "Use my current location" at the top, to go back to GPS after picking an area by hand. */
  onUseMyLocation?: () => void;
  /** True while the app already follows the phone's location. */
  usingMyLocation?: boolean;
}) {
  const { t, lang, location } = useApp();
  // The tab the user picked; until then, the region they are in.
  const [picked, setPicked] = useState<RegionId | null>(null);
  const [query, setQuery] = useState('');
  // Outside every listed city, the list opens on the first one.
  const regionId = picked ?? location.region ?? getCatalog().regions[0].id;
  const region = regionById(regionId) ?? getCatalog().regions[0];
  const { areas, places, searching } = useRegionSearch(region, query);
  const close = () => {
    setPicked(null);
    setQuery('');
    onClose();
  };
  const choose = (a: Area) => {
    onPick(a);
    close();
  };
  const searchingNow = query.trim().length > 0;
  const rows: AreaRow[] = searchingNow
    ? [
        ...(areas.length ? [{ title: t('areasHeading') }, ...areas] : []),
        ...(places.length ? [{ title: t('placesHeading') }, ...places.map((place) => ({ place }))] : []),
      ]
    : areaRows(region.id);
  return (
    <Sheet visible={visible} onClose={close} title={t('chooseArea')}>
      {onUseMyLocation ? (
        <Pressable
          onPress={() => {
            onUseMyLocation();
            close();
          }}
          accessibilityRole="button"
          accessibilityState={{ selected: !!usingMyLocation }}
          testID="use-current-location"
          style={({ pressed }) => [styles.myLocation, usingMyLocation && styles.myLocationOn, pressed && { opacity: 0.8 }]}
        >
          <View style={[styles.myLocationIcon, usingMyLocation && { backgroundColor: colors.white }]}>
            <Ionicons name="locate" size={20} color={usingMyLocation ? colors.sea : colors.white} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Txt w="bold" size={15} color={usingMyLocation ? colors.white : colors.ink}>
              {t('useCurrentLocation')}
            </Txt>
            <Txt size={12} color={usingMyLocation ? '#DDEFEF' : colors.muted}>
              {t(usingMyLocation ? 'usingCurrentLocation' : 'useCurrentLocationSub')}
            </Txt>
          </View>
          {usingMyLocation ? <Ionicons name="checkmark-circle" size={22} color={colors.white} /> : <Ionicons name="chevron-forward" size={18} color={colors.sea} />}
        </Pressable>
      ) : null}
      {/* One tab per region from the city list; scrolls sideways as cities are added. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.regionTabs} style={{ flexGrow: 0 }} accessibilityRole="tablist">
        {getCatalog().regions.map((r) => (
          <Chip key={r.id} label={regionName(r.id, lang)} selected={region.id === r.id} onPress={() => setPicked(r.id)} testID={`region-${r.id}`} />
        ))}
      </ScrollView>
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder={t('searchInRegion', { region: regionName(region.id, lang) })}
      />
      {query.trim().length >= 2 && !rows.length ? (
        <Txt size={14} color={colors.muted} style={{ paddingHorizontal: 6 }} testID="area-search-status">
          {searching ? t('searching') : t('noPlaceInRegion', { region: regionName(region.id, lang) })}
        </Txt>
      ) : null}
      <FlatList
        data={rows}
        keyExtractor={(a) => ('header' in a ? `h-${a.header}` : 'title' in a ? `t-${a.title}` : 'place' in a ? `p-${a.place.id}` : `${a.city}-${a.name}`)}
        style={{ maxHeight: 420 }}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={50}
        renderItem={({ item }) =>
          'header' in item || 'title' in item ? (
            <Txt w="extrabold" size={12} color={colors.muted} style={styles.cityHeader}>
              {('header' in item ? cityName(item.header, lang) : item.title).toUpperCase()}
            </Txt>
          ) : 'place' in item ? (
            <Pressable
              onPress={() => choose({ name: item.place.name, nameUr: item.place.name, lat: item.place.lat, lng: item.place.lng, city: item.place.city ?? region.cities[0] })}
              accessibilityRole="button"
              testID={`place-${item.place.id}`}
              style={({ pressed }) => [styles.areaRow, pressed && { backgroundColor: colors.sand }]}
            >
              <Ionicons name={categoryStyle[item.place.category].icon as keyof typeof Ionicons.glyphMap} size={18} color={colors.sea} />
              <View style={{ flex: 1 }}>
                <Txt w="semibold" size={15} numberOfLines={1}>
                  {item.place.name}
                </Txt>
                <Txt size={12} color={colors.muted} numberOfLines={1}>
                  {placeWhere(item.place, lang) || cityName(item.place.city, lang)}
                </Txt>
              </View>
            </Pressable>
          ) : (
          <Pressable
            onPress={() => choose(item)}
            accessibilityRole="button"
            testID={`area-${item.name}`}
            style={({ pressed }) => [styles.areaRow, pressed && { backgroundColor: colors.sand }]}
          >
            <Ionicons name="location-outline" size={18} color={colors.sea} />
            <Txt w="semibold" size={15}>
              {lang === 'ur' ? item.nameUr : item.name}
            </Txt>
          </Pressable>
          )
        }
      />
    </Sheet>
  );
}

export function Stars({ value, onChange, size = 34 }: { value: number; onChange: (n: number) => void; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <PressScale key={n} onPress={() => onChange(n)} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`} testID={`star-${n}`} scaleTo={0.85}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={size} color="#E0A100" />
        </PressScale>
      ))}
    </View>
  );
}

export const inputStyle = themed(() => ({
  height: 52,
  borderRadius: radius.md,
  borderWidth: 1.5,
  borderColor: colors.lineStrong,
  backgroundColor: colors.card,
  paddingHorizontal: 16,
  fontFamily: fonts.semibold,
  fontSize: 16,
  color: colors.ink,
}) as const);

const styles = themed(() => StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, height: 92, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: 8 },
  tileIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  chipRow: { gap: 8, paddingHorizontal: 20 },
  bleed: { marginHorizontal: -20, flexGrow: 0 },
  searchField: { height: 50, flex: 1, borderRadius: radius.md, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.sea, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: colors.ink, paddingVertical: 0, height: '100%' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(11,31,42,0.45)' },
  myLocation: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.sea, backgroundColor: colors.myLocationBg },
  myLocationOn: { backgroundColor: colors.sea, borderColor: colors.sea },
  myLocationIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.sea, alignItems: 'center', justifyContent: 'center' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.sand, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, gap: 14 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.handle },
  sheetHeader: { flexDirection: 'row', alignItems: 'center' },
  regionTabs: { flexDirection: 'row', gap: 8 },
  cityHeader: { letterSpacing: 1, paddingTop: 14, paddingBottom: 4, paddingHorizontal: 6 },
  areaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
}));
