import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { TextInput, View } from 'react-native';
import { hasBackend } from '@/lib/config';
import { validateReportedAmount } from '@/lib/price';
import type { Place } from '@/lib/types';
import { NotSignedInError, ratePlace, reportPrice, reportProblem, uploadPlacePhoto, type ProblemKind } from '@/services/contributions';
import { useApp } from '@/state/AppContext';
import { colors } from '@/theme';
import { inputStyle, Sheet, Stars } from './Controls';
import { Button, Chip, Txt } from './ui';

export type ContributeKind = 'price' | 'rate' | 'photo' | 'problem';

/** Explains why the form can't be used yet (no server, or not signed in). Null when it can. */
function useBlocker() {
  const { session, t } = useApp();
  if (!hasBackend()) return { text: t('backendMissing'), signIn: false };
  if (!session) return { text: t('signInWhy'), signIn: true };
  return null;
}

export function ContributeSheet({ kind, place, onClose }: { kind: ContributeKind | null; place: Place; onClose: () => void }) {
  const { t, track } = useApp();
  const blocker = useBlocker();
  const [amount, setAmount] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<ProblemKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const reset = () => {
    setAmount('');
    setRating(0);
    setComment('');
    setProblem(null);
    setError(null);
    setDone(false);
    setBusy(false);
  };
  const close = () => {
    reset();
    onClose();
  };

  const run = async (fn: () => Promise<void>, event: 'report_price' | 'rate' | 'add_photo') => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      track(event, { placeId: place.id });
      setDone(true);
    } catch (e) {
      setError(e instanceof NotSignedInError ? t('signInToContribute') : t('tryAgainLater'));
    } finally {
      setBusy(false);
    }
  };

  const title = kind === 'price' ? t('reportPriceTitle') : kind === 'rate' ? t('rateTitle') : kind === 'photo' ? t('addPhoto') : t('problemTitle');

  let body: React.ReactNode;
  if (done) {
    body = (
      <View style={{ gap: 14 }}>
        <Txt w="bold" size={16} color={colors.okText} testID="contribute-done">
          {kind === 'photo' || kind === 'problem' ? t('submitted') : t('thanks')}
        </Txt>
        <Button label={t('close')} onPress={close} />
      </View>
    );
  } else if (blocker) {
    body = (
      <View style={{ gap: 14 }}>
        <Txt size={15} color={colors.muted} style={{ lineHeight: 22 }} testID="contribute-blocked">
          {blocker.text}
        </Txt>
        {blocker.signIn ? (
          <Button
            label={t('signIn')}
            onPress={() => {
              close();
              router.push('/login');
            }}
          />
        ) : (
          <Button label={t('close')} variant="outline" onPress={close} />
        )}
      </View>
    );
  } else if (kind === 'price') {
    body = (
      <View style={{ gap: 12 }}>
        <Txt size={14} color={colors.muted}>
          {t('reportPriceHint')}
        </Txt>
        <TextInput
          value={amount}
          onChangeText={(s) => {
            setAmount(s);
            setError(null);
          }}
          keyboardType="number-pad"
          placeholder={t('amountPlaceholder')}
          placeholderTextColor={colors.placeholder}
          maxLength={9}
          accessibilityLabel={t('reportPriceTitle')}
          testID="amount-input"
          style={inputStyle}
        />
        {error ? <Txt size={13} color={colors.danger} testID="form-error">{error}</Txt> : null}
        <Button
          label={t('submit')}
          loading={busy}
          testID="submit-price"
          onPress={() => {
            const v = validateReportedAmount(amount);
            if (v.error) {
              setError(t(`error_${v.error}`));
              return;
            }
            void run(() => reportPrice(place.id, v.amount!), 'report_price');
          }}
        />
      </View>
    );
  } else if (kind === 'rate') {
    body = (
      <View style={{ gap: 14 }}>
        <Stars value={rating} onChange={(n) => { setRating(n); setError(null); }} />
        <TextInput
          value={comment}
          onChangeText={setComment}
          placeholder={t('commentPlaceholder')}
          placeholderTextColor={colors.placeholder}
          multiline
          maxLength={500}
          testID="comment-input"
          style={[inputStyle, { height: 96, paddingTop: 14, textAlignVertical: 'top' }]}
        />
        {error ? <Txt size={13} color={colors.danger} testID="form-error">{error}</Txt> : null}
        <Button
          label={t('submit')}
          loading={busy}
          testID="submit-rating"
          onPress={() => {
            if (rating < 1 || rating > 5) {
              setError(t('error_rating'));
              return;
            }
            void run(() => ratePlace(place.id, rating, comment), 'rate');
          }}
        />
      </View>
    );
  } else if (kind === 'photo') {
    body = (
      <View style={{ gap: 12 }}>
        <Txt size={14} color={colors.muted} style={{ lineHeight: 21 }}>
          {t('photoRules')}
        </Txt>
        {error ? <Txt size={13} color={colors.danger}>{error}</Txt> : null}
        <Button
          label={t('takePhoto')}
          icon="camera-outline"
          loading={busy}
          onPress={async () => {
            const perm = await ImagePicker.requestCameraPermissionsAsync();
            if (!perm.granted) return;
            const res = await ImagePicker.launchCameraAsync({ quality: 0.8 });
            if (!res.canceled && res.assets[0]) void run(() => uploadPlacePhoto(place.id, res.assets[0].uri), 'add_photo');
          }}
        />
        <Button
          label={t('choosePhoto')}
          icon="images-outline"
          variant="outline"
          onPress={async () => {
            const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
            if (!res.canceled && res.assets[0]) void run(() => uploadPlacePhoto(place.id, res.assets[0].uri), 'add_photo');
          }}
        />
      </View>
    );
  } else if (kind === 'problem') {
    const kinds: ProblemKind[] = ['closed', 'hours', 'location', 'other'];
    body = (
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {kinds.map((k) => (
            <Chip key={k} label={t(`problem_${k}`)} selected={problem === k} onPress={() => setProblem(k)} testID={`problem-${k}`} />
          ))}
        </View>
        <TextInput value={comment} onChangeText={setComment} placeholder={t('commentPlaceholder')} placeholderTextColor={colors.placeholder} maxLength={500} style={inputStyle} />
        {error ? <Txt size={13} color={colors.danger}>{error}</Txt> : null}
        <Button
          label={t('submit')}
          loading={busy}
          onPress={async () => {
            if (!problem) {
              setError(t('problemTitle'));
              return;
            }
            setBusy(true);
            try {
              await reportProblem(place.id, problem, comment);
              setDone(true);
            } catch {
              setError(t('tryAgainLater'));
            } finally {
              setBusy(false);
            }
          }}
        />
      </View>
    );
  }

  return (
    <Sheet visible={kind !== null} onClose={close} title={title}>
      {body}
    </Sheet>
  );
}
