import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AreaPicker, inputStyle } from '@/components/Controls';
import { placeWhere } from '@/components/PlaceBits';
import { Banner, Button, Chip, FadeIn, IconButton, PressScale, Skeleton, Txt } from '@/components/ui';
import { capacityWarning, DEFAULT_KM_PER_LITRE, DEFAULT_PLANNER_SETTINGS, isOwnVehicle, TRANSPORTS, type Leg, type PlannerSettings, type Transport } from '@/lib/fares';
import { formatMinutes } from '@/lib/geo';
import type { StringKey } from '@/lib/i18n';
import { googleMapsDirectionsUrl } from '@/lib/navigation';
import { formatClock } from '@/lib/openingHours';
import { ceil100, INTERESTS, planDay, planText, swapStop, type Interest, type Plan, type PlanInput, type SlotKind } from '@/lib/planner';
import { formatRs } from '@/lib/price';
import { localAreaName } from '@/lib/regions';
import { placesService } from '@/services/places';
import { deletePlan, loadPlans, savePlan, type PlanForm, type SavedPlan } from '@/services/plans';
import { loadPlannerSettings } from '@/services/settings';
import { useApp } from '@/state/AppContext';
import { colors, radius } from '@/theme';

const START_HOURS = [8, 10, 12, 14, 16];
const END_HOURS = [15, 18, 20, 21, 22, 23];
const BUDGET_PRESETS = [2000, 5000, 10000, 20000];
const MAX_PEOPLE = 20;
const RADIUS_M = 9000;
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
  const [startMin, setStartMin] = useState(10 * 60);
  const [endMin, setEndMin] = useState(21 * 60);
  const [startPoint, setStartPoint] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [areaOpen, setAreaOpen] = useState(false);
  const [interests, setInterests] = useState<Interest[]>(['food', 'sights']);
  const [transport, setTransport] = useState<Transport>('rickshaw');
  const [kmplText, setKmplText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<PlanForm | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadPlannerSettings().then((s) => alive && setSettings(s));
    loadPlans().then((p) => alive && setSaved(p));
    return () => {
      alive = false;
    };
  }, []);

  const start = startPoint ?? { ...location.coords, label: location.label };
  const ownVehicle = isOwnVehicle(transport);
  const capacity = capacityWarning(transport, people);
  const inputOf = (f: PlanForm): PlanInput => ({ ...f, start: f.start, date: new Date(), settings });

  const buildForm = (): PlanForm | null => {
    const budget = Math.round(Number(budgetText.replace(/[,\s]/g, '')));
    if (!Number.isFinite(budget) || budget < 500 || budget > 10_000_000) {
      setError(t('budgetInvalid'));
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
    }
    return { start: { lat: start.lat, lng: start.lng }, startLabel: start.label, people, budget, startMin, endMin, interests, transport, kmPerLitre };
  };

  const run = async (f: PlanForm) => {
    setError(null);
    setForm(f);
    setPhase('loading');
    setSavedId(null);
    try {
      const [eat, visit] = await Promise.all(
        (['eat', 'visit'] as const).map((category) => placesService.nearby({ center: f.start, radiusM: RADIUS_M, category }))
      );
      const result = planDay(inputOf(f), [...eat.places, ...visit.places]);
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
    setEndMin(f.endMin);
    setTransport(f.transport);
    void run(f);
  };

  const label = (s: SlotKind) => t(`slot_${s}` as StringKey);

  const share = async (viaWhatsApp: boolean) => {
    if (!plan) return;
    const text = planText(plan, { title: t('planShareTitle'), clock: formatClock, money: formatRs, label });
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
              {t('timeFrom')}
            </Txt>
            <View style={styles.chips}>
              {START_HOURS.map((h) => (
                <Chip key={h} label={formatClock(h * 60)} selected={startMin === h * 60} onPress={() => setStartMin(h * 60)} testID={`start-${h}`} />
              ))}
            </View>
            <Txt w="bold" size={13} color={colors.muted}>
              {t('timeTo')}
            </Txt>
            <View style={styles.chips}>
              {END_HOURS.map((h) => (
                <Chip key={h} label={formatClock(h * 60)} selected={endMin === h * 60} onPress={() => setEndMin(h * 60)} testID={`end-${h}`} />
              ))}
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
                <Chip key={m} label={t(`transport_${m}` as StringKey)} selected={transport === m} onPress={() => setTransport(m)} testID={`transport-${m}`} />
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
                  placeholderTextColor="#9AA6AB"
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
            setPlan(swapStop(inputOf(form), plan, i));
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

  if (!plan.stops.length) {
    return (
      <View style={{ gap: 12 }}>
        <Banner text={t('planEmpty')} tone="warn" />
        <Button label={t('editPlan')} variant="outline" onPress={onEdit} testID="edit-plan" />
      </View>
    );
  }

  const rows: [string, number][] = [
    [t('cost_food'), plan.breakdown.food],
    [t('cost_tickets'), plan.breakdown.tickets],
    [t(own ? 'cost_fuel' : 'cost_transport'), plan.breakdown.transport],
    [t('cost_parking'), plan.breakdown.parking],
    [t('cost_buffer'), plan.buffer],
  ];

  return (
    <View style={{ gap: 16 }} testID="plan-result">
      <FadeIn style={styles.summary}>
        <Txt w="bold" size={12} color={colors.mutedOnDark} style={{ letterSpacing: 0.6 }}>
          {t('planTotal').toUpperCase()}
        </Txt>
        <Txt w="extrabold" size={34} color={colors.sand} testID="plan-total">
          {formatRs(plan.total)}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name={plan.fits ? 'checkmark-circle' : 'alert-circle'} size={16} color={plan.fits ? '#8FE3B0' : '#FFB4A0'} />
          <Txt w="bold" size={13} color={plan.fits ? '#8FE3B0' : '#FFB4A0'} testID="plan-fit">
            {t(plan.fits ? 'withinBudget' : 'overBudget', { budget: formatRs(plan.budget) })}
          </Txt>
        </View>
        <View style={styles.breakdown}>
          {rows
            .filter(([, v]) => v > 0)
            .map(([k, v]) => (
              <View key={k} style={styles.breakdownRow}>
                <Txt size={13} color={colors.mutedOnDark}>
                  {k}
                </Txt>
                <Txt w="bold" size={13} color={colors.sand}>
                  {formatRs(v)}
                </Txt>
              </View>
            ))}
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

function LegLine({ leg, transport }: { leg: Leg; transport: Transport }) {
  const { t } = useApp();
  const walk = leg.mode === 'walk';
  const text = walk ? t('legWalk', { min: formatMinutes(leg.minutes) }) : `${t(`transport_${transport}` as StringKey)} · ${t('legBy', { min: formatMinutes(leg.minutes), cost: formatRs(leg.cost) })}`;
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

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.line },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.white, borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: colors.line },
  summary: { backgroundColor: colors.ink, borderRadius: 24, padding: 20, gap: 6 },
  breakdown: { marginTop: 10, gap: 6, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)', paddingTop: 10 },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between' },
  stop: { flexDirection: 'row', gap: 12, backgroundColor: colors.white, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: colors.line },
  stopTime: { alignItems: 'center', gap: 8, width: 64 },
  stopIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.sea, alignItems: 'center', justifyContent: 'center' },
  stopActions: { flexDirection: 'row', gap: 8, marginTop: 4, flexWrap: 'wrap' },
  leg: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 36, paddingVertical: 6 },
  legRail: { position: 'absolute', left: 31, top: 0, bottom: 0, width: 2, backgroundColor: colors.lineStrong },
});
