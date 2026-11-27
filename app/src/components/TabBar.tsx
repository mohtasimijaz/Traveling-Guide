import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressScale, Txt } from '@/components/ui';
import type { StringKey } from '@/lib/i18n';
import { useApp } from '@/state/AppContext';
import { colors, themed } from '@/theme';

export const TABS = [
  { name: 'index', href: '/', label: 'tab_explore', icon: 'compass-outline' },
  { name: 'map', href: '/map', label: 'tab_map', icon: 'map-outline' },
  { name: 'saved', href: '/saved', label: 'tab_saved', icon: 'heart-outline' },
  { name: 'profile', href: '/profile', label: 'tab_profile', icon: 'person-outline' },
] as const satisfies readonly { name: string; href: string; label: StringKey; icon: keyof typeof Ionicons.glyphMap }[];

/** Which tab a URL belongs to ("/" and anything unknown count as Explore). */
export function activeTab(pathname: string): (typeof TABS)[number]['name'] {
  const first = pathname.replace(/^\/+/, '').split('/')[0];
  return TABS.find((t) => t.name !== 'index' && t.name === first)?.name ?? 'index';
}

/**
 * Floating dark pill tab bar from the design; the active tab grows into a labelled coral pill.
 * It navigates with expo-router's `router` and reads the active tab from the URL, rather than
 * relying on the props React Navigation passes to custom tab bars (they differ between versions;
 * `navigation` was undefined on Expo SDK 58 and crashed the first tap).
 */
export function FloatingTabBar() {
  const insets = useSafeAreaInsets();
  const { t } = useApp();
  const current = activeTab(usePathname());
  return (
    <View style={[styles.bar, { bottom: Math.max(insets.bottom, 12) + 6 }]} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const focused = current === tab.name;
        const label = t(tab.label);
        return (
          <PressScale
            key={tab.name}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={label}
            testID={`tab-${tab.name}`}
            onPress={() => {
              if (!focused) router.navigate(tab.href);
            }}
            style={[styles.item, focused && styles.itemOn]}
          >
            <Ionicons name={tab.icon} size={21} color={focused ? colors.night : colors.mutedOnDark} />
            {focused ? (
              <Txt w="extrabold" size={14} color={colors.night} numberOfLines={1}>
                {label}
              </Txt>
            ) : null}
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 20,
    right: 20,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.inkBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
  },
  item: { height: 48, minWidth: 52, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  itemOn: { backgroundColor: colors.coral, paddingHorizontal: 18 },
}));
