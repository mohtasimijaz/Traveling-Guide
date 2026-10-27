import { router } from 'expo-router';
import React, { useMemo } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlaceRow } from '@/components/PlaceCards';
import { Button, EmptyState, Txt } from '@/components/ui';
import { haversineM } from '@/lib/geo';
import { useApp } from '@/state/AppContext';
import { placesService } from '@/services/places';
import { colors } from '@/theme';

export default function Saved() {
  const insets = useSafeAreaInsets();
  const { t, favorites, location } = useApp();
  const rows = useMemo(() => {
    // Saved places open instantly, even offline.
    placesService.remember(favorites);
    return favorites.map((p) => ({ place: p, d: haversineM(location.coords, p) }));
  }, [favorites, location.coords]);

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.sand }}
      data={rows}
      keyExtractor={(r) => r.place.id}
      renderItem={({ item }) => <PlaceRow place={item.place} distanceM={item.d} />}
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
      ListHeaderComponent={
        <Txt w="extrabold" size={28} style={{ letterSpacing: -0.6, marginBottom: 16 }} accessibilityRole="header">
          {t('savedTitle')}
        </Txt>
      }
      ListEmptyComponent={
        <EmptyState
          icon="heart-outline"
          title={t('savedEmptyTitle')}
          body={t('savedEmptyBody')}
          action={<Button label={t('startExploring')} onPress={() => router.navigate('/(tabs)')} testID="saved-explore" />}
        />
      }
      contentContainerStyle={{ paddingTop: insets.top + 20, paddingHorizontal: 20, paddingBottom: insets.bottom + 120 }}
    />
  );
}
