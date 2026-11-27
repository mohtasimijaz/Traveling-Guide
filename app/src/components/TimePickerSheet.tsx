import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Sheet } from '@/components/Controls';
import { Button, Chip, IconButton, Txt } from '@/components/ui';
import { formatClock } from '@/lib/openingHours';
import { setHalf, stepTime } from '@/lib/planTime';
import { useApp } from '@/state/AppContext';
import { colors, radius, themed } from '@/theme';

/**
 * Picks any time of day: hour and minute steppers (minutes in 5s) and am/pm. Built from the app's
 * own controls, so it looks the same on every phone and needs no extra native code. Render it only
 * while it is open, so it starts from the current value each time.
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
          value={String(hour)}
          onDown={() => set(stepTime(clock, 'hour', -1))}
          onUp={() => set(stepTime(clock, 'hour', 1))}
          testID={`${testID}-hour`}
        />
        <Txt w="extrabold" size={28} style={{ marginTop: 22 }}>
          :
        </Txt>
        <Stepper
          label={t('timeMinute')}
          value={String(minute).padStart(2, '0')}
          onDown={() => set(stepTime(clock, 'minute', -1))}
          onUp={() => set(stepTime(clock, 'minute', 1))}
          testID={`${testID}-minute`}
        />
      </View>
      <View style={styles.half}>
        <Chip label="am" selected={!pm} onPress={() => set(setHalf(clock, 'am'))} testID={`${testID}-am`} />
        <Chip label="pm" selected={pm} onPress={() => set(setHalf(clock, 'pm'))} testID={`${testID}-pm`} />
      </View>
      <Button label={t('timeDone')} onPress={() => onDone(clock)} testID={`${testID}-done`} />
    </Sheet>
  );
}

function Stepper({ label, value, onDown, onUp, testID }: { label: string; value: string; onDown: () => void; onUp: () => void; testID: string }) {
  return (
    <View style={styles.stepper}>
      <Txt w="bold" size={12} color={colors.muted}>
        {label}
      </Txt>
      <View style={styles.stepperRow}>
        <IconButton icon="remove" label={`${label} −`} size={42} onPress={onDown} testID={`${testID}-down`} />
        <View style={styles.stepperValue}>
          <Txt w="extrabold" size={24} testID={`${testID}-value`}>
            {value}
          </Txt>
        </View>
        <IconButton icon="add" label={`${label} +`} size={42} onPress={onUp} testID={`${testID}-up`} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  display: { alignItems: 'center', gap: 2, paddingVertical: 4 },
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', gap: 10 },
  stepper: { alignItems: 'center', gap: 6 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepperValue: { minWidth: 58, height: 50, borderRadius: radius.md, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  half: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
}));
