import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { inputStyle } from '@/components/Controls';
import { Button, IconButton, Txt } from '@/components/ui';
import { authErrorKey, isValidEmail, isValidOtp, OTP_MAX_LENGTH, RESEND_WAIT_SECONDS, sendEmailCode, verifyEmailCode } from '@/services/auth';
import { useApp } from '@/state/AppContext';
import { colors } from '@/theme';

export default function Login() {
  const insets = useSafeAreaInsets();
  const { t } = useApp();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const waitSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  // Tick once a second while the "send a new code" timer runs.
  useEffect(() => {
    if (!resendAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [resendAt]);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendEmailCode(email);
      setCode('');
      setStage('code');
      setNow(Date.now());
      setResendAt(Date.now() + RESEND_WAIT_SECONDS * 1000);
    } catch (e) {
      console.warn('[auth] sending the code failed:', (e as { code?: string })?.code, (e as Error)?.message);
      setError(t(authErrorKey(e)));
    } finally {
      setBusy(false);
    }
  };

  const submitEmail = async () => {
    if (!isValidEmail(email)) {
      setError(t('error_email'));
      return;
    }
    await sendCode();
  };

  const submitCode = async () => {
    if (!isValidOtp(code)) {
      setError(t('error_code'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email, code);
      router.back();
    } catch (e) {
      // Shows in the Expo terminal, so the real reason is visible while testing.
      console.warn('[auth] verifying the code failed:', (e as { code?: string })?.code, (e as Error)?.message);
      setError(t(authErrorKey(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.sand }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, gap: 18 }} keyboardShouldPersistTaps="handled">
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} testID="back" />
        <Txt w="extrabold" size={28} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
          {t('signIn')}
        </Txt>
        <Txt size={15} color={colors.muted} style={{ lineHeight: 22 }}>
          {stage === 'email' ? t('signInWhy') : t('codeSent', { email: email.trim() })}
        </Txt>
        {stage === 'email' ? (
          <View style={{ gap: 12 }}>
            <TextInput
              value={email}
              onChangeText={(s) => {
                setEmail(s);
                setError(null);
              }}
              placeholder={t('emailPlaceholder')}
              placeholderTextColor={colors.placeholder}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              accessibilityLabel={t('email')}
              testID="email-input"
              style={inputStyle}
              onSubmitEditing={submitEmail}
            />
            {error ? <Txt size={13} color={colors.danger} testID="login-error">{error}</Txt> : null}
            <Button label={t('sendCode')} loading={busy} onPress={submitEmail} testID="send-code" />
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <TextInput
              value={code}
              onChangeText={(s) => {
                setCode(s.replace(/\D/g, '').slice(0, OTP_MAX_LENGTH));
                setError(null);
              }}
              placeholder={t('codePlaceholder')}
              placeholderTextColor={colors.placeholder}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              accessibilityLabel={t('codePlaceholder')}
              testID="code-input"
              style={[inputStyle, { letterSpacing: 6, fontSize: 22 }]}
              onSubmitEditing={submitCode}
            />
            {error ? <Txt size={13} color={colors.danger} testID="login-error">{error}</Txt> : null}
            <Button label={t('verify')} loading={busy} onPress={submitCode} testID="verify-code" />
            <Txt size={13} color={colors.muted} style={{ lineHeight: 19 }}>
              {t('newestCodeHint')}
            </Txt>
            <Button
              label={waitSeconds > 0 ? t('resendIn', { s: waitSeconds }) : t('resendCode')}
              variant="outline"
              onPress={waitSeconds > 0 || busy ? undefined : sendCode}
              accessibilityLabel={t('resendCode')}
              testID="resend-code"
            />
            <Button
              label={t('changeEmail')}
              variant="outline"
              onPress={() => {
                setStage('email');
                setCode('');
                setError(null);
              }}
              testID="change-email"
            />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
