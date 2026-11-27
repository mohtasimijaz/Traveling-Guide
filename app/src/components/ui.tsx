import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { colors, fonts, radius, themed } from '@/theme';

type Weight = keyof typeof fonts;

/**
 * One Animated.Value for the component's lifetime. React Native's own useAnimatedValue is missing
 * from react-native-web, so this works on phones and in the browser alike.
 */
export function useAnimatedValue(initial: number): Animated.Value {
  const [value] = useState(() => new Animated.Value(initial));
  return value;
}

export function Txt({
  w = 'regular',
  size = 15,
  color = colors.ink,
  style,
  ...rest
}: TextProps & { w?: Weight; size?: number; color?: string }) {
  return <Text {...rest} style={[{ fontFamily: fonts[w], fontSize: size, color }, style]} />;
}

/** Slides content up and fades it in when it first appears. */
export function FadeIn({ delay = 0, children, style }: { delay?: number; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const v = useAnimatedValue(0);
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 450, delay, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

// Style keys that position the control within its parent. They must sit on the outer Pressable;
// on the inner animated layer they would be ignored (e.g. flex: 1 in a row would not stretch).
const OUTER_KEYS = ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'position', 'top', 'left', 'right', 'bottom', 'zIndex', 'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical'] as const;

export function splitPressStyle(style: StyleProp<ViewStyle>): { outer: ViewStyle; inner: ViewStyle } {
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(flat)) ((OUTER_KEYS as readonly string[]).includes(k) ? outer : inner)[k] = v;
  // A stretched control's visible layer must fill it too.
  if (outer.flex !== undefined || outer.flexGrow !== undefined) inner.flexGrow = 1;
  return { outer: outer as ViewStyle, inner: inner as ViewStyle };
}

/** Pressable that shrinks slightly while pressed. */
export function PressScale({ style, children, scaleTo = 0.97, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; scaleTo?: number; children: React.ReactNode }) {
  const s = useAnimatedValue(1);
  const to = (value: number) => Animated.spring(s, { toValue: value, useNativeDriver: Platform.OS !== 'web', speed: 40, bounciness: 6 }).start();
  const { outer, inner } = splitPressStyle(style);
  return (
    <Pressable {...rest} style={outer} onPressIn={(e) => { to(scaleTo); rest.onPressIn?.(e); }} onPressOut={(e) => { to(1); rest.onPressOut?.(e); }}>
      <Animated.View style={[inner, { transform: [{ scale: s }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, testID }: { label: string; selected?: boolean; onPress?: () => void; testID?: string }) {
  return (
    <PressScale
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={[styles.chip, selected ? styles.chipOn : styles.chipOff]}
    >
      <Txt w="bold" size={14} color={selected ? colors.selectedText : colors.ink}>
        {label}
      </Txt>
    </PressScale>
  );
}

/** outlineLight: an outline button on a dark background. */
type ButtonVariant = 'primary' | 'accent' | 'outline' | 'outlineLight' | 'dark';

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading,
  style,
  testID,
  accessibilityLabel,
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const bg = { primary: colors.sea, accent: colors.coral, outline: 'transparent', outlineLight: 'transparent', dark: colors.inkBg }[variant];
  const fg = { primary: colors.white, accent: colors.night, outline: colors.ink, outlineLight: colors.cream, dark: colors.cream }[variant];
  return (
    <PressScale
      onPress={loading ? undefined : onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ busy: !!loading }}
      style={[styles.button, { backgroundColor: bg }, (variant === 'outline' || variant === 'outlineLight') && styles.buttonOutline, style]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={19} color={fg} /> : null}
          <Txt w="extrabold" size={16} color={fg}>
            {label}
          </Txt>
        </>
      )}
    </PressScale>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color = colors.ink,
  bg = colors.card,
  size = 46,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  label: string;
  color?: string;
  bg?: string;
  size?: number;
  testID?: string;
}) {
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      scaleTo={0.92}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name={icon} size={size * 0.43} color={color} />
    </PressScale>
  );
}

/** The pulsing "you are here" dot. */
export function PulseDot({ color = colors.sea, size = 12 }: { color?: string; size?: number }) {
  const v = useAnimatedValue(0);
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.8] }) }],
        }}
      />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, borderWidth: 2, borderColor: colors.sand }} />
    </View>
  );
}

/** Grey placeholder blocks that shimmer while content loads. */
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const v = useAnimatedValue(0.5);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(v, { toValue: 0.5, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={[{ backgroundColor: colors.skeleton, borderRadius: radius.md, opacity: v }, style]} />;
}

export function EmptyState({ icon, title, body, action }: { icon: keyof typeof Ionicons.glyphMap; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <FadeIn style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={30} color={colors.sea} />
      </View>
      <Txt w="extrabold" size={18} style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      {body ? (
        <Txt size={14} color={colors.muted} style={{ textAlign: 'center', lineHeight: 21 }}>
          {body}
        </Txt>
      ) : null}
      {action}
    </FadeIn>
  );
}

export function Banner({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warn' }) {
  return (
    <View style={[styles.banner, tone === 'warn' ? { backgroundColor: colors.estTint } : { backgroundColor: colors.seaTint }]} accessibilityRole="alert">
      <Ionicons name={tone === 'warn' ? 'cloud-offline-outline' : 'information-circle-outline'} size={18} color={tone === 'warn' ? colors.estText : colors.seaDark} />
      <Txt size={13} w="semibold" color={tone === 'warn' ? colors.estText : colors.seaDark} style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );
}

export function SectionTitle({ title, action, onAction, style }: { title: string; action?: string; onAction?: () => void; style?: StyleProp<TextStyle> }) {
  return (
    <View style={styles.sectionRow}>
      <Txt w="extrabold" size={19} style={[{ letterSpacing: -0.3 }, style]} accessibilityRole="header">
        {title}
      </Txt>
      {action ? (
        <Pressable onPress={onAction} accessibilityRole="button" hitSlop={10}>
          <Txt w="bold" size={14} color={colors.sea}>
            {action}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  chip: { height: 40, paddingHorizontal: 16, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  chipOn: { backgroundColor: colors.selectedBg, borderColor: colors.selectedBg },
  chipOff: { backgroundColor: colors.card, borderColor: colors.lineStrong },
  button: { height: 56, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18 },
  buttonOutline: { borderWidth: 1.5, borderColor: colors.outlineBorder },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40, paddingHorizontal: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: colors.seaTint, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.md },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
}));
