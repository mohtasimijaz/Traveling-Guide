import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AreaPicker, inputStyle } from '@/components/Controls';
import { placeWhere } from '@/components/PlaceBits';
import { TimePickerSheet } from '@/components/TimePickerSheet';
import { Banner, Button, Chip, FadeIn, IconButton, PressScale, Skeleton, Txt } from '@/components/ui';
import { capacityWarning, DEFAULT_KM_PER_LITRE, DEFAULT_PLANNER_SETTINGS, isOwnVehicle, ROAD_FACTOR, TRANSPORTS, type Leg, type PlannerSettings, type Transport } from '@/lib/fares';
import { formatDistance, formatMinutes } from '@/lib/geo';
import type { StringKey } from '@/lib/i18n';
import { googleMapsDirectionsUrl } from '@/lib/navigation';
import { formatClock } from '@/lib/openingHours';
import { DAY_MIN, endsNextDay, fitEnd, fromIsoDay, initialStart, isoDay, nowMinutes, planDate, relativeDay, resolveEnd, shortDate, type PlanDay } from '@/lib/planTime';
import { applyRoads, ceil100, costItems, INTERESTS, learnRoadFactor, planDay, planText, swapStop, tripPoints, type CostKind, type Interest, type Plan, type PlanInput, type SlotKind } from '@/lib/planner';
import { formatRs } from '@/lib/price';
import { localAreaName } from '@/lib/regions';
import { placesService } from '@/services/places';
import { deletePlan, loadPlans, savePlan, type PlanForm, type SavedPlan } from '@/services/plans';
import { routes } from '@/services/route';
import { loadPlannerSettings } from '@/services/settings';
import { useApp } from '@/state/AppContext';
import { colors, radius, themed } from '@/theme';

const START_HOURS = [8, 10, 12, 14, 16];
const END_HOURS = [15, 18, 20, 21, 22, 23];
const END_PRESETS = END_HOURS.map((h) => h * 60);
const BUDGET_PRESETS = [2000, 5000, 10000, 20000];
const MAX_PEOPLE = 20;
const RADIUS_M = 9000;
/** The user's own fuel average per vehicle, remembered for next time. */
const KMPL_KEY = 'kg.kmpl.v1';
type KmplStore = Partial<Record<'own_car' | 'own_bike', string>>;

const sameStops = (a: Plan, b: Plan) => a.stops.length === b.stops.length && a.stops.every((s, i) => s.place.id === b.stops[i].place.id);

/** Re-costs a day with every leg measured along the real roads; keeps the estimate if no server answers. */
async function measured(input: PlanInput, plan: Plan): Promise<Plan> {
  const points = tripPoints(input, plan);
  if (!points.length) return plan;
  const legs = await routes.tripLegs(points);
  return legs ? applyRoads(input, plan, legs) : plan;
}
const SLOT_ICON: Record<SlotKind, keyof typeof Ionicons.glyphMap> = {
  breakfast: 'cafe',
  lunch: 'restaurant',
  snack: 'cafe-outline',
  dinner: 'moon',
  sight: 'camera',
};
// One step cheaper, for the "Cheaper transport" button.
const CHEAPER: Record<Transport, Transport | null> = { ride: 'rickshaw', rickshaw: 'walk_bus', bike_ride: 'walk_bus', own_car: 'walk_bus', own_bike: 'walk_bus', walk_bus: null };

type Phase = 'form' | 'loading' | 'result' | 'error';

export default function Planner() {
  const insets = useSafeAreaInsets();
  const { t, lang, location, track } = useApp();
  const [settings, setSettings] = useState<PlannerSettings>(DEFAULT_PLANNER_SETTINGS);
  const [saved, setSaved] = useState<SavedPlan[]>([]);
  const [phase, setPhase] = useState<Phase>('form');
  const [people, setPeople] = useState(1);
  const [budgetText, setBudgetText] = useState('5000');
  // The clock, to the next 5 minutes; "Now" and the passed-time checks follow it.
  const [nowMin, setNowMin] = useState(() => nowMinutes(new Date()));
  const [day, setDay] = useState<PlanDay>(() => initialStart(nowMinutes(new Date())).day);
  const [startChoice, setStartChoice] = useState<'now' | number>(() => initialStart(nowMinutes(new Date())).start);
  const [endClock, setEndClock] = useState(() => {
    const first = initialStart(nowMinutes(new Date()));
    return fitEnd(first.start === 'now' ? nowMinutes(new Date()) : first.start, 21 * 60, END_PRESETS);
  });
  const [picking, setPicking] = useState<'start' | 'end' | null>(null);
  const startMin = startChoice === 'now' ? nowMin : startChoice;
  const endMin = resolveEnd(startMin, endClock);
  const customStart = typeof startChoice === 'number' && !START_HOURS.includes(startChoice / 60);
  const customEnd = !END_PRESETS.includes(endClock);
  const [startPoint, setStartPoint] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [areaOpen, setAreaOpen] = useState(false);
  const [interests, setInterests] = useState<Interest[]>(['food', 'sights']);
  const [transport, setTransport] = useState<Transport>('rickshaw');
  const [kmplText, setKmplText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<PlanForm | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  // Planning waits for the admin's latest petrol price and fares, so fuel is never worked out from old defaults.
  const settingsReady = useRef<Promise<PlannerSettings> | null>(null);
  const kmplStore = useRef<KmplStore>({});
  const measureToken = useRef(0);
  useEffect(() => {
    let alive = true;
    const loading = loadPlannerSettings();
    settingsReady.current = loading;
    loading.then((s) => alive && setSettings(s));
    loadPlans().then((p) => alive && setSaved(p));
    AsyncStorage.getItem(KMPL_KEY)
      .then((raw) => {
        if (raw) kmplStore.current = JSON.parse(raw) as KmplStore;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const chooseTransport = (m: Transport) => {
    setTransport(m);
    if (isOwnVehicle(m)) setKmplText(kmplStore.current[m] ?? '');
  };

  const start = startPoint ?? { ...location.coords, label: location.label };
  const ownVehicle = isOwnVehicle(transport);
  const capacity = capacityWarning(transport, people);
  // Opening hours are checked for the plan's own day (today or tomorrow).
  const inputOf = (f: PlanForm, s: PlannerSettings = settings): PlanInput => ({ ...f, start: f.start, date: fromIsoDay(f.date) ?? new Date(), settings: s });

  useEffect(() => {
    const id = setInterval(() => setNowMin(nowMinutes(new Date())), 30_000);
    return () => clearInterval(id);
  }, []);

  /** A new start time; the finish moves later if the day would be under 3 hours. */
  const chooseStart = (choice: 'now' | number) => {
    setStartChoice(choice);
    setEndClock((end) => fitEnd(choice === 'now' ? nowMin : choice, end, END_PRESETS));
  };
  const chooseDay = (d: PlanDay) => {
    setDay(d);
    // "Now" only makes sense today; a time already passed today only makes sense tomorrow.
    if (d === 'tomorrow' && startChoice === 'now') chooseStart(10 * 60);
    if (d === 'today' && typeof startChoice === 'number' && startChoice < nowMin) chooseStart('now');
  };


  const buildForm = (): PlanForm | null => {
    const budget = Math.round(Number(budgetText.replace(/[,\s]/g, '')));
    if (!Number.isFinite(budget) || budget < 500 || budget > 10_000_000) {
      setError(t('budgetInvalid'));
      return null;
    }
    if (day === 'today' && startChoice !== 'now' && startChoice < nowMin) {
      setError(t('startPassed', { time: formatClock(startChoice) }));
      return null;
    }
    if (endMin - startMin < 180) {
      setError(t('timeInvalid'));
      return null;
    }
    let kmPerLitre: number | undefined;
    if (ownVehicle && kmplText.trim()) {
      kmPerLitre = Number(kmplText.replace(',', '.'));
      if (!Number.isFinite(kmPerLitre) || kmPerLitre < 3 || kmPerLitre > 120) {
        setError(t('kmPerLitreInvalid'));
        return null;
      }
      kmplStore.current = { ...kmplStore.current, [transport]: kmplText.trim() };
      AsyncStorage.setItem(KMPL_KEY, JSON.stringify(kmplStore.current)).catch(() => {});
    }
    return { start: { lat: start.lat, lng: start.lng }, startLabel: start.label, people, budget, startMin, endMin, date: isoDay(planDate(day, new Date())), interests, transport, kmPerLitre };
  };

  const run = async (f: PlanForm) => {
    setError(null);
    setForm(f);
    setPhase('loading');
    setSavedId(null);
    measureToken.current++;
    try {
      const [s, eat, visit] = await Promise.all([
        settingsReady.current ?? loadPlannerSettings(),
        ...(['eat', 'visit'] as const).map((category) => placesService.nearby({ center: f.start, radiusM: RADIUS_M, category })),
      ] as const);
      const all = [...eat.places, ...visit.places];
      const { roadFactor: _old, ...fresh } = f;
      let input = inputOf(fresh, s);
      let result = planDay(input, all);
      // Measure the day along the real roads. Where roads wind more than usual (gated societies), plan
      // again with that in mind so fuel, fares and times match what Google Maps would say.
      const points = tripPoints(input, result);
      const legs = points.length ? await routes.tripLegs(points) : null;
      let usedForm: PlanForm = fresh;
      if (legs) {
        const factor = learnRoadFactor(result, legs, points);
        if (factor && Math.abs(factor - ROAD_FACTOR) > 0.1) {
          usedForm = { ...fresh, roadFactor: Math.round(factor * 100) / 100 };
          input = inputOf(usedForm, s);
          const again = planDay(input, all);
          result = sameStops(again, result) ? applyRoads(input, again, legs) : await measured(input, again);
        } else {
          result = applyRoads(input, result, legs);
        }
      }
      setForm(usedForm);
      setPlan(result);
      setPhase('result');
      track('plan_day', { payload: { people: f.people, budget: f.budget, transport: f.transport, stops: result.stops.length, fits: result.fits } });
    } catch {
      setPhase('error');
    }
  };

  const submit = () => {
    const f = buildForm();
    if (f) void run(f);
  };

  const replan = (change: Partial<PlanForm>) => {
    if (!form) return;
    const f = { ...form, ...change };
    setBudgetText(String(f.budget));
    setEndClock(f.endMin % DAY_MIN);
    setTransport(f.transport);
    void run(f);
  };

  const label = (s: SlotKind) => t(`slot_${s}` as StringKey);

  const share = async (viaWhatsApp: boolean) => {
    if (!plan) return;
    const day = fromIsoDay(form?.date);
    const text = planText(plan, { title: day ? `${t('planShareTitle')} · ${shortDate(day)}` : t('planShareTitle'), clock: formatClock, money: formatRs, label });
    if (viaWhatsApp) {
      const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
      Linking.openURL(url).catch(() => Share.share({ message: text }).catch(() => {}));
    } else {
      Share.share({ message: text }).catch(() => {});
    }
  };

  const save = async () => {
    if (!plan || !form) return;
    const list = await savePlan(form, plan).catch(() => null);
    if (list) {
      setSaved(list);
      setSavedId(list[0].id);
    }
  };

  const openSaved = (s: SavedPlan) => {
    setForm(s.form);
    setPlan(s.plan);
    setSavedId(s.id);
    setPhase('result');
  };

  const removeSaved = async (id: string) => setSaved(await deletePlan(id).catch(() => saved));

  const back = () => {
    if (phase === 'result' || phase === 'error') setPhase('form');
    else if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.sand }}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40, paddingHorizontal: 20, gap: 18 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <IconButton icon="chevron-back" label="Back" onPress={back} testID="back" />
        <Txt w="extrabold" size={26} style={{ letterSpacing: -0.5, flex: 1 }} accessibilityRole="header">
          {t('planMyDay')}
        </Txt>
      </View>

      {phase === 'form' ? (
        <>
          {saved.length ? (
            <FadeIn style={{ gap: 8 }}>
              <Txt w="bold" size={13} color={colors.muted}>
                {t('savedPlans')}
              </Txt>
              {saved.map((s) => (
                <View key={s.id} style={styles.savedRow}>
                  <PressScale onPress={() => openSaved(s)} accessibilityRole="button" testID={`saved-plan-${s.id}`} style={{ flex: 1, gap: 2 }}>
                    <Txt w="bold" size={15} numberOfLines={1}>
                      {s.plan.stops.map((x) => x.place.name).slice(0, 3).join(' → ')}
                    </Txt>
                    <Txt size={12} color={colors.muted}>
                      {`${formatRs(s.plan.total)} · ${s.form.people === 1 ? t('justMe') : t('peopleCount', { n: s.form.people })} · ${new Date(s.savedAt).toLocaleDateString()}`}
                    </Txt>
                  </PressScale>
                  <IconButton icon="trash-outline" label={t('deletePlan')} size={38} onPress={() => void removeSaved(s.id)} testID={`delete-plan-${s.id}`} />
                </View>
              ))}
            </FadeIn>
          ) : null}

          <FadeIn delay={40} style={styles.card}>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('people')}
            </Txt>
            <View style={styles.stepper}>
              <IconButton icon="remove" label="Fewer people" onPress={() => setPeople((n) => Math.max(1, n - 1))} testID="people-minus" />
              <Txt w="extrabold" size={20} style={{ minWidth: 110, textAlign: 'center' }} testID="people-count">
                {people === 1 ? t('justMe') : t('peopleCount', { n: people })}
              </Txt>
              <IconButton icon="add" label="More people" onPress={() => setPeople((n) => Math.min(MAX_PEOPLE, n + 1))} testID="people-plus" />
            </View>

            <Txt w="bold" size={13} color={colors.muted}>
              {t('budgetTotal')}
            </Txt>
            <TextInput
              value={budgetText}
              onChangeText={(s) => {
                setBudgetText(s.replace(/[^\d,]/g, '').slice(0, 9));
                setError(null);
              }}
              keyboardType="number-pad"
              style={inputStyle}
              accessibilityLabel={t('budgetTotal')}
              testID="budget-input"
            />
            <View style={styles.chips}>
              {BUDGET_PRESETS.map((b) => (
                <Chip key={b} label={formatRs(b)} selected={budgetText === String(b)} onPress={() => setBudgetText(String(b))} testID={`budget-preset-${b}`} />
              ))}
            </View>
            <Txt size={13} color={colors.muted}>
              {people === 1 ? t('budgetHintSolo') : t('budgetHintGroup', { n: people })}
            </Txt>
          </FadeIn>

          <FadeIn delay={80} style={styles.card}>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('planDayLabel')}
            </Txt>
            <View style={styles.chips}>
              <Chip label={t('dayToday')} selected={day === 'today'} onPress={() => chooseDay('today')} testID="day-today" />
              <Chip label={t('dayTomorrow')} selected={day === 'tomorrow'} onPress={() => chooseDay('tomorrow')} testID="day-tomorrow" />
            </View>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('timeFrom')}
            </Txt>
            <View style={styles.chips}>
              {day === 'today' ? <Chip label={t('startNow', { time: formatClock(nowMin) })} selected={startChoice === 'now'} onPress={() => chooseStart('now')} testID="start-now" /> : null}
              {/* Today, only times still ahead are offered. */}
              {START_HOURS.filter((h) => day === 'tomorrow' || h * 60 > nowMin).map((h) => (
                <Chip key={h} label={formatClock(h * 60)} selected={startChoice === h * 60} onPress={() => chooseStart(h * 60)} testID={`start-${h}`} />
              ))}
              <Chip
                label={customStart ? formatClock(startChoice as number) : t('otherTime')}
                selected={customStart}
                onPress={() => setPicking('start')}
                testID="start-custom"
              />
            </View>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('timeTo')}
            </Txt>
            <View style={styles.chips}>
              {END_HOURS.map((h) => (
                <Chip key={h} label={formatClock(h * 60)} selected={endClock === h * 60} onPress={() => setEndClock(h * 60)} testID={`end-${h}`} />
              ))}
              <Chip
                label={customEnd ? (endsNextDay(startMin, endClock) ? t('nextDayTime', { time: formatClock(endClock) }) : formatClock(endClock)) : t('otherTime')}
                selected={customEnd}
                onPress={() => setPicking('end')}
                testID="end-custom"
              />
            </View>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('startFrom')}
            </Txt>
            <View style={styles.chips}>
              <Chip label={t('myLocation', { area: localAreaName(location.label, lang, location.region) })} selected={!startPoint} onPress={() => setStartPoint(null)} testID="start-here" />
              <Chip
                label={startPoint ? localAreaName(startPoint.label, lang) : t('chooseArea')}
                selected={!!startPoint}
                onPress={() => setAreaOpen(true)}
                testID="start-area"
              />
            </View>
          </FadeIn>

          <FadeIn delay={120} style={styles.card}>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('interests')}
            </Txt>
            <View style={styles.chips}>
              {INTERESTS.map((i) => (
                <Chip
                  key={i}
                  label={t(`interest_${i}` as StringKey)}
                  selected={interests.includes(i)}
                  onPress={() => setInterests((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]))}
                  testID={`interest-${i}`}
                />
              ))}
            </View>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('transport')}
            </Txt>
            <View style={styles.chips}>
              {TRANSPORTS.map((m) => (
                <Chip key={m} label={t(`transport_${m}` as StringKey)} selected={transport === m} onPress={() => chooseTransport(m)} testID={`transport-${m}`} />
              ))}
            </View>
            {ownVehicle ? (
              <View style={{ gap: 8 }}>
                <Txt w="bold" size={13} color={colors.muted}>
                  {t('kmPerLitre')}
                </Txt>
                <TextInput
                  value={kmplText}
                  onChangeText={(s) => {
                    setKmplText(s.replace(/[^\d.,]/g, '').slice(0, 5));
                    setError(null);
                  }}
                  placeholder={String(DEFAULT_KM_PER_LITRE[transport as 'own_car' | 'own_bike'])}
                  placeholderTextColor={colors.placeholder}
                  keyboardType="decimal-pad"
                  style={inputStyle}
                  accessibilityLabel={t('kmPerLitre')}
                  testID="kmpl-input"
                />
                <Txt size={13} color={colors.muted}>
                  {t('petrolNote', { price: formatRs(settings.petrolPerLitre) })}
                </Txt>
              </View>
            ) : null}
            {capacity ? <Banner text={t('capacityWarn', { n: people, v: capacity.vehicles })} tone="warn" /> : null}
          </FadeIn>

          {error ? <Banner text={error} tone="warn" /> : null}
          <Button label={t('planMyDay')} icon="sparkles" onPress={submit} testID="make-plan" />
        </>
      ) : phase === 'loading' ? (
        <View style={{ gap: 14 }} testID="plan-loading">
          <Txt size={15} color={colors.muted}>
            {t('planning')}
          </Txt>
          <Skeleton style={{ height: 150, borderRadius: radius.lg }} />
          <Skeleton style={{ height: 90, borderRadius: radius.lg }} />
          <Skeleton style={{ height: 90, borderRadius: radius.lg }} />
        </View>
      ) : phase === 'error' || !plan || !form ? (
        <View style={{ gap: 12 }}>
          <Banner text={t('planFailed')} tone="warn" />
          <Button label={t('retry')} onPress={() => form && void run(form)} testID="plan-retry" />
        </View>
      ) : (
        <PlanView
          plan={plan}
          form={form}
          label={label}
          saved={!!savedId}
          onSwap={(i) => {
            const input = inputOf(form);
            const swapped = swapStop(input, plan, i);
            setPlan(swapped);
            // Re-measure the changed legs along the roads.
            const token = ++measureToken.current;
            void measured(input, swapped).then((m) => {
              if (measureToken.current === token) setPlan(m);
            });
            setSavedId(null);
          }}
          onReplan={replan}
          onSave={() => void save()}
          onShare={(wa) => void share(wa)}
          onEdit={() => setPhase('form')}
        />
      )}

      <AreaPicker
        visible={areaOpen}
        onClose={() => setAreaOpen(false)}
        onPick={(a) => setStartPoint({ lat: a.lat, lng: a.lng, label: a.name })}
      />
      {picking ? (
        <TimePickerSheet
          visible
          title={t(picking === 'start' ? 'startTimeTitle' : 'finishTimeTitle')}
          value={picking === 'start' ? startMin : endClock}
          note={picking === 'end' ? (c) => (endsNextDay(startMin, c) ? t('nextDayNote') : null) : undefined}
          onClose={() => setPicking(null)}
          onDone={(c) => {
            if (picking === 'start') chooseStart(c);
            else setEndClock(c);
            setPicking(null);
          }}
        />
      ) : null}
    </ScrollView>
  );
}

function PlanView({
  plan,
  form,
  label,
  saved,
  onSwap,
  onReplan,
  onSave,
  onShare,
  onEdit,
}: {
  plan: Plan;
  form: PlanForm;
  label: (s: SlotKind) => string;
  saved: boolean;
  onSwap: (index: number) => void;
  onReplan: (change: Partial<PlanForm>) => void;
  onSave: () => void;
  onShare: (whatsapp: boolean) => void;
  onEdit: () => void;
}) {
  const { t, lang } = useApp();
  const own = isOwnVehicle(form.transport);
  const parts = useMemo(() => plan.dropped.map((d) => (d === 'paid' ? t('part_paid') : label(d).toLowerCase())).join(', '), [plan.dropped, t, label]);
  const cheaper = CHEAPER[form.transport];
  const inPlan = new Set(plan.stops.map((s) => s.place.id));
  const shorterEnd = form.endMin - 180 >= form.startMin + 180 ? form.endMin - 180 : null;
  const planDay = fromIsoDay(form.date);
  const rel = relativeDay(form.date, new Date());
  const dayName = rel ? t(rel === 'today' ? 'dayToday' : 'dayTomorrow') : planDay ? shortDate(planDay) : t('dayToday');

  if (!plan.stops.length) {
    return (
      <View style={{ gap: 12 }}>
        <Banner text={t('planEmpty')} tone="warn" />
        <Button label={t('editPlan')} variant="outline" onPress={onEdit} testID="edit-plan" />
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }} testID="plan-result">
      <FadeIn style={styles.summary}>
        <Txt w="bold" size={12} color={colors.mutedOnDark} style={{ letterSpacing: 0.6 }}>
          {t('planTotal').toUpperCase()}
        </Txt>
        <Txt w="extrabold" size={34} color={colors.cream} testID="plan-total">
          {formatRs(plan.total)}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name={plan.fits ? 'checkmark-circle' : 'alert-circle'} size={16} color={plan.fits ? '#8FE3B0' : '#FFB4A0'} />
          <Txt w="bold" size={13} color={plan.fits ? '#8FE3B0' : '#FFB4A0'} testID="plan-fit">
            {t(plan.fits ? 'withinBudget' : 'overBudget', { budget: formatRs(plan.budget) })}
          </Txt>
        </View>
        <Txt size={12} color={colors.mutedOnDark} testID="plan-when">
          {[dayName, `${formatClock(form.startMin)} – ${form.endMin >= DAY_MIN ? t('nextDayTime', { time: formatClock(form.endMin) }) : formatClock(form.endMin)}`].join(' · ')}
        </Txt>
        <View style={styles.breakdown}>
          {plan.roadKm > 0 ? (
            <Txt size={12} color={colors.mutedOnDark} testID="plan-distance">
              {own && plan.fuel
                ? t('fuelDetail', { km: formatKm(plan.roadKm, plan.measured), kmpl: plan.fuel.kmPerLitre, price: formatRs(plan.fuel.petrolPerLitre) })
                : t('rideDetail', { km: formatKm(plan.roadKm, plan.measured) })}
            </Txt>
          ) : null}
          <CostBreakdown plan={plan} form={form} label={label} />
        </View>
      </FadeIn>

      {plan.dropped.length && plan.fullDayEstimate ? (
        <View style={{ gap: 10 }} testID="plan-trimmed">
          <Banner text={t('trimmedNote', { parts, amount: formatRs(plan.fullDayEstimate) })} tone="warn" />
          <View style={styles.chips}>
            <Chip label={t('replanWithBudget', { amount: formatRs(plan.fullDayEstimate) })} onPress={() => onReplan({ budget: plan.fullDayEstimate! })} testID="replan-budget" />
            {cheaper ? <Chip label={t('cheaperTransport')} onPress={() => onReplan({ transport: cheaper })} testID="replan-transport" /> : null}
          </View>
        </View>
      ) : !plan.fits ? (
        <View style={{ gap: 10 }} testID="plan-over">
          <Banner text={t('overBudgetNote', { amount: formatRs(ceil100(plan.total)) })} tone="warn" />
          <View style={styles.chips}>
            <Chip label={t('replanWithBudget', { amount: formatRs(ceil100(plan.total)) })} onPress={() => onReplan({ budget: ceil100(plan.total) })} testID="replan-budget" />
            {shorterEnd ? <Chip label={t('shorterDay')} onPress={() => onReplan({ endMin: shorterEnd })} testID="replan-shorter" /> : null}
            {cheaper ? <Chip label={t('cheaperTransport')} onPress={() => onReplan({ transport: cheaper })} testID="replan-transport" /> : null}
          </View>
        </View>
      ) : plan.cheapened ? (
        <Banner text={t('cheapenedNote')} />
      ) : null}
      {plan.warnings.includes('capacity') ? (
        <Banner text={t('capacityWarn', { n: form.people, v: capacityWarning(form.transport, form.people)?.vehicles ?? 1 })} tone="warn" />
      ) : null}

      <View style={{ gap: 4 }}>
        {plan.stops.map((s, i) => (
          <FadeIn key={`${s.place.id}-${i}`} delay={i * 60} style={{ gap: 4 }}>
            <LegLine leg={s.legIn} transport={form.transport} />
            <View style={styles.stop} testID={`stop-${i}`}>
              <View style={styles.stopTime}>
                <Txt w="extrabold" size={14}>
                  {formatClock(s.arrive)}
                </Txt>
                <View style={styles.stopIcon}>
                  <Ionicons name={SLOT_ICON[s.slot]} size={16} color={colors.white} />
                </View>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Txt w="bold" size={12} color={colors.coral} style={{ letterSpacing: 0.4 }}>
                  {label(s.slot).toUpperCase()}
                </Txt>
                <PressScale onPress={() => router.push({ pathname: '/place/[id]', params: { id: s.place.id } })} accessibilityRole="link" testID={`stop-name-${i}`}>
                  <Txt w="extrabold" size={16} numberOfLines={2}>
                    {s.place.name}
                  </Txt>
                </PressScale>
                <Txt size={13} color={colors.muted} numberOfLines={1}>
                  {[placeWhere(s.place, lang), s.perPerson ? t('perPersonShort', { amount: formatRs(s.perPerson) }) : s.slot === 'sight' ? t('freeEntry') : ''].filter(Boolean).join(' · ')}
                </Txt>
                <View style={styles.stopActions}>
                  {s.alternatives.some((p) => !inPlan.has(p.id)) ? (
                    <Chip label={t('swap')} onPress={() => onSwap(i)} testID={`swap-${i}`} />
                  ) : null}
                  <Chip label={t('navigateShort')} onPress={() => Linking.openURL(googleMapsDirectionsUrl(s.place, s.legIn.mode === 'walk' ? 'walk' : 'drive')).catch(() => {})} testID={`navigate-${i}`} />
                </View>
              </View>
            </View>
          </FadeIn>
        ))}
        {plan.legHome ? (
          <View style={{ gap: 4 }}>
            <LegLine leg={plan.legHome} transport={form.transport} />
            <Txt w="bold" size={13} color={colors.muted} style={{ paddingLeft: 4 }}>
              {`${t('backToStart')} · ${form.startLabel}`}
            </Txt>
          </View>
        ) : null}
      </View>

      {form.interests.includes('shopping') ? (
        <Txt size={13} color={colors.muted}>
          {t('shoppingNote')}
        </Txt>
      ) : null}

      <View style={{ gap: 10 }}>
        <Button label={saved ? t('planSaved') : t('savePlan')} icon={saved ? 'checkmark' : 'bookmark-outline'} variant="dark" onPress={saved ? undefined : onSave} testID="save-plan" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label={t('whatsapp')} icon="logo-whatsapp" variant="primary" style={{ flex: 1 }} onPress={() => onShare(true)} testID="share-whatsapp" />
          <Button label={t('share')} icon="share-outline" variant="outline" style={{ flex: 1 }} onPress={() => onShare(false)} testID="share-plan" />
        </View>
        <Button label={t('editPlan')} variant="outline" onPress={onEdit} testID="edit-plan" />
      </View>
    </View>
  );
}

type CostRowKey = CostKind | 'buffer';

/**
 * The cost lines on the summary card. Each one opens to show exactly what it is made of: the
 * restaurants and what was spent at each, every drive and its fuel, each parking stop. The items
 * always add up to the line's total.
 */
function CostBreakdown({ plan, form, label }: { plan: Plan; form: PlanForm; label: (s: SlotKind) => string }) {
  const { t, lang } = useApp();
  const [open, setOpen] = useState<CostRowKey | null>(null);
  const own = isOwnVehicle(form.transport);
  const items = useMemo(() => costItems(plan, form.people), [plan, form.people]);
  const rows: { key: CostRowKey; title: string; amount: number }[] = [
    { key: 'food', title: t('cost_food'), amount: plan.breakdown.food },
    { key: 'tickets', title: t('cost_tickets'), amount: plan.breakdown.tickets },
    { key: 'transport', title: t(own ? 'cost_fuel' : 'cost_transport'), amount: plan.breakdown.transport },
    { key: 'parking', title: t('cost_parking'), amount: plan.breakdown.parking },
    { key: 'buffer', title: t('cost_buffer'), amount: plan.buffer },
  ];
  const openPlace = (id: string) => router.push({ pathname: '/place/[id]', params: { id } });

  const lines = (key: CostRowKey) => {
    if (key === 'buffer') {
      return (
        <Txt size={13} color={colors.mutedOnDark} style={{ lineHeight: 19 }}>
          {t('bufferExplain', { amount: formatRs(plan.subtotal) })}
        </Txt>
      );
    }
    return items[key].map((item, i) => {
      const stop = item.stop === null ? null : plan.stops[item.stop];
      let title: string;
      const details: string[] = [];
      if (item.leg) {
        title = stop ? t('costLegTo', { name: stop.place.name }) : t('costLegHome', { name: form.startLabel });
        details.push(`${formatKm(item.leg.roadKm, item.leg.measured)} · ${formatMinutes(item.leg.minutes)}`);
        if (own && plan.fuel) details[0] += ` · ${t('costLitres', { litres: (item.leg.roadKm / plan.fuel.kmPerLitre).toFixed(1) })}`;
      } else {
        title = stop!.place.name;
        details.push([label(stop!.slot), formatClock(stop!.arrive), placeWhere(stop!.place, lang)].filter(Boolean).join(' · '));
        if (item.perPerson && form.people > 1) details.push(t('costTimesPeople', { amount: formatRs(item.perPerson), n: form.people }));
      }
      const body = (
        <View style={[styles.costItem, i > 0 && styles.costItemDivider]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt w="bold" size={14} color={colors.cream} numberOfLines={2}>
              {title}
            </Txt>
            {details.map((d) => (
              <Txt key={d} size={12} color={colors.mutedOnDark} numberOfLines={2}>
                {d}
              </Txt>
            ))}
          </View>
          <Txt w="bold" size={14} color={colors.cream}>
            {formatRs(item.amount)}
          </Txt>
        </View>
      );
      const id = `cost-item-${key}-${i}`;
      // Places open their page; legs are just information.
      return stop && !item.leg ? (
        <PressScale key={id} onPress={() => openPlace(stop.place.id)} accessibilityRole="link" scaleTo={0.99} testID={id}>
          {body}
        </PressScale>
      ) : (
        <View key={id} testID={id}>
          {body}
        </View>
      );
    });
  };

  const shown = rows.filter((r) => r.amount > 0);
  return (
    <View>
      {shown.map((r) => {
        const expanded = open === r.key;
        return (
          <View key={r.key}>
            <PressScale
              onPress={() => setOpen(expanded ? null : r.key)}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={t('costDetails', { what: r.title, amount: formatRs(r.amount) })}
              scaleTo={0.98}
              style={styles.breakdownRow}
              testID={`cost-${r.key}`}
            >
              <Txt size={13} color={expanded ? colors.sand : colors.mutedOnDark} w={expanded ? 'bold' : 'regular'}>
                {r.title}
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Txt w="bold" size={13} color={colors.cream}>
                  {formatRs(r.amount)}
                </Txt>
                <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={colors.mutedOnDark} />
              </View>
            </PressScale>
            {expanded ? (
              <View testID={`cost-items-${r.key}`}>
                <FadeIn style={styles.costList}>{lines(r.key)}</FadeIn>
              </View>
            ) : null}
          </View>
        );
      })}
      {shown.length && !open ? (
        <Txt size={11} color={colors.mutedOnDark} style={{ marginTop: 6, opacity: 0.8 }} testID="cost-hint">
          {t('costHint')}
        </Txt>
      ) : null}
    </View>
  );
}

/** "13 km" when measured on the roads, "~13 km" when estimated. */
function formatKm(km: number, measuredOnRoads: boolean | undefined): string {
  return `${measuredOnRoads ? '' : '~'}${formatDistance(km * 1000)}`;
}

function LegLine({ leg, transport }: { leg: Leg; transport: Transport }) {
  const { t } = useApp();
  const walk = leg.mode === 'walk';
  const text = walk
    ? t('legWalk', { min: formatMinutes(leg.minutes) })
    : `${t(`transport_${transport}` as StringKey)} · ${t('legBy', { km: formatKm(leg.roadKm, leg.measured), min: formatMinutes(leg.minutes), cost: formatRs(leg.cost) })}`;
  return (
    <View style={styles.leg}>
      <View style={styles.legRail} />
      <Ionicons name={walk ? 'walk' : transport === 'walk_bus' ? 'bus' : transport.includes('bike') ? 'bicycle' : 'car'} size={14} color={colors.muted} />
      <Txt size={12} color={colors.muted}>
        {text}
      </Txt>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.line },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: colors.line },
  summary: { backgroundColor: colors.inkBg, borderRadius: 24, padding: 20, gap: 6 },
  breakdown: { marginTop: 10, gap: 6, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)', paddingTop: 10 },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5 },
  costList: { backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4, marginTop: 2, marginBottom: 6 },
  costItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
  costItemDivider: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  stop: { flexDirection: 'row', gap: 12, backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: colors.line },
  stopTime: { alignItems: 'center', gap: 8, width: 64 },
  stopIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.sea, alignItems: 'center', justifyContent: 'center' },
  stopActions: { flexDirection: 'row', gap: 8, marginTop: 4, flexWrap: 'wrap' },
  leg: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 36, paddingVertical: 6 },
  legRail: { position: 'absolute', left: 31, top: 0, bottom: 0, width: 2, backgroundColor: colors.lineStrong },
}));
