import { Image } from 'expo-image';
import { router } from 'expo-router';
import React from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton, Txt } from '@/components/ui';
import { safeUrl } from '@/lib/osm';
import { PHOTO_CREDITS, PHOTOS } from '@/lib/photos';
import { REAL_PHOTOS } from '@/lib/realPhotos';
import { useApp } from '@/state/AppContext';
import { colors, radius, themed } from '@/theme';

/** Every photo used across the app, with its author and licence, as the licences require. */
export default function Credits() {
  const insets = useSafeAreaInsets();
  const { t } = useApp();
  const open = (url: string) => {
    const u = safeUrl(url);
    if (u) Linking.openURL(u).catch(() => {});
  };
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.sand }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 40, gap: 14 }}>
      <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} testID="back" />
      <Txt w="extrabold" size={28} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
        {t('photoCredits')}
      </Txt>
      <Txt size={14} color={colors.muted} style={{ lineHeight: 21 }}>
        {t('photoCreditsIntro')}
      </Txt>
      {PHOTO_CREDITS.map((c) => (
        <Pressable key={c.file} onPress={() => open(c.source)} accessibilityRole="link" testID={`credit-${c.file}`} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
          <Image source={PHOTOS[c.file]} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors aria-hidden />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt w="bold" size={14} numberOfLines={2}>
              {c.title}
            </Txt>
            <Txt size={13} color={colors.muted} numberOfLines={1}>
              {`${c.creator} · ${c.license}`}
            </Txt>
          </View>
        </Pressable>
      ))}
      <Txt w="extrabold" size={19} style={{ marginTop: 10 }} accessibilityRole="header">
        {t('realPhotoCredits')}
      </Txt>
      {Object.entries(REAL_PHOTOS).map(([file, c]) => (
        <Pressable key={file} onPress={() => open(c.source)} accessibilityRole="link" testID={`real-credit-${file}`} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
          <Image source={c.image} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors aria-hidden />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt w="bold" size={14} numberOfLines={2}>
              {c.title}
            </Txt>
            <Txt size={13} color={colors.muted} numberOfLines={1}>
              {`${c.creator} · ${c.license}`}
            </Txt>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: radius.md, padding: 10, borderWidth: 1, borderColor: colors.line },
  thumb: { width: 64, height: 48, borderRadius: 10, backgroundColor: colors.line },
}));
