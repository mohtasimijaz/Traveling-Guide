import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { placePhotoFile } from '@/lib/photos';
import type { PhotoSubject } from '@/lib/photoMatch';
import { useApp } from '@/state/AppContext';
import { categoryStyle, colors, themed } from '@/theme';
import { Txt } from './ui';

/**
 * The picture shown until a place has a real photo of its own: an openly licensed photo of what
 * that place actually is, judged from its brand, name, cuisine and kind (donuts for Dunkin', a
 * prison for Adiala Jail, nihari for a nihari house). Big groups have several photos, spread across
 * places so a list doesn't repeat one picture. It is labelled "Sample photo" so nobody mistakes it
 * for the place itself. When nothing says what a place is, it shows the category's icon instead of
 * a photo of something the place isn't.
 */
export function Illustration({ place, width, height }: { place: PhotoSubject; width: number; height: number }) {
  const { t } = useApp();
  const photo = placePhotoFile(place);
  const look = categoryStyle[place.category];
  if (!photo) {
    const size = Math.min(56, Math.max(26, Math.min(width, height) * 0.32));
    return (
      <View style={[styles.empty, { width, height, backgroundColor: look.tint }]} testID="no-photo" aria-hidden>
        <Ionicons name={look.icon as keyof typeof Ionicons.glyphMap} size={size} color={look.text} />
      </View>
    );
  }
  const compact = width < 140;
  // Tall banners (the place page) are partly covered by the rounded panel below them: lift the label clear of it.
  const lift = height >= 250 ? { bottom: 44 } : null;
  return (
    <View style={{ width, height, backgroundColor: look.solid }} testID={`sample-photo-${photo.key}`}>
      <Image source={photo.source} style={{ width, height }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors aria-hidden />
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
  empty: { alignItems: 'center', justifyContent: 'center' },
}));
