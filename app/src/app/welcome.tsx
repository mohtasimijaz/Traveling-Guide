import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { AreaPicker } from '@/components/Controls';
import { Button, FadeIn, PressScale, Txt, useAnimatedValue } from '@/components/ui';
import type { Lang } from '@/lib/i18n';
import { useApp } from '@/state/AppContext';
import { colors } from '@/theme';

type Step = 'intro' | 'consent' | 'location';

function Skyline() {
  const sun = useAnimatedValue(0);
  const wave = useAnimatedValue(0);
  useEffect(() => {
    Animated.timing(sun, { toValue: 1, duration: 1400, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(wave, { toValue: 1, duration: 3000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(wave, { toValue: 0, duration: 3000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [sun, wave]);
  return (
    <View style={{ height: 300, overflow: 'hidden' }} aria-hidden>
      <Animated.View
        style={{ position: 'absolute', left: 190, top: 40, opacity: sun, transform: [{ translateY: sun.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }}
      >
        <Svg width={160} height={160}>
          <Circle cx={80} cy={80} r={78} fill={colors.coral} opacity={0.3} />
          <Circle cx={80} cy={80} r={58} fill={colors.coral} />
        </Svg>
      </Animated.View>
      <Svg width="100%" height={300} viewBox="0 0 390 300" preserveAspectRatio="xMidYMax slice" style={StyleSheet.absoluteFill}>
        <Path d="M0 200 L40 200 L40 164 L62 164 L62 186 L84 186 L84 146 L100 146 L100 186 L118 186 L118 172 L132 172 L132 200 Z" fill="#133446" />
        <Path d="M150 200 L150 176 Q150 146 186 138 Q222 146 222 176 L222 200 Z" fill="#1A4257" />
        <Rect x={160} y={176} width={52} height={24} fill="#1A4257" />
        <Path d="M240 200 L240 154 L258 154 L258 138 L272 138 L272 154 L290 154 L290 200 Z" fill="#133446" />
        <Path d="M300 200 L300 122 L318 110 L336 122 L336 200 Z" fill="#163B4E" />
        <Path d="M346 200 L346 160 L390 160 L390 200 Z" fill="#133446" />
        <Rect x={0} y={200} width={390} height={100} fill="#0E2C3A" />
      </Svg>
      <Animated.View style={{ position: 'absolute', left: -40, top: 216, transform: [{ translateX: wave.interpolate({ inputRange: [0, 1], outputRange: [0, -30] }) }] }}>
        <Svg width={480} height={80}>
          <Path d="M0 10 Q20 0 40 10 T80 10 T120 10 T160 10 T200 10 T240 10 T280 10 T320 10 T360 10 T400 10 T440 10 T480 10" stroke="#2A6A7C" strokeWidth={3} fill="none" />
          <Path d="M0 40 Q20 30 40 40 T80 40 T120 40 T160 40 T200 40 T240 40 T280 40 T320 40 T360 40 T400 40 T440 40 T480 40" stroke="#1E5466" strokeWidth={3} fill="none" />
        </Svg>
      </Animated.View>
    </View>
  );
}

function LangButton({ value, label, current, onPick }: { value: Lang; label: string; current: Lang; onPick: (l: Lang) => void }) {
  const on = current === value;
  return (
    <PressScale
      onPress={() => onPick(value)}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      testID={`lang-${value}`}
      style={[styles.langBtn, on && { backgroundColor: colors.sand }]}
    >
      <Txt w="bold" size={15} color={on ? colors.ink : '#C5D3DA'}>
        {label}
      </Txt>
    </PressScale>
  );
}

export default function Welcome() {
  const insets = useSafeAreaInsets();
  const { t, lang, setLang, completeOnboarding, enableLocation, chooseArea } = useApp();
  const [step, setStep] = useState<Step>('intro');
  const [agreed, setAgreed] = useState(false);
  const [showError, setShowError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [areaOpen, setAreaOpen] = useState(false);

  const finish = () => router.replace('/(tabs)');

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} bounces={false}>
        <FadeIn style={styles.brand}>
          <View style={styles.logo}>
            <Ionicons name="location" size={22} color={colors.ink} />
          </View>
          <View>
            <Txt w="extrabold" size={17} color={colors.sand}>
              {t('appName')}
            </Txt>
            <Txt w="medium" size={12} color="#9FB3BD">
              {t('tagline')}
            </Txt>
          </View>
        </FadeIn>

        {step === 'intro' && (
          <>
            <Skyline />
            <View style={styles.pad}>
              <FadeIn delay={150}>
                <Txt w="extrabold" size={36} color={colors.sand} style={{ lineHeight: 40, letterSpacing: -1 }} accessibilityRole="header">
                  {t('welcomeTitle1')}
                  {'\n'}
                  <Txt w="extrabold" size={36} color={colors.coral}>
                    {t('welcomeTitle2')}
                  </Txt>
                </Txt>
              </FadeIn>
              <FadeIn delay={300}>
                <Txt size={16} color="#C5D3DA" style={{ lineHeight: 24 }}>
                  {t('welcomeBody')}
                </Txt>
              </FadeIn>
              <FadeIn delay={450} style={{ gap: 10 }}>
                <Txt w="semibold" size={12} color="#9FB3BD" style={{ letterSpacing: 0.6 }}>
                  {t('chooseLanguage').toUpperCase()}
                </Txt>
                <View style={styles.langRow}>
                  <LangButton value="en" label="English" current={lang} onPick={setLang} />
                  <LangButton value="ur" label="اردو" current={lang} onPick={setLang} />
                </View>
              </FadeIn>
              <FadeIn delay={600} style={{ gap: 12 }}>
                <Button label={t('startExploring')} variant="accent" icon="arrow-forward" onPress={() => setStep('consent')} testID="start" />
                <Txt size={13} color="#9FB3BD" style={{ textAlign: 'center' }}>
                  {t('freeNoSignup')}
                </Txt>
              </FadeIn>
            </View>
          </>
        )}

        {step === 'consent' && (
          <FadeIn style={[styles.pad, { paddingTop: 40 }]}>
            <View style={styles.bigIcon}>
              <Ionicons name="shield-checkmark-outline" size={34} color={colors.coral} />
            </View>
            <Txt w="extrabold" size={30} color={colors.sand} accessibilityRole="header">
              {t('consentTitle')}
            </Txt>
            <Txt size={15} color="#C5D3DA" style={{ lineHeight: 23 }}>
              {t('consentBody')}
            </Txt>
            <Pressable onPress={() => router.push('/privacy')} accessibilityRole="link">
              <Txt w="bold" size={14} color={colors.coral}>
                {t('readPrivacy')}
              </Txt>
            </Pressable>
            <Pressable
              onPress={() => {
                setAgreed(!agreed);
                setShowError(false);
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
              testID="consent-checkbox"
              style={styles.checkRow}
            >
              <View style={[styles.checkbox, agreed && { backgroundColor: colors.coral, borderColor: colors.coral }]}>
                {agreed ? <Ionicons name="checkmark" size={18} color={colors.ink} /> : null}
              </View>
              <Txt w="semibold" size={15} color={colors.sand} style={{ flex: 1 }}>
                {t('consentAgree')}
              </Txt>
            </Pressable>
            {showError ? (
              <Txt size={13} color="#FF9B7A" testID="consent-error">
                {t('consentRequired')}
              </Txt>
            ) : null}
            <Button
              label={t('consentAgree')}
              variant="accent"
              testID="consent-continue"
              onPress={async () => {
                if (!agreed) {
                  setShowError(true);
                  return;
                }
                await completeOnboarding(true);
                setStep('location');
              }}
            />
            <Pressable
              onPress={async () => {
                await completeOnboarding(false);
                setStep('location');
              }}
              accessibilityRole="button"
              testID="consent-skip"
              style={{ alignSelf: 'center', padding: 8 }}
            >
              <Txt w="semibold" size={14} color="#9FB3BD">
                {t('continueWithoutSharing')}
              </Txt>
            </Pressable>
          </FadeIn>
        )}

        {step === 'location' && (
          <FadeIn style={[styles.pad, { paddingTop: 40 }]}>
            <View style={styles.bigIcon}>
              <Ionicons name="navigate-outline" size={34} color={colors.coral} />
            </View>
            <Txt w="extrabold" size={30} color={colors.sand} accessibilityRole="header">
              {t('locationTitle')}
            </Txt>
            <Txt size={15} color="#C5D3DA" style={{ lineHeight: 23 }}>
              {t('locationBody')}
            </Txt>
            <Button
              label={t('allowLocation')}
              variant="accent"
              icon="locate"
              loading={busy}
              testID="allow-location"
              onPress={async () => {
                setBusy(true);
                await enableLocation();
                setBusy(false);
                finish();
              }}
            />
            <Button label={t('pickArea')} variant="outlineLight" style={{ borderColor: '#2A4A5A' }} onPress={() => setAreaOpen(true)} testID="pick-area" />
            <AreaPicker
              visible={areaOpen}
              onClose={() => setAreaOpen(false)}
              onPick={(a) => {
                chooseArea(a);
                finish();
              }}
            />
          </FadeIn>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 28, paddingTop: 20 },
  logo: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: 28, gap: 18 },
  langRow: { flexDirection: 'row', gap: 6, padding: 5, backgroundColor: colors.ink2, borderRadius: 16 },
  langBtn: { flex: 1, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bigIcon: { width: 68, height: 68, borderRadius: 22, backgroundColor: colors.ink2, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  checkbox: { width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: '#5B7A88', alignItems: 'center', justifyContent: 'center' },
});
