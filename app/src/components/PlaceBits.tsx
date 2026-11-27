import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { formatDistance, formatMinutes } from '@/lib/geo';
import type { RoadInfo } from '@/lib/route';
import { hoursStatus } from '@/lib/openingHours';
import { cityById, cityName, cityNeedsLabel, localAreaName } from '@/lib/regions';
import { hasPrices, priceLabel } from '@/lib/price';
import type { Place } from '@/lib/types';
import { useApp } from '@/state/AppContext';
import { categoryStyle, colors, radius, themed } from '@/theme';
import { Illustration } from './Illustration';
import { RealPhoto } from './RealPhoto';
import { Txt } from './ui';

/** Green = confirmed, amber = estimated, dashed = no data. Hidden for Essentials. */
export function PriceBadge({ place, compact }: { place: Place; compact?: boolean }) {
  const { t, lang } = useApp();
  if (!hasPrices(place.category) && !place.free) return null;
  const label = priceLabel(place, lang);
  if (!label) {
    return (
      <View style={[styles.badge, styles.badgeUnknown]} testID="price-badge-unknown">
        <Txt w="bold" size={12} color={colors.muted}>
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
      <Txt size={13} w="semibold" color={colors.text2}>
        {status ? status.label : t('hoursUnknown')}
      </Txt>
    </View>
  );
}

/**
 * "1.0 km · 14 min walk" along the real roads. While the road is being measured it says so, and if no
 * routing server answers, the straight-line figure is clearly marked as one.
 */
export function distanceText(info: RoadInfo, t: ReturnType<typeof useApp>['t']): string {
  if (info.kind === 'loading') return t('checkingRoute');
  const how = `${formatMinutes(info.minutes)} ${t(info.mode === 'walk' ? 'walk' : 'drive')}`;
  if (info.kind === 'road') return `${formatDistance(info.distanceM)} · ${how}`;
  return `${formatDistance(info.distanceM)} (${t('straightLine')}) · ~${how}`;
}

/** Real photo when we have one (and it loads), otherwise the sample photo for that kind of place. */
export function PlaceImage({ place, width, height, style }: { place: Place; width: number; height: number; style?: StyleProp<ViewStyle> }) {
  // Remembered per link, so a recycled list row with another place tries its own photo again.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const real = place.photoUrl && place.photoUrl !== failedUrl ? place.photoUrl : null;
  return (
    <View style={[{ width, height, overflow: 'hidden', backgroundColor: categoryStyle[place.category].solid }, style]}>
      {real ? (
        <RealPhoto url={real} style={{ width, height }} onFailed={() => setFailedUrl(real)} />
      ) : (
        <Illustration place={place} width={width} height={height} />
      )}
    </View>
  );
}

/**
 * "F-7, Islamabad" for places in a region with more than one city, so people know which side of the
 * border a place is on; just the area where the region is a single city.
 */
export function placeWhere(place: Place, lang: 'en' | 'ur'): string {
  const area = localAreaName(place.area, lang, cityById(place.city)?.regionId);
  if (!place.city || !cityNeedsLabel(place.city)) return area;
  const city = cityName(place.city, lang);
  if (!area) return city;
  const enName = cityName(place.city, 'en').toLowerCase();
  return area.toLowerCase().includes(enName) || area.includes(city) ? area : `${area}, ${city}`;
}

export function KindLabel({ place }: { place: Place }) {
  const { lang } = useApp();
  const kind = place.cuisine ? place.cuisine.split(/[;,]/)[0].replace(/_/g, ' ') : place.kind.replace(/_/g, ' ');
  const where = placeWhere(place, lang);
  const label = (
    <Txt size={13} color={colors.muted} numberOfLines={1}>
      {kind.charAt(0).toUpperCase() + kind.slice(1)}
      {where ? ` · ${where}` : ''}
    </Txt>
  );
  if (place.source !== 'google') return label;
  return (
    <View>
      {label}
      <GoogleMark />
    </View>
  );
}

/** Google's required credit for its place information when it isn't shown on a Google map. */
export function GoogleMark() {
  return (
    <Txt size={11} w="semibold" color={colors.muted} testID="google-mark" accessibilityLabel="Information from Google Maps">
      Google Maps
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

const styles = themed(() => StyleSheet.create({
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill },
  badgeUnknown: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.dashed },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
}));
