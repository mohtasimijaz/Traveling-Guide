import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContributeSheet, type ContributeKind } from '@/components/ContributeSheets';
import { Illustration } from '@/components/Illustration';
import { RealPhoto } from '@/components/RealPhoto';
import { KindLabel } from '@/components/PlaceBits';
import { Button, Chip, EmptyState, FadeIn, IconButton, Skeleton, Txt } from '@/components/ui';
import { useRoadRoute } from '@/hooks/useRoadRoutes';
import { cleanAddress } from '@/lib/address';
import { hasBackend } from '@/lib/config';
import { formatDistance, formatMinutes } from '@/lib/geo';
import { hoursStatus, weeklyTable } from '@/lib/openingHours';
import { googleMapsDirectionsUrl, shareMessage, telUrl } from '@/lib/navigation';
import { hasPrices, priceLabel } from '@/lib/price';
import { safeUrl } from '@/lib/osm';
import { roadInfo } from '@/lib/route';
import type { Place } from '@/lib/types';
import { listReviews, type Review } from '@/services/contributions';
import { photosFor, type PlacePhoto } from '@/services/photos';
import { placesService } from '@/services/places';
import { useApp } from '@/state/AppContext';
import { categoryStyle, colors, radius, themed } from '@/theme';

const HERO = 320;

/** Opens a place's website only if it is a real http(s) address (places can come from anyone). */
function openWebsite(raw: string | undefined) {
  const url = safeUrl(raw);
  if (url) Linking.openURL(url).catch(() => {});
}

export default function PlaceDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { t, lang, location, isFavorite, toggleFavorite, track } = useApp();
  const [place, setPlace] = useState<Place | null | undefined>(() => (id ? placesService.getKnown(id) : undefined));
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [sheet, setSheet] = useState<ContributeKind | null>(null);
  const [showWeek, setShowWeek] = useState(false);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    if (!place) placesService.byId(id).then((p) => alive && setPlace(p)).catch(() => alive && setPlace(null));
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!place) return;
    let alive = true;
    track('view_place', { placeId: place.id, payload: { category: place.category } });
    photosFor(place).then((p) => alive && setPhotos(p)).catch(() => {});
    if (hasBackend()) listReviews(place.id).then((r) => alive && setReviews(r)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [place?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real distance along the roads from the user's exact position (the same kind of figure Google Maps
  // shows). A straight line appears only if no routing server can be reached, and is labelled as one.
  const trip = useRoadRoute(location.coords, place);

  if (place === undefined) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.sand }}>
        <Skeleton style={{ height: HERO, borderRadius: 0 }} />
        <View style={{ padding: 20, gap: 12 }}>
          <Skeleton style={{ height: 30, width: '70%' }} />
          <Skeleton style={{ height: 70 }} />
          <Skeleton style={{ height: 90 }} />
        </View>
      </View>
    );
  }
  if (place === null) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.sand, paddingTop: insets.top + 60 }}>
        <EmptyState icon="alert-circle-outline" title={t('errorTitle')} body={t('errorBody')} action={<Button label={t('close')} onPress={() => router.back()} />} />
      </View>
    );
  }

  const { mode, minutes, kind, distanceM } = trip ?? roadInfo(location.coords, place, undefined);
  const status = hoursStatus(place.openingHours);
  const week = weeklyTable(place.openingHours);
  const saved = isFavorite(place.id);
  const label = priceLabel(place, lang);
  const style = categoryStyle[place.category];

  const navigate = () => {
    track('navigate', { placeId: place.id, payload: { mode, distanceM: Math.round(distanceM) } });
    Linking.openURL(googleMapsDirectionsUrl(place, mode)).catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.sand }}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        <View style={{ height: HERO, backgroundColor: style.solid }}>
          {photos.length ? (
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
              {photos.map((p) => (
                <RealPhoto
                  key={p.url}
                  url={p.url}
                  style={{ width, height: HERO }}
                  accessibilityLabel={place.name}
                  // A photo that can't load at all is dropped; with none left, the sample photo shows.
                  onFailed={() => setPhotos((cur) => cur.filter((x) => x.url !== p.url))}
                />
              ))}
            </ScrollView>
          ) : (
            <Illustration place={place} width={width} height={HERO} />
          )}
          {photos[0]?.credit ? (
            <View style={styles.credit}>
              <Txt size={11} w="semibold" color={colors.white}>
                {t('photoCredit', { credit: photos[0].credit })}
                {photos.length > 1 ? `  ·  1 / ${photos.length}` : ''}
              </Txt>
            </View>
          ) : null}
        </View>

        <View style={styles.sheet}>
          <FadeIn style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <View style={[styles.tag, { backgroundColor: style.tint }]}>
                <Txt w="bold" size={12} color={style.text}>
                  {t(`cat_${place.category}`)}
                </Txt>
              </View>
              {place.brand && place.brand !== place.name ? (
                <View style={[styles.tag, { backgroundColor: colors.seaTint }]}>
                  <Txt w="bold" size={12} color={colors.seaDark}>
                    {place.brand}
                  </Txt>
                </View>
              ) : null}
            </View>
            <Txt w="extrabold" size={27} style={{ letterSpacing: -0.6, lineHeight: 32 }} accessibilityRole="header" testID="place-name">
              {place.name}
            </Txt>
            <KindLabel place={place} />
            {cleanAddress(place.address) ? (
              <Txt size={14} color={colors.muted}>
                {cleanAddress(place.address)}
              </Txt>
            ) : null}
          </FadeIn>

          {hasPrices(place.category) || place.free ? (
            <FadeIn delay={80} style={styles.priceCard}>
              <View style={[styles.priceIcon, { backgroundColor: place.priceStatus === 'confirmed' || place.free ? colors.okTint : label ? colors.estTint : colors.sand }]}>
                <Ionicons
                  name={place.priceStatus === 'confirmed' || place.free ? 'checkmark' : label ? 'pricetag-outline' : 'help'}
                  size={22}
                  color={place.priceStatus === 'confirmed' || place.free ? colors.okText : colors.estText}
                />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt w="extrabold" size={18} testID="price-label">
                  {label ?? t('priceUnknown')}{' '}
                  {label && !place.free ? (
                    <Txt w="semibold" size={13} color={colors.muted}>
                      {place.category === 'stay' ? '' : t('perPerson')}
                    </Txt>
                  ) : null}
                </Txt>
                <Txt w="semibold" size={13} color={place.priceStatus === 'confirmed' ? colors.okText : colors.estText}>
                  {place.free
                    ? t('freeEntry')
                    : place.priceStatus === 'confirmed'
                      ? place.priceConfirmations
                        ? t('confirmedBy', { n: place.priceConfirmations })
                        : t('confirmedAdmin')
                      : label
                        ? t('estimatedPrice')
                        : t('reportPrice')}
                </Txt>
              </View>
            </FadeIn>
          ) : null}

          <FadeIn delay={140} style={styles.stats}>
            <View style={styles.stat}>
              <Ionicons name="location-outline" size={20} color={colors.sea} />
              <Txt w="extrabold" size={16}>
                {kind === 'loading' ? '…' : formatDistance(distanceM)}
              </Txt>
              <Txt size={12} color={colors.muted} testID="distance-kind">
                {kind === 'loading' ? t('checkingRoute') : t(kind === 'road' ? 'byRoad' : 'straightLine')}
              </Txt>
            </View>
            <View style={styles.stat}>
              <Ionicons name={mode === 'walk' ? 'walk-outline' : 'car-outline'} size={20} color={colors.sea} />
              <Txt w="extrabold" size={16}>
                {kind === 'loading' ? '…' : `~${formatMinutes(minutes)}`}
              </Txt>
              <Txt size={12} color={colors.muted}>
                {t(mode)}
              </Txt>
            </View>
            <Pressable style={styles.stat} onPress={() => week && setShowWeek(!showWeek)} accessibilityRole="button" accessibilityLabel={t('openingHours')}>
              <Ionicons name="time-outline" size={20} color={status && status.state !== 'closed' ? colors.okDot : colors.muted} />
              <Txt w="extrabold" size={15} numberOfLines={1} color={status ? (status.state === 'closed' ? colors.danger : colors.okText) : colors.ink}>
                {status ? t(status.state === 'closed' ? 'closedShort' : 'openShort') : '—'}
              </Txt>
              <Txt size={12} color={colors.muted} numberOfLines={2}>
                {status ? status.label : t('hoursUnknown')}
              </Txt>
            </Pressable>
          </FadeIn>

          {showWeek && week ? (
            <View style={styles.card}>
              <Txt w="extrabold" size={15}>
                {t('openingHours')}
              </Txt>
              {week.map(([day, hours]) => (
                <View key={day} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Txt size={14} w="semibold">
                    {day}
                  </Txt>
                  <Txt size={14} color={colors.muted}>
                    {hours}
                  </Txt>
                </View>
              ))}
            </View>
          ) : null}

          {place.tips ? (
            <View style={[styles.card, { backgroundColor: colors.inkBg, flexDirection: 'row', gap: 12 }]}>
              <Ionicons name="bulb-outline" size={22} color={colors.coral} />
              <View style={{ flex: 1, gap: 4 }}>
                <Txt w="extrabold" size={14} color={colors.cream}>
                  {t('goodToKnow')}
                </Txt>
                <Txt size={13} color="#C5D3DA" style={{ lineHeight: 20 }}>
                  {place.tips}
                </Txt>
              </View>
            </View>
          ) : null}

          {place.website ? (
            <Pressable onPress={() => openWebsite(place.website)} accessibilityRole="link" style={styles.linkRow}>
              <Ionicons name="globe-outline" size={18} color={colors.sea} />
              <Txt w="bold" size={14} color={colors.sea} numberOfLines={1} style={{ flex: 1 }}>
                {place.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
              </Txt>
            </Pressable>
          ) : null}

          <View style={{ gap: 10 }}>
            <Txt w="extrabold" size={15}>
              {t('helpOthers')}
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {hasPrices(place.category) ? <Chip label={t('reportPrice')} onPress={() => setSheet('price')} testID="open-report-price" /> : null}
              <Chip label={t('rate')} onPress={() => setSheet('rate')} testID="open-rate" />
              <Chip label={t('addPhoto')} onPress={() => setSheet('photo')} testID="open-photo" />
              <Chip label={t('reportProblem')} onPress={() => setSheet('problem')} testID="open-problem" />
            </View>
          </View>

          {hasBackend() ? (
            <View style={{ gap: 10 }}>
              <Txt w="extrabold" size={15}>
                {t('reviews')}
                {place.ratingCount ? `  ★ ${place.ratingAvg?.toFixed(1)} (${place.ratingCount})` : ''}
              </Txt>
              {reviews.length ? (
                reviews.map((r, i) => (
                  <View key={i} style={styles.card}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Txt w="bold" size={14}>
                        {r.author}
                      </Txt>
                      <Txt size={13} color={colors.warnText}>
                        {'★'.repeat(r.rating)}
                        {'☆'.repeat(5 - r.rating)}
                      </Txt>
                    </View>
                    {r.comment ? (
                      <Txt size={14} color={colors.text2} style={{ lineHeight: 20 }}>
                        {r.comment}
                      </Txt>
                    ) : null}
                  </View>
                ))
              ) : (
                <Txt size={14} color={colors.muted}>
                  {t('noReviews')}
                </Txt>
              )}
            </View>
          ) : null}

          <Txt size={11} color={colors.muted}>
            {t('dataCredit')}
          </Txt>
        </View>
      </ScrollView>

      <View style={[styles.floatTop, { top: insets.top + 10 }]}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} testID="back" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <IconButton icon="share-outline" label={t('share')} onPress={() => Share.share({ message: shareMessage(place) }).catch(() => {})} testID="share" />
          <IconButton
            icon={saved ? 'heart' : 'heart-outline'}
            color={saved ? colors.coralDeep : colors.ink}
            label={saved ? t('savedLabel') : t('save')}
            onPress={() => toggleFavorite(place)}
            testID="save"
          />
        </View>
      </View>

      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 16 }]}>
        {place.phone ? (
          <IconButton
            icon="call-outline"
            label={t('call')}
            size={58}
            bg={colors.card}
            onPress={() => {
              track('call', { placeId: place.id });
              Linking.openURL(telUrl(place.phone!)).catch(() => {});
            }}
            testID="call"
          />
        ) : null}
        <Button label={t('navigate')} icon="navigate" onPress={navigate} style={{ flex: 1, height: 58 }} testID="navigate" />
      </View>

      <ContributeSheet kind={sheet} place={place} onClose={() => setSheet(null)} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  credit: { position: 'absolute', right: 16, bottom: 40, backgroundColor: 'rgba(11,31,42,0.7)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  sheet: { marginTop: -28, backgroundColor: colors.sand, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingTop: 24, gap: 18 },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  priceCard: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
  priceIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 12, gap: 5 },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 14, gap: 8 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  floatTop: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', justifyContent: 'space-between' },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
    flexDirection: 'row',
    gap: 12,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
}));

