import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { Animated, FlatList, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KARACHI_AREAS, type KarachiArea } from '@/lib/karachi';
import { bandLabel, BANDS } from '@/lib/price';
import type { Category, PriceBand } from '@/lib/types';
import { useApp } from '@/state/AppContext';
import { categoryStyle, colors, fonts, radius } from '@/theme';
import { Chip, PressScale, Txt, useAnimatedValue } from './ui';

export const CATEGORIES: Category[] = ['eat', 'stay', 'visit', 'need'];

export function CategoryTiles({ selected, onSelect }: { selected?: Category; onSelect: (c: Category) => void }) {
  const { t } = useApp();
  return (
    <View style={styles.tiles}>
      {CATEGORIES.map((c) => {
        const on = selected === c;
        const s = categoryStyle[c];
        return (
          <PressScale
            key={c}
            onPress={() => onSelect(c)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t(`cat_${c}`)}
            testID={`category-${c}`}
            style={[styles.tile, { backgroundColor: on ? s.solid : s.tint }]}
          >
            <View style={[styles.tileIcon, { backgroundColor: on ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.6)' }]}>
              <Ionicons name={s.icon as keyof typeof Ionicons.glyphMap} size={22} color={on ? colors.white : s.text} />
            </View>
            <Txt w="bold" size={12} color={on ? colors.white : s.text}>
              {t(`cat_${c}`)}
            </Txt>
          </PressScale>
        );
      })}
    </View>
  );
}

export function BudgetChips({ category, value, onChange }: { category: Category; value?: PriceBand; onChange: (b?: PriceBand) => void }) {
  const { t, lang } = useApp();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} style={styles.bleed}>
      <Chip label={t('anyBudget')} selected={!value} onPress={() => onChange(undefined)} testID="budget-any" />
      {BANDS.map((b) => (
        <Chip key={b} label={bandLabel(b, category, lang)} selected={value === b} onPress={() => onChange(value === b ? undefined : b)} testID={`budget-${b}`} />
      ))}
    </ScrollView>
  );
}

export function SearchField({
  value,
  onChangeText,
  onSubmit,
  autoFocus,
  placeholder,
}: {
  value: string;
  onChangeText: (s: string) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
  placeholder: string;
}) {
  return (
    <View style={styles.searchField}>
      <Ionicons name="search" size={18} color={colors.sea} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        autoFocus={autoFocus}
        placeholder={placeholder}
        placeholderTextColor="#7C8A90"
        returnKeyType="search"
        autoCorrect={false}
        maxLength={100}
        accessibilityLabel={placeholder}
        testID="search-input"
        style={styles.searchInput}
      />
      {value ? (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
          <Ionicons name="close-circle" size={18} color="#9AA6AB" />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Bottom sheet with a slide-up animation, used for forms and pickers. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const v = useAnimatedValue(0);
  useEffect(() => {
    Animated.spring(v, { toValue: visible ? 1 : 0, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
  }, [visible, v]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View
        style={[
          styles.sheet,
          { paddingBottom: insets.bottom + 18, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [400, 0] }) }] },
        ]}
      >
        <View style={styles.handle} />
        <View style={styles.sheetHeader}>
          <Txt w="extrabold" size={19} style={{ flex: 1 }} accessibilityRole="header">
            {title}
          </Txt>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
            <Ionicons name="close" size={24} color={colors.ink} />
          </Pressable>
        </View>
        {children}
      </Animated.View>
    </Modal>
  );
}

export function AreaPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (a: KarachiArea) => void }) {
  const { t, lang } = useApp();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('chooseArea')}>
      <FlatList
        data={KARACHI_AREAS}
        keyExtractor={(a) => a.name}
        style={{ maxHeight: 420 }}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              onPick(item);
              onClose();
            }}
            accessibilityRole="button"
            testID={`area-${item.name}`}
            style={({ pressed }) => [styles.areaRow, pressed && { backgroundColor: colors.sand }]}
          >
            <Ionicons name="location-outline" size={18} color={colors.sea} />
            <Txt w="semibold" size={15}>
              {lang === 'ur' ? item.nameUr : item.name}
            </Txt>
          </Pressable>
        )}
      />
    </Sheet>
  );
}

export function Stars({ value, onChange, size = 34 }: { value: number; onChange: (n: number) => void; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <PressScale key={n} onPress={() => onChange(n)} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`} testID={`star-${n}`} scaleTo={0.85}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={size} color="#E0A100" />
        </PressScale>
      ))}
    </View>
  );
}

export const inputStyle = {
  height: 52,
  borderRadius: radius.md,
  borderWidth: 1.5,
  borderColor: colors.lineStrong,
  backgroundColor: colors.white,
  paddingHorizontal: 16,
  fontFamily: fonts.semibold,
  fontSize: 16,
  color: colors.ink,
} as const;

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, height: 92, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: 8 },
  tileIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  chipRow: { gap: 8, paddingHorizontal: 20 },
  bleed: { marginHorizontal: -20, flexGrow: 0 },
  searchField: { height: 50, flex: 1, borderRadius: radius.md, backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.sea, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: colors.ink, paddingVertical: 0, height: '100%' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(11,31,42,0.45)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.sand, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, gap: 14 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#DCD5C8' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center' },
  areaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
});
