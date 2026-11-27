import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { AreaPicker } from '@/components/Controls';
import { PhotoShade } from '@/components/PhotoShade';
import { Button, FadeIn, PressScale, Txt, useAnimatedValue } from '@/components/ui';
import type { Lang } from '@/lib/i18n';
import { PHOTOS } from '@/lib/photos';
import { useApp } from '@/state/AppContext';
import { colors, themed } from '@/theme';

type Step = 'intro' | 'consent' | 'location';

/** Faisal Mosque at dusk, slowly zooming in, fading into the page below. */
function Skyline() {
  const zoom = useAnimatedValue(0);
  const appear = useAnimatedValue(0);
  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(zoom, { toValue: 1, duration: 14000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(zoom, { toValue: 0, duration: 14000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [zoom, appear]);
  return (
    <View style={{ height: 330, overflow: 'hidden' }} aria-hidden testID="welcome-photo">
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: appear, transform: [{ scale: zoom.interpolate({ inputRange: [0, 1], outputRange: [1.02, 1.12] }) }] }]}>
        <Image source={PHOTOS.welcome} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="center" accessibilityIgnoresInvertColors />
      </Animated.View>
      <PhotoShade direction="down" strength={0.7} />
      <PhotoShade direction="up" strength={1} />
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
      style={[styles.langBtn, on && { backgroundColor: colors.cream }]}
    >
      <Txt w="bold" size={15} color={on ? colors.night : '#C5D3DA'}>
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
            <Ionicons name="location" size={22} color={colors.night} />
          </View>
          <View>
            <Txt w="extrabold" size={17} color={colors.cream}>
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
                <Txt w="extrabold" size={36} color={colors.cream} style={{ lineHeight: 40, letterSpacing: -1 }} accessibilityRole="header">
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
            <Txt w="extrabold" size={30} color={colors.cream} accessibilityRole="header">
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
                {agreed ? <Ionicons name="checkmark" size={18} color={colors.night} /> : null}
              </View>
              <Txt w="semibold" size={15} color={colors.cream} style={{ flex: 1 }}>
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
            <Txt w="extrabold" size={30} color={colors.cream} accessibilityRole="header">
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

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.night },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 28, paddingTop: 20 },
  logo: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: 28, gap: 18 },
  langRow: { flexDirection: 'row', gap: 6, padding: 5, backgroundColor: colors.ink2, borderRadius: 16 },
  langBtn: { flex: 1, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bigIcon: { width: 68, height: 68, borderRadius: 22, backgroundColor: colors.ink2, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  checkbox: { width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: '#5B7A88', alignItems: 'center', justifyContent: 'center' },
}));
