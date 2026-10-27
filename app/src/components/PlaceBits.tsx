import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { formatDistance, estimateMinutes, formatMinutes, suggestedMode } from '@/lib/geo';
import { hoursStatus } from '@/lib/openingHours';
import { localAreaName } from '@/lib/karachi';
import { hasPrices, priceLabel } from '@/lib/price';
import type { Place } from '@/lib/types';
import { useApp } from '@/state/AppContext';
import { categoryStyle, colors, radius } from '@/theme';
import { Illustration } from './Illustration';
import { Txt } from './ui';

/** Green = confirmed, amber = estimated, dashed = no data. Hidden for Essentials. */
export function PriceBadge({ place, compact }: { place: Place; compact?: boolean }) {
  const { t, lang } = useApp();
  if (!hasPrices(place.category) && !place.free) return null;
  const label = priceLabel(place, lang);
  if (!label) {
    return (
      <View style={[styles.badge, styles.badgeUnknown]} testID="price-badge-unknown">
        <Txt w="bold" size={12} color="#4F5E65">
          {t('priceUnknown')}
        </Txt>
      </View>
    );
  }
  const confirmed = place.priceStatus === 'confirmed' || place.free;
  const suffix = compact || place.free ? '' : ` · ${t(confirmed ? 'confirmedShort' : 'estimatedShort')}`;
  return (
    <View style={[styles.badge, { backgroundColor: confirmed ? colors.okTint : colors.estTint }]} testID={confirmed ? 'price-badge-confirmed' : 'price-badge-estimated'}>
      <Txt w="bold" size={12} color={confirmed ? colors.okText : colors.estText}>
        {label}
        {suffix}
      </Txt>
    </View>
  );
}

export function HoursLine({ place, now }: { place: Place; now?: Date }) {
  const { t } = useApp();
  const status = hoursStatus(place.openingHours, now);
  const dot = !status ? colors.greyDot : status.state === 'closed' ? colors.danger : status.state === 'closing_soon' ? colors.warnDot : colors.okDot;
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: dot }]} />
      <Txt size={13} w="semibold" color="#3B4A51">
        {status ? status.label : t('hoursUnknown')}
      </Txt>
    </View>
  );
}

export function distanceText(place: Place, distanceM: number, t: ReturnType<typeof useApp>['t']): string {
  const mode = suggestedMode(distanceM);
  return `${formatDistance(distanceM)} · ${formatMinutes(estimateMinutes(distanceM, mode))} ${t(mode === 'walk' ? 'walk' : 'drive')}`;
}

/** Real photo when we have one, otherwise the category illustration. */
export function PlaceImage({ place, width, height, style }: { place: Place; width: number; height: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ width, height, overflow: 'hidden', backgroundColor: categoryStyle[place.category].solid }, style]}>
      {place.photoUrl ? (
        <Image source={{ uri: place.photoUrl }} style={{ width, height }} contentFit="cover" transition={250} accessibilityIgnoresInvertColors />
      ) : (
        <Illustration category={place.category} kind={place.kind} width={width} height={height} />
      )}
    </View>
  );
}

export function KindLabel({ place }: { place: Place }) {
  const { lang } = useApp();
  const kind = place.cuisine ? place.cuisine.split(/[;,]/)[0].replace(/_/g, ' ') : place.kind.replace(/_/g, ' ');
  return (
    <Txt size={13} color={colors.muted} numberOfLines={1}>
      {kind.charAt(0).toUpperCase() + kind.slice(1)}
      {place.area ? ` · ${localAreaName(place.area, lang)}` : ''}
    </Txt>
  );
}

export function RatingLine({ place }: { place: Place }) {
  if (!place.ratingCount || place.ratingAvg == null) return null;
  return (
    <View style={styles.row}>
      <Ionicons name="star" size={13} color="#E0A100" />
      <Txt size={13} w="bold">
        {place.ratingAvg.toFixed(1)}
      </Txt>
      <Txt size={13} color={colors.muted}>
        ({place.ratingCount})
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill },
  badgeUnknown: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B9B1A2' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
