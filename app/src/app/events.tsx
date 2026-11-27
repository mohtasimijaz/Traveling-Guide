import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Linking, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, EmptyState, FadeIn, IconButton, PressScale, Skeleton, Txt } from '@/components/ui';
import { formatEventDate } from '@/lib/dates';
import { googleMapsDirectionsUrl } from '@/lib/navigation';
import { haversineM } from '@/lib/geo';
import { cityName, regionName } from '@/lib/regions';
import type { KarachiEvent } from '@/lib/types';
import { upcomingEvents } from '@/services/events';
import { useApp } from '@/state/AppContext';
import { colors, radius, themed } from '@/theme';

/** Pinned events this close to the user are shown, in any city. */
const EVENT_RADIUS_M = 100_000;

export default function Events() {
  const insets = useSafeAreaInsets();
  const { t, track, lang, location } = useApp();
  // Rounded so small GPS jitter doesn't reload the list.
  const lat = Math.round(location.coords.lat * 100) / 100;
  const lng = Math.round(location.coords.lng * 100) / 100;
  const placeName = regionName(location.region, lang) || cityName(location.city, lang) || location.cityLabel || location.label;
  const [events, setEvents] = useState<KarachiEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    upcomingEvents()
      .then((e) => {
        // Events without a pin are kept; pinned ones show to people within 100 km.
        if (alive) setEvents(e.filter((ev) => ev.lat == null || ev.lng == null || haversineM({ lat, lng }, { lat: ev.lat, lng: ev.lng }) <= EVENT_RADIUS_M));
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setEvents([]);
      });
    return () => {
      alive = false;
    };
  }, [nonce, lat, lng]);

  const load = useCallback(() => {
    setFailed(false);
    setEvents(null);
    setNonce((n) => n + 1);
  }, []);

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.sand }}
      data={events ?? []}
      keyExtractor={(e) => e.id}
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
      ListHeaderComponent={
        <View style={{ gap: 14, marginBottom: 16 }}>
          <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} testID="back" />
          <Txt w="extrabold" size={28} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
            {t('eventsTitle', { city: placeName })}
          </Txt>
        </View>
      }
      renderItem={({ item, index }) => (
        <FadeIn delay={index * 50}>
          <PressScale
            style={styles.card}
            accessibilityRole="button"
            onPress={() => {
              track('view_event', { payload: { id: item.id } });
              if (item.lat != null && item.lng != null) Linking.openURL(googleMapsDirectionsUrl({ lat: item.lat, lng: item.lng })).catch(() => {});
            }}
          >
            <View style={styles.date}>
              <Ionicons name="calendar" size={20} color={colors.coral} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Txt w="extrabold" size={16}>
                {item.title}
              </Txt>
              <Txt size={13} w="semibold" color={colors.sea}>
                {formatEventDate(item.startsAt)}
              </Txt>
              <Txt size={13} color={colors.muted}>
                {item.venue}
                {item.priceText ? ` · ${item.priceText}` : ''}
              </Txt>
              {item.description ? (
                <Txt size={13} color={colors.text2} numberOfLines={3}>
                  {item.description}
                </Txt>
              ) : null}
            </View>
          </PressScale>
        </FadeIn>
      )}
      ListEmptyComponent={
        events === null ? (
          <View style={{ gap: 12 }}>
            <Skeleton style={{ height: 100 }} />
            <Skeleton style={{ height: 100 }} />
          </View>
        ) : failed ? (
          <EmptyState icon="cloud-offline-outline" title={t('errorTitle')} body={t('errorBody')} action={<Button label={t('retry')} onPress={load} />} />
        ) : (
          <EmptyState icon="calendar-outline" title={t('eventsEmpty')} body={t('eventsEmptyBody')} />
        )
      }
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 40 }}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: 14, flexDirection: 'row', gap: 14 },
  date: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.coralTint, alignItems: 'center', justifyContent: 'center' },
}));
