import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Sheet } from '@/components/Controls';
import { Button, Chip, Txt } from '@/components/ui';
import { formatClock } from '@/lib/openingHours';
import { setHalf, setHour12, setMinute, stepTime } from '@/lib/planTime';
import { useApp } from '@/state/AppContext';
import { colors, fonts, radius, themed } from '@/theme';

/**
 * Picks any time of day, to the minute. Type the hour or minutes with the keyboard, or use + and −
 * (one minute or hour a step; hold to keep going, faster the longer you hold), and am/pm. Built from
 * the app's own controls, so it looks the same on every phone and needs no extra native code. Render
 * it only while it is open, so it starts from the current value each time.
 */
export function TimePickerSheet({
  visible,
  title,
  value,
  note,
  onClose,
  onDone,
  testID = 'time-picker',
}: {
  visible: boolean;
  title: string;
  /** Minutes after midnight (0–1439). */
  value: number;
  /** A line under the time, such as "next day". */
  note?: (clock: number) => string | null;
  onClose: () => void;
  onDone: (clock: number) => void;
  testID?: string;
}) {
  const { t } = useApp();
  // Mounted only while open (see the planner), so each opening starts from `value`.
  const [clock, set] = useState(value);

  const h24 = Math.floor(clock / 60);
  const hour = h24 % 12 === 0 ? 12 : h24 % 12;
  const minute = clock % 60;
  const pm = h24 >= 12;
  const extra = note?.(clock) ?? null;

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <View style={styles.display} testID={testID}>
        <Txt w="extrabold" size={40} testID={`${testID}-value`}>
          {formatClock(clock)}
        </Txt>
        {extra ? (
          <Txt w="bold" size={13} color={colors.coral} testID={`${testID}-note`}>
            {extra}
          </Txt>
        ) : null}
      </View>
      <View style={styles.row}>
        <Stepper
          label={t('timeHour')}
          value={hour}
          pad={false}
          min={1}
          max={12}
          onType={(n) => set((c) => setHour12(c, n))}
          onStep={(dir) => set((c) => stepTime(c, 'hour', dir))}
          testID={`${testID}-hour`}
        />
        <Txt w="extrabold" size={28} style={{ marginTop: 22 }}>
          :
        </Txt>
        <Stepper
          label={t('timeMinute')}
          value={minute}
          pad
          min={0}
          max={59}
          onType={(n) => set((c) => setMinute(c, n))}
          onStep={(dir) => set((c) => stepTime(c, 'minute', dir))}
          testID={`${testID}-minute`}
        />
      </View>
      <View style={styles.half}>
        <Chip label="am" selected={!pm} onPress={() => set(setHalf(clock, 'am'))} testID={`${testID}-am`} />
        <Chip label="pm" selected={pm} onPress={() => set(setHalf(clock, 'pm'))} testID={`${testID}-pm`} />
      </View>
      <Txt size={12} color={colors.muted} style={{ textAlign: 'center' }}>
        {t('timeTypeHint')}
      </Txt>
      <Button label={t('timeDone')} onPress={() => onDone(clock)} testID={`${testID}-done`} />
    </Sheet>
  );
}

/** + or − that steps once on a tap and keeps stepping while held, faster the longer it is held. */
function RepeatButton({ icon, label, onStep, testID }: { icon: 'add' | 'remove'; label: string; onStep: () => void; testID: string }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const step = useRef(onStep);
  useEffect(() => {
    step.current = onStep;
  });
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  // Held: keep stepping until released, getting faster.
  const repeat = () => {
    stop();
    let delay = 140;
    const tick = () => {
      step.current();
      delay = Math.max(35, delay * 0.85);
      timer.current = setTimeout(tick, delay);
    };
    tick();
  };
  return (
    <Pressable
      onPress={() => step.current()}
      onLongPress={repeat}
      delayLongPress={400}
      onPressOut={stop}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={icon} size={18} color={colors.ink} />
    </Pressable>
  );
}

function Stepper({
  label,
  value,
  pad,
  min,
  max,
  onType,
  onStep,
  testID,
}: {
  label: string;
  value: number;
  /** Show 5 as "05" (minutes). */
  pad: boolean;
  min: number;
  max: number;
  onType: (n: number) => void;
  onStep: (dir: 1 | -1) => void;
  testID: string;
}) {
  const shown = pad ? String(value).padStart(2, '0') : String(value);
  // While typing, the box shows exactly what was typed; the time updates as soon as it is a valid number.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <View style={styles.stepper}>
      <Txt w="bold" size={12} color={colors.muted}>
        {label}
      </Txt>
      <View style={styles.stepperRow}>
        <RepeatButton icon="remove" label={`${label} −`} onStep={() => onStep(-1)} testID={`${testID}-down`} />
        <TextInput
          value={draft ?? shown}
          onFocus={() => setDraft('')}
          onChangeText={(text) => {
            const digits = text.replace(/[^0-9]/g, '').slice(0, 2);
            setDraft(digits);
            const n = Number(digits);
            if (digits !== '' && n >= min && n <= max) onType(n);
          }}
          onBlur={() => setDraft(null)}
          onSubmitEditing={() => setDraft(null)}
          keyboardType="number-pad"
          inputMode="numeric"
          maxLength={2}
          selectTextOnFocus
          returnKeyType="done"
          accessibilityLabel={label}
          testID={`${testID}-value`}
          style={styles.stepperValue}
        />
        <RepeatButton icon="add" label={`${label} +`} onStep={() => onStep(1)} testID={`${testID}-up`} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  display: { alignItems: 'center', gap: 2, paddingVertical: 4 },
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', gap: 10 },
  stepper: { alignItems: 'center', gap: 6 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  stepperValue: {
    width: 64,
    height: 50,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.line,
    textAlign: 'center',
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.ink,
    paddingVertical: 0,
  },
  half: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
}));
