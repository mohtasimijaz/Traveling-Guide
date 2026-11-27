import { router } from 'expo-router';
import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { RoadInfo } from '@/lib/route';
import type { Place } from '@/lib/types';
import { useApp } from '@/state/AppContext';
import { colors, radius, themed } from '@/theme';
import { distanceText, HoursLine, KindLabel, PlaceImage, PriceBadge, RatingLine } from './PlaceBits';
import { PressScale, Txt } from './ui';

export function openPlace(id: string) {
  router.push({ pathname: '/place/[id]', params: { id } });
}

/** Wide card for horizontal "Near you" rows. */
export const PlaceCard = memo(function PlaceCard({ place, trip }: { place: Place; trip: RoadInfo }) {
  const { t } = useApp();
  return (
    <PressScale onPress={() => openPlace(place.id)} accessibilityRole="button" accessibilityLabel={place.name} style={styles.card} testID={`place-card-${place.id}`}>
      <PlaceImage place={place} width={214} height={128} />
      <View style={styles.cardBody}>
        <Txt w="extrabold" size={15} numberOfLines={1}>
          {place.name}
        </Txt>
        <Txt size={13} color={colors.muted} numberOfLines={1} testID={`trip-${place.id}`}>
          {distanceText(trip, t)}
        </Txt>
        <PriceBadge place={place} />
      </View>
    </PressScale>
  );
});

/** Full-width row for result lists. */
export const PlaceRow = memo(function PlaceRow({ place, trip }: { place: Place; trip: RoadInfo }) {
  const { t } = useApp();
  return (
    <PressScale onPress={() => openPlace(place.id)} accessibilityRole="button" accessibilityLabel={place.name} style={styles.row} testID={`place-row-${place.id}`}>
      <PlaceImage place={place} width={96} height={104} style={{ borderRadius: radius.md }} />
      <View style={styles.rowBody}>
        <Txt w="extrabold" size={16} numberOfLines={1} style={{ letterSpacing: -0.2 }}>
          {place.name}
        </Txt>
        <KindLabel place={place} />
        <Txt size={13} color={colors.muted} testID={`trip-${place.id}`}>
          {distanceText(trip, t)}
        </Txt>
        {place.category === 'need' ? <RatingLine place={place} /> : null}
        <HoursLine place={place} />
        <PriceBadge place={place} />
      </View>
    </PressScale>
  );
});

const styles = themed(() => StyleSheet.create({
  card: { width: 214, backgroundColor: colors.card, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  cardBody: { padding: 12, paddingBottom: 14, gap: 6 },
  row: { flexDirection: 'row', gap: 14, backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: 10 },
  rowBody: { flex: 1, minWidth: 0, gap: 4, justifyContent: 'center' },
}));
