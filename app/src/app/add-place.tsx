import { router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES, inputStyle } from '@/components/Controls';
import { Banner, Button, Chip, IconButton, Txt } from '@/components/ui';
import { hasBackend } from '@/lib/config';
import type { StringKey } from '@/lib/i18n';
import type { Category } from '@/lib/types';
import { NotSignedInError, submitPlace } from '@/services/contributions';
import { useApp } from '@/state/AppContext';
import { colors } from '@/theme';

export default function AddPlace() {
  const insets = useSafeAreaInsets();
  const { t, location, session, track } = useApp();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>('eat');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (name.trim().length < 2) {
      setError(t('error_name'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await submitPlace({ name, category, lat: location.coords.lat, lng: location.coords.lng, notes });
      track('submit_place', { payload: { category } });
      setDone(true);
    } catch (e) {
      setError(e instanceof NotSignedInError ? t('signInToContribute') : t('tryAgainLater'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.sand }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 40, gap: 16 }} keyboardShouldPersistTaps="handled">
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} testID="back" />
        <Txt w="extrabold" size={28} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
          {t('addPlaceTitle')}
        </Txt>
        {!hasBackend() ? (
          <Banner text={t('backendMissing')} />
        ) : !session ? (
          <View style={{ gap: 12 }}>
            <Txt size={15} color={colors.muted}>
              {t('signInWhy')}
            </Txt>
            <Button label={t('signIn')} onPress={() => router.push('/login')} />
          </View>
        ) : done ? (
          <View style={{ gap: 12 }}>
            <Txt w="bold" size={16} color={colors.okText} testID="add-place-done">
              {t('submitted')}
            </Txt>
            <Button label={t('close')} onPress={() => router.back()} />
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('placeName')}
            </Txt>
            <TextInput value={name} onChangeText={(s) => { setName(s); setError(null); }} maxLength={120} style={inputStyle} testID="place-name-input" accessibilityLabel={t('placeName')} />
            <Txt w="bold" size={13} color={colors.muted}>
              {t('placeType')}
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CATEGORIES.map((c) => (
                <Chip key={c} label={t(`cat_${c}` as StringKey)} selected={category === c} onPress={() => setCategory(c)} />
              ))}
            </View>
            <TextInput value={notes} onChangeText={setNotes} placeholder={t('placeNotes')} placeholderTextColor={colors.placeholder} maxLength={500} multiline style={[inputStyle, { height: 90, paddingTop: 14, textAlignVertical: 'top' }]} />
            <Txt size={13} color={colors.muted} style={{ lineHeight: 19 }}>
              {t('placeLocationNote')}
            </Txt>
            {error ? <Txt size={13} color={colors.danger} testID="add-place-error">{error}</Txt> : null}
            <Button label={t('submit')} loading={busy} onPress={submit} testID="add-place-submit" />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
