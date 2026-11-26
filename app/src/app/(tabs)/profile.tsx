import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Txt } from '@/components/ui';
import { appVersionLabel } from '@/lib/appVersion';
import { hasBackend } from '@/lib/config';
import { cityName, regionName } from '@/lib/regions';
import { signOut } from '@/services/auth';
import { useApp } from '@/state/AppContext';
import { colors, radius } from '@/theme';

function Row({ icon, label, onPress, value, testID }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress?: () => void; value?: string; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={20} color={colors.sea} />
      <Txt w="semibold" size={15} style={{ flex: 1 }}>
        {label}
      </Txt>
      {value ? (
        <Txt size={14} color={colors.muted}>
          {value}
        </Txt>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color="#9AA6AB" />
    </Pressable>
  );
}

export default function Profile() {
  const insets = useSafeAreaInsets();
  const { t, lang, setLang, session, consent, completeOnboarding, location } = useApp();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.sand }} contentContainerStyle={{ paddingTop: insets.top + 20, paddingHorizontal: 20, paddingBottom: insets.bottom + 120, gap: 18 }}>
      <Txt w="extrabold" size={28} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
        {t('profileTitle')}
      </Txt>

      <View style={styles.card}>
        <View style={styles.avatar}>
          <Ionicons name="person" size={26} color={colors.sand} />
        </View>
        {session ? (
          <View style={{ gap: 10, flex: 1 }}>
            <Txt w="bold" size={15} testID="signed-in-as">
              {t('signedInAs', { email: session.email ?? '' })}
            </Txt>
            <Button label={t('signOut')} variant="outline" style={{ height: 44 }} onPress={() => signOut().catch(() => {})} testID="sign-out" />
          </View>
        ) : (
          <View style={{ gap: 10, flex: 1 }}>
            <Txt size={14} color={colors.muted} style={{ lineHeight: 20 }}>
              {hasBackend() ? t('signInWhy') : t('backendMissing')}
            </Txt>
            {hasBackend() ? <Button label={t('signIn')} style={{ height: 44 }} onPress={() => router.push('/login')} testID="sign-in" /> : null}
          </View>
        )}
      </View>

      <View style={styles.group}>
        <Row icon="language-outline" label={t('language')} value={lang === 'en' ? 'English' : 'اردو'} onPress={() => setLang(lang === 'en' ? 'ur' : 'en')} testID="toggle-language" />
        <Row icon="calendar-outline" label={t('eventsTitle', { city: regionName(location.region, lang) || cityName(location.city, lang) || location.cityLabel || location.label })} onPress={() => router.push('/events')} />
        <Row icon="add-circle-outline" label={t('addPlaceTitle')} onPress={() => router.push('/add-place')} />
        <Row icon="shield-checkmark-outline" label={t('privacy')} onPress={() => router.push('/privacy')} />
        <Row icon="images-outline" label={t('photoCredits')} onPress={() => router.push('/credits')} testID="photo-credits" />
        <Row
          icon="analytics-outline"
          label={t('usageSharing')}
          value={consent ? t('on') : t('off')}
          onPress={() => void completeOnboarding(!consent)}
          testID="toggle-consent"
        />
      </View>

      <Txt size={12} color={colors.muted} style={{ lineHeight: 18 }}>
        {[t('about'), appVersionLabel()].filter(Boolean).join(' · ')}{'\n'}
        {t('dataCredit')}
      </Txt>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: 16, flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  group: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
});
