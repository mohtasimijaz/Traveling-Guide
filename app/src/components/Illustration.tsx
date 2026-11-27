import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { PHOTOS } from '@/lib/photos';
import { placePhotoKey, type PhotoSubject } from '@/lib/photoMatch';
import { useApp } from '@/state/AppContext';
import { categoryStyle, colors, themed } from '@/theme';
import { Txt } from './ui';

/**
 * The picture shown until a place has a real photo of its own: an openly licensed photo of what
 * that place actually is, judged from its brand, name, cuisine and kind (donuts for Dunkin', a
 * prison for Adiala Jail, nihari for a nihari house). It is labelled "Sample photo" so nobody
 * mistakes it for the place itself.
 */
export function Illustration({ place, width, height }: { place: PhotoSubject; width: number; height: number }) {
  const { t } = useApp();
  const key = placePhotoKey(place);
  const compact = width < 140;
  // Tall banners (the place page) are partly covered by the rounded panel below them: lift the label clear of it.
  const lift = height >= 250 ? { bottom: 44 } : null;
  return (
    <View style={{ width, height, backgroundColor: categoryStyle[place.category].solid }} testID={`sample-photo-${key}`}>
      <Image source={PHOTOS[key]} style={{ width, height }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors aria-hidden />
      <View style={[styles.badge, compact && styles.badgeCompact, lift]} accessibilityLabel={t('samplePhotoA11y')} accessible>
        <Ionicons name="image-outline" size={compact ? 10 : 11} color={colors.white} />
        {compact ? null : (
          <Txt w="semibold" size={11} color={colors.white}>
            {t('samplePhoto')}
          </Txt>
        )}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  badge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(11,31,42,0.62)',
  },
  badgeCompact: { left: 5, bottom: 5, paddingHorizontal: 4, paddingVertical: 3 },
}));
