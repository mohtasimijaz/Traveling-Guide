import { legFor, isOwnVehicle, vehiclesNeeded, type Leg, type PlannerSettings, type Transport } from './fares';
import { weightedRating } from './filters';
import { haversineM } from './geo';
import { isOpenAt, parseOpeningHours } from './openingHours';
import type { LatLng, Place, PriceBand } from './types';

export type Interest = 'food' | 'sights' | 'nature' | 'shopping';
export const INTERESTS: Interest[] = ['food', 'sights', 'nature', 'shopping'];

export type SlotKind = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'sight';
type Meal = Exclude<SlotKind, 'sight'>;

export interface PlanInput {
  start: LatLng;
  /** 1 for someone travelling alone. */
  people: number;
  /** Total for the whole group for the day, transport included. */
  budget: number;
  /** Minutes after midnight. */
  startMin: number;
  endMin: number;
  interests: Interest[];
  transport: Transport;
  /** Own car or bike only; defaults to a typical vehicle. */
  kmPerLitre?: number;
  /** The day being planned, for opening hours. */
  date: Date;
  settings: PlannerSettings;
}

export interface PlanStop {
  slot: SlotKind;
  place: Place;
  /** Minutes after midnight. */
  arrive: number;
  leave: number;
  /** Food or ticket per person (0 for free sights). */
  perPerson: number;
  /** Food/ticket for the group plus parking. */
  cost: number;
  parking: number;
  /** How to get here from the previous stop (or the start). */
  legIn: Leg;
  /** Other good choices for this stop, best first, for Swap. */
  alternatives: Place[];
}

export interface Breakdown {
  food: number;
  tickets: number;
  /** Fares, or fuel for an own vehicle. */
  transport: number;
  parking: number;
}

export type PlanWarning = 'capacity' | 'few_places' | 'over_budget';

export interface Plan {
  stops: PlanStop[];
  /** Back to where the day started. */
  legHome: Leg | null;
  breakdown: Breakdown;
  subtotal: number;
  /** 10% kept aside for surprises (prices change, traffic, a cold drink). */
  buffer: number;
  total: number;
  budget: number;
  fits: boolean;
  /** True when cheaper places were picked to stay within budget. */
  cheapened: boolean;
  /** Parts of the day left out because the budget was too small, in the order they were dropped. */
  dropped: ('paid' | Meal)[];
  /** "A full day needs about Rs X" (rounded up to Rs 100), when something was dropped. */
  fullDayEstimate: number | null;
  warnings: PlanWarning[];
}

export const SAFETY_MARGIN = 0.1;

const MEALS: { kind: Meal; from: number; to: number; minutes: number; factor: number }[] = [
  { kind: 'breakfast', from: 7 * 60 + 30, to: 11 * 60, minutes: 45, factor: 0.6 },
  { kind: 'lunch', from: 12 * 60 + 30, to: 15 * 60 + 30, minutes: 60, factor: 1 },
  { kind: 'snack', from: 16 * 60 + 30, to: 18 * 60, minutes: 30, factor: 0.35 },
  { kind: 'dinner', from: 19 * 60 + 30, to: 22 * 60 + 30, minutes: 75, factor: 1.15 },
];

const SIGHT_KINDS: Record<Exclude<Interest, 'food'>, string[]> = {
  sights: ['museum', 'historic', 'attraction', 'gallery', 'aquarium', 'theme_park'],
  nature: ['park', 'garden', 'viewpoint', 'beach', 'zoo'],
  shopping: ['mall', 'marketplace'],
};

const SIGHT_MINUTES: Record<string, number> = {
  museum: 90, gallery: 60, aquarium: 75, theme_park: 150, zoo: 90, beach: 90, park: 60, garden: 45,
  viewpoint: 45, historic: 45, attraction: 60, mall: 75, marketplace: 60,
};

/** Entry tickets per person when we know nothing better (local rates). */
const TICKET: Record<string, number> = { museum: 100, zoo: 200, aquarium: 300, theme_park: 800 };

const BAND_MID: Record<PriceBand, number> = { 1: 500, 2: 1700, 3: 3500, 4: 6500 };
const MAX_SIGHTS = 4;
/** At most this many stops of one kind (three small parks in a row is not a day out). */
const MAX_SAME_KIND = 2;
const round50 = (n: number) => Math.round(n / 50) * 50;
const ceil10 = (n: number) => Math.ceil(n / 10) * 10;
export const ceil100 = (n: number) => Math.ceil(n / 100) * 100;

const BREAKFASTY = /breakfast|halwa|puri|paratha|nihari|paye|paya|chai|tea|bakery|coffee/i;
const SNACKY = ['cafe', 'ice_cream', 'bakery', 'fast_food'];
/** Shops that serve snacks and sweets, not a proper lunch or dinner. */
const NOT_A_MEAL = /scoop|ice ?cream|juice|shake|sweets|bakers|bakery|cake|donut|doughnut|coffee|kulfi|mithai/i;
// OpenStreetMap marks some shops, hostels and road junctions as attractions; these aren't sights.
const NOT_A_SIGHT = /hostel|lodge|logde|hotel|guest ?house|shoot|studio|banquet|marquee|salon|gym\b|electronic|traders|\bsons\b|enterprises|group|office|school|college|hospital|clinic|chowk|plaza|tower|tanki|apartment|residence|colony|society|mohall?a|store|shop|stop\b/i;
const SIGHT_WORDS = /mosque|masjid|monument|museum|park|fort|tomb|mazar|shrine|darbar|lake|view|garden|heritage|bazaa?r|market|village|temple|church|gurdwara|haveli|gate|memorial|zoo|falls|trail|hill|dam|palace|food street|beach/i;

/** A place worth sending a visitor to: real landmarks, not just anything tagged as an attraction. */
export function worthVisiting(p: Place): boolean {
  if (p.wikidata) return true;
  if (NOT_A_SIGHT.test(p.name)) return false;
  if (p.kind === 'attraction' || p.kind === 'historic' || p.kind === 'viewpoint') return !!(p.photoUrl || p.ratingCount || SIGHT_WORDS.test(p.name));
  return true;
}

/** What one person spends on a meal here. */
export function mealPerPerson(p: Place, slot: Meal): number {
  const factor = MEALS.find((m) => m.kind === slot)!.factor;
  const base =
    p.priceMin != null && p.priceMax != null
      ? (p.priceMin + p.priceMax) / 2
      : p.priceMin ?? BAND_MID[p.priceBand ?? (SNACKY.includes(p.kind) ? 1 : 2)];
  return Math.max(150, round50(base * factor));
}

/** Entry per person; 0 when free. Shopping itself isn't counted. */
export function ticketPerPerson(p: Place): number {
  if (p.free) return 0;
  if (p.priceMin != null && p.category === 'visit') return p.priceMin;
  return TICKET[p.kind] ?? 0;
}

export const sightMinutes = (p: Place) => SIGHT_MINUTES[p.kind] ?? 60;

const atMinute = (date: Date, minute: number) => {
  const d = new Date(date);
  d.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  return d;
};

/** Typical hours when a place doesn't list its own. */
function assumedOpen(p: Place, minute: number, slot: SlotKind): boolean {
  const h = minute / 60;
  if (p.category === 'eat') {
    if (slot === 'breakfast') return SNACKY.includes(p.kind) || BREAKFASTY.test(`${p.cuisine ?? ''} ${p.name}`) ? h >= 7 : h >= 11.5;
    return SNACKY.includes(p.kind) ? h >= 8 : h >= 11.5;
  }
  switch (p.kind) {
    case 'museum':
    case 'gallery':
      return h >= 9 && h < 17;
    case 'zoo':
    case 'theme_park':
    case 'aquarium':
      return h >= 9 && h < 18;
    case 'park':
    case 'garden':
      return h >= 6 && h < 22;
    case 'viewpoint':
      return h >= 6 && h < 21.5;
    case 'mall':
      return h >= 11 && h < 22;
    case 'marketplace':
      return h >= 10 && h < 21.5;
    case 'beach':
      return true;
    default:
      return h >= 8 && h < 19;
  }
}

// Parsing opening hours is the slowest step; each place's hours are parsed once.
const hoursCache = new Map<string, ReturnType<typeof parseOpeningHours>>();
function weekOf(raw: string | undefined) {
  if (!raw) return null;
  if (!hoursCache.has(raw)) {
    if (hoursCache.size > 5000) hoursCache.clear();
    hoursCache.set(raw, parseOpeningHours(raw));
  }
  return hoursCache.get(raw)!;
}

export function openFor(p: Place, date: Date, arrive: number, minutes: number, slot: SlotKind): boolean {
  const week = weekOf(p.openingHours);
  const last = arrive + Math.max(1, minutes) - 1;
  if (week) return isOpenAt(week, atMinute(date, arrive)) && isOpenAt(week, atMinute(date, last));
  return assumedOpen(p, arrive, slot) && assumedOpen(p, last, slot);
}

function sightKinds(interests: Interest[]): string[] {
  const picked = interests.filter((i): i is Exclude<Interest, 'food'> => i !== 'food');
  return (picked.length ? picked : (['sights', 'nature', 'shopping'] as const)).flatMap((i) => SIGHT_KINDS[i]);
}

function mealFits(p: Place, slot: Meal): boolean {
  if (p.category !== 'eat') return false;
  if (slot === 'snack') return SNACKY.includes(p.kind) || /tea|chai|dessert|juice|ice/i.test(p.cuisine ?? '');
  if (slot === 'breakfast') return p.kind !== 'ice_cream' && !/scoop|ice ?cream|shake|kulfi/i.test(p.name);
  return p.kind !== 'ice_cream' && p.kind !== 'bakery' && !NOT_A_MEAL.test(`${p.name} ${p.cuisine ?? ''}`);
}

/** Extra points for a good fit: breakfast spots for breakfast, chai and sweets for the snack. */
function mealBonus(p: Place, slot: Meal): number {
  const text = `${p.cuisine ?? ''} ${p.name}`;
  if (slot === 'breakfast') return BREAKFASTY.test(text) || p.kind === 'cafe' || p.kind === 'bakery' ? 1.5 : /burger|pizza|broast|shawarma/i.test(text) ? -1 : 0;
  if (slot === 'snack') return /tea|chai|dhaba|samosa|pakora|dessert|ice|kulfi/i.test(text) || p.kind === 'cafe' ? 1 : 0;
  return p.kind === 'restaurant' ? 0.5 : 0;
}

interface BuildOptions {
  /** Slots where the cheapest sensible option wins ('sight' = prefer free sights). */
  cheap: Set<SlotKind>;
  /** Parts of the day left out. */
  drop: Set<'paid' | Meal>;
  /** Fewer sights, so less is spent on rides between them. */
  maxSights?: number;
  /** Only sights reachable on foot, so the money goes to meals rather than rides between sights. */
  walkSights?: boolean;
}

interface Choice {
  slot: SlotKind;
  place: Place;
  alternatives: Place[];
}

/** Picks the day's stops in time order, always moving to a good option close by. */
function chooseStops(input: PlanInput, candidates: Place[], o: BuildOptions): Choice[] {
  const { settings: s, people, transport } = input;
  const kinds = sightKinds(input.interests);
  const foodie = input.interests.includes('food');
  const maxHopM = transport === 'walk_bus' ? 6000 : 9000;
  const used = new Set<string>();
  const out: Choice[] = [];
  let pos = input.start;
  let cursor = input.startMin;
  let sights = 0;
  const meals = MEALS.filter((m) => !o.drop.has(m.kind));

  const rank = (slot: SlotKind, filter: (p: Place) => boolean, minutes: (p: Place) => number, from?: number) => {
    const scored: { p: Place; score: number; arrive: number }[] = [];
    for (const p of candidates) {
      if (used.has(p.id) || !filter(p)) continue;
      const d = haversineM(pos, p);
      if (d > maxHopM) continue;
      const leg = legFor(d, transport, people, s, input.kmPerLitre);
      if (slot === 'sight' && o.walkSights && leg.cost > 0) continue;
      const arrive = Math.max(cursor + leg.minutes, from ?? 0);
      if (arrive + minutes(p) > input.endMin || !openFor(p, input.date, arrive, minutes(p), slot)) continue;
      const spend = (slot === 'sight' ? ticketPerPerson(p) : mealPerPerson(p, slot)) * people + leg.cost;
      const sameKind = out.filter((c) => c.place.kind === p.kind).length;
      if (slot === 'sight' && sameKind >= MAX_SAME_KIND) continue;
      const fit = slot === 'sight' ? -1.2 * sameKind : mealBonus(p, slot);
      const quality = weightedRating(p) + fit + (p.photoUrl ? 0.6 : 0) + (p.wikidata ? 1.5 : 0) + (p.priceStatus === 'confirmed' ? 0.4 : 0) + (p.tips ? 0.3 : 0);
      const score = o.cheap.has(slot)
        ? -spend / 100 + quality * 0.3 - d / 4000
        : quality + (foodie && slot !== 'sight' ? 0.5 : 0) - d / 1500 - spend / (people * 3000);
      scored.push({ p, score, arrive });
    }
    return scored.sort((a, b) => b.score - a.score);
  };

  const take = (slot: SlotKind, list: { p: Place; arrive: number }[], minutes: number) => {
    const [best, ...rest] = list;
    used.add(best.p.id);
    out.push({ slot, place: best.p, alternatives: rest.slice(0, 5).map((x) => x.p) });
    cursor = best.arrive + minutes;
    pos = best.p;
  };

  for (let guard = 0; guard < 12 && cursor < input.endMin; guard++) {
    const next = meals.find((m) => m.to > cursor && !out.some((c) => c.slot === m.kind));
    // Only meals still possible today; a passed window is skipped.
    const gap = (next ? next.from : input.endMin) - cursor;
    const sightFilter = (p: Place) => p.category === 'visit' && kinds.includes(p.kind) && worthVisiting(p) && !(o.drop.has('paid') && ticketPerPerson(p) > 0);
    if (sights < (o.maxSights ?? MAX_SIGHTS) && gap >= 75) {
      const list = rank('sight', sightFilter, sightMinutes);
      if (list.length) {
        take('sight', list, sightMinutes(list[0].p));
        sights++;
        continue;
      }
    }
    if (!next) break;
    const list = rank(next.kind, (p) => mealFits(p, next.kind), () => next.minutes, next.from);
    if (list.length && list[0].arrive <= next.to) take(next.kind, list, next.minutes);
    else meals.splice(meals.indexOf(next), 1); // Nothing open nearby: skip this meal.
  }
  return out;
}

/** Times, legs and costs for a chosen sequence of stops. Also used after a Swap. */
export function assemblePlan(input: PlanInput, choices: Choice[], meta: Pick<Plan, 'cheapened' | 'dropped' | 'fullDayEstimate'>): Plan {
  const { settings: s, people, transport } = input;
  const parkingPerStop = transport === 'own_car' ? s.parking : transport === 'own_bike' ? ceil10(s.parking * 0.4) : 0;
  const vehicles = vehiclesNeeded(transport, people);
  const breakdown: Breakdown = { food: 0, tickets: 0, transport: 0, parking: 0 };
  const stops: PlanStop[] = [];
  let pos = input.start;
  let cursor = input.startMin;
  for (const c of choices) {
    const leg = legFor(haversineM(pos, c.place), transport, people, s, input.kmPerLitre);
    const meal = c.slot === 'sight' ? null : MEALS.find((m) => m.kind === c.slot)!;
    const arrive = Math.max(cursor + leg.minutes, meal ? meal.from : 0);
    const minutes = meal ? meal.minutes : sightMinutes(c.place);
    const perPerson = meal ? mealPerPerson(c.place, meal.kind) : ticketPerPerson(c.place);
    const parking = isOwnVehicle(transport) && leg.mode !== 'walk' ? parkingPerStop * vehicles : 0;
    stops.push({ slot: c.slot, place: c.place, arrive, leave: arrive + minutes, perPerson, cost: perPerson * people + parking, parking, legIn: leg, alternatives: c.alternatives });
    breakdown[meal ? 'food' : 'tickets'] += perPerson * people;
    breakdown.transport += leg.cost;
    breakdown.parking += parking;
    cursor = arrive + minutes;
    pos = c.place;
  }
  const legHome = stops.length ? legFor(haversineM(pos, input.start), transport, people, s, input.kmPerLitre) : null;
  if (legHome) breakdown.transport += legHome.cost;
  const subtotal = breakdown.food + breakdown.tickets + breakdown.transport + breakdown.parking;
  const buffer = ceil10(subtotal * SAFETY_MARGIN);
  const total = subtotal + buffer;
  const fits = total <= input.budget;
  const warnings: PlanWarning[] = [];
  if (vehicles > 1) warnings.push('capacity');
  if (stops.length < 2) warnings.push('few_places');
  if (!fits) warnings.push('over_budget');
  return { stops, legHome, breakdown, subtotal, buffer, total, budget: input.budget, fits, warnings, ...meta };
}

// Cheapen the priciest parts first; then drop paid extras, the snack and breakfast. Lunch and dinner
// go last, and free sights always stay.
const CHEAPEN_ORDER: SlotKind[] = ['dinner', 'lunch', 'sight', 'breakfast', 'snack'];
const DROP_ORDER: ('paid' | Meal)[] = ['paid', 'snack', 'breakfast', 'lunch', 'dinner'];

/**
 * Plans a day that fits the budget (including a 10% safety margin). If the full day doesn't fit,
 * it first picks cheaper places, then leaves out parts by priority rather than cutting the evening.
 */
/** Places a day out can use, nearest first: enough choice without slowing older phones. */
export function usefulCandidates(input: PlanInput, all: Place[], maxEat = 400, maxSights = 250): Place[] {
  const kinds = sightKinds(input.interests);
  const near = (list: Place[], max: number) =>
    list
      .map((p) => ({ p, d: haversineM(input.start, p) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, max)
      .map((x) => x.p);
  const eat = all.filter((p) => p.category === 'eat');
  const sights = all.filter((p) => p.category === 'visit' && kinds.includes(p.kind) && worthVisiting(p));
  return [...near(eat, maxEat), ...near(sights, maxSights)];
}

export function planDay(input: PlanInput, all: Place[]): Plan {
  const candidates = usefulCandidates(input, all);
  const build = (o: BuildOptions, meta: Pick<Plan, 'cheapened' | 'dropped' | 'fullDayEstimate'>) => assemblePlan(input, chooseStops(input, candidates, o), meta);
  const cheap = new Set<SlotKind>();
  let plan = build({ cheap, drop: new Set() }, { cheapened: false, dropped: [], fullDayEstimate: null });
  if (plan.fits) return plan;

  for (const slot of CHEAPEN_ORDER) {
    cheap.add(slot);
    plan = build({ cheap, drop: new Set() }, { cheapened: true, dropped: [], fullDayEstimate: null });
    if (plan.fits) return plan;
  }

  const fullDay = ceil100(plan.total);
  const drop = new Set<'paid' | Meal>();
  let walkSights = false;
  for (const part of DROP_ORDER) {
    // Before giving up lunch, spend less on rides between sights: fewer of them, then only ones in walking distance.
    if (part === 'lunch' && !walkSights) {
      for (const maxSights of [2, 1]) {
        plan = build({ cheap, drop, maxSights }, { cheapened: true, dropped: [...drop], fullDayEstimate: fullDay });
        if (plan.fits) return plan;
      }
      walkSights = true;
      plan = build({ cheap, drop, walkSights }, { cheapened: true, dropped: [...drop], fullDayEstimate: fullDay });
      if (plan.fits) return plan;
    }
    drop.add(part);
    plan = build({ cheap, drop, walkSights }, { cheapened: true, dropped: [...drop], fullDayEstimate: fullDay });
    if (plan.fits) return plan;
  }
  return plan;
}

/** Replaces one stop with its next alternative and re-times the rest of the day. */
export function swapStop(input: PlanInput, plan: Plan, index: number): Plan {
  const stop = plan.stops[index];
  if (!stop || !stop.alternatives.length) return plan;
  const inPlan = new Set(plan.stops.map((s) => s.place.id));
  const nextIdx = stop.alternatives.findIndex((p) => !inPlan.has(p.id));
  if (nextIdx < 0) return plan;
  const next = stop.alternatives[nextIdx];
  // The replaced place goes to the back of the list, so pressing Swap repeatedly cycles through.
  const alternatives = [...stop.alternatives.slice(nextIdx + 1), ...stop.alternatives.slice(0, nextIdx), stop.place];
  const choices = plan.stops.map((s, i) => (i === index ? { slot: s.slot, place: next, alternatives } : { slot: s.slot, place: s.place, alternatives: s.alternatives }));
  return assemblePlan(input, choices, { cheapened: plan.cheapened, dropped: plan.dropped, fullDayEstimate: plan.fullDayEstimate });
}

/** Plain-text plan for WhatsApp and other apps. */
export function planText(plan: Plan, opts: { title: string; clock: (m: number) => string; money: (n: number) => string; label: (s: SlotKind) => string }): string {
  const lines = [opts.title, ''];
  for (const s of plan.stops) {
    const cost = s.perPerson ? ` · ${opts.money(s.perPerson)}/person` : '';
    lines.push(`${opts.clock(s.arrive)} ${opts.label(s.slot)}: ${s.place.name}${s.place.area ? ` (${s.place.area})` : ''}${cost}`);
    lines.push(`https://www.google.com/maps/search/?api=1&query=${s.place.lat.toFixed(6)},${s.place.lng.toFixed(6)}`);
  }
  lines.push('', `Total ≈ ${opts.money(plan.total)} (incl. 10% buffer)`);
  return lines.join('\n');
}
