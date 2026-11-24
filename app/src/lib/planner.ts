import { DEFAULT_KM_PER_LITRE, legFor, isOwnVehicle, ROAD_FACTOR, vehiclesNeeded, type Leg, type PlannerSettings, type RoadLeg, type Transport } from './fares';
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
  /**
   * Road km per straight-line km around the start, learnt from measured routes (gated societies make
   * this 1.5-2). Defaults to 1.35.
   */
  roadFactor?: number;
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
  /** Kilometres travelled by vehicle over the day (walked legs excluded). */
  roadKm: number;
  /** True when every vehicle leg was measured along the real roads, not estimated. */
  measured: boolean;
  /** Own car or bike: the figures the fuel was worked out from. */
  fuel?: { kmPerLitre: number; petrolPerLitre: number };
}

export const SAFETY_MARGIN = 0.1;
/** No sightseeing stop starts after 10:30 pm, even where a place is listed as open all night. */
export const LATEST_SIGHT_START = 22 * 60 + 30;

/**
 * Meals come from the closest ring that has somewhere open: a walk away first, then a short drive.
 * Nobody drives 13 km for breakfast when there's a café down the road.
 */
export const MEAL_RINGS_M = [1500, 3000, 5000, 8000];
/** How far each meal may be: a snack is only worth a short hop, breakfast a short drive. */
const MEAL_MAX_M: Record<Meal, number> = { breakfast: 5000, lunch: 8000, snack: 3000, dinner: 8000 };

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
const MAX_SIGHTS = 5;
/** At most this many stops of one kind (three small parks in a row is not a day out). */
const MAX_SAME_KIND = 2;
const round50 = (n: number) => Math.round(n / 50) * 50;
const ceil10 = (n: number) => Math.ceil(n / 10) * 10;
export const ceil100 = (n: number) => Math.ceil(n / 100) * 100;

const BREAKFASTY = /breakfast|halwa|puri|paratha|nihari|paye|paya|chai|tea|bakery|coffee/i;
const SNACKY = ['cafe', 'ice_cream', 'bakery', 'fast_food'];
/** Shops that serve snacks and sweets, not a proper lunch or dinner. */
const NOT_A_MEAL = /scoop|ice ?cream|juice|shake|sweets|bakers|bakery|cake|donut|doughnut|coffee|kulfi|mithai/i;
// OpenStreetMap marks some shops, hostels, road junctions and society gates as attractions; these aren't sights.
const NOT_A_SIGHT = /hostel|lodge|logde|hotel|guest ?house|shoot|studio|banquet|marquee|salon|gym\b|electronic|traders|\bsons\b|enterprises|group|office|school|college|hospital|clinic|chowk|plaza|tower|tanki|apartment|residence|colony|society|mohall?a|store|shop|stop\b|roundabout|junction|interchange|flyover|underpass|\bgate\b|\bmess\b|petrol|parking/i;
const SIGHT_WORDS = /mosque|masjid|monument|museum|park|fort|tomb|mazar|shrine|darbar|lake|view|garden|heritage|bazaa?r|market|village|temple|church|gurdwara|haveli|memorial|\bzoo\b|falls|trail|hill|dam|palace|food street|beach/i;
/** Famous towers and minars, unlike office "towers". */
const LANDMARK_TOWER = /eiffel|clock tower|minar|tv tower/i;
/** Neighbourhood parks ("Park Sector-B", "Family Park"): fine for a walk, not worth a visitor's trip. */
const LOCAL_PARK = /^(the )?(park|family park|kids'? park|children'?s? park|ladies park|community park|public park|play ?ground|green ?belt)$|\b(sector|block|phase|street|lane|avenue)[\s-]*[a-z0-9-]{0,3}\s+park\b|\bpark[\s-]+(sector|block|phase|street|lane|no\.?|#)/i;
/** Parks and gardens that are destinations in their own right. */
const LANDMARK_PARK = /lake|zoo|view|national|botanical|hill|safari|fort|heritage|monument|museum|falls|dam|trail|rose|jasmine|japanese|bagh/i;
/** Housing blocks and sectors that OpenStreetMap lists as attractions ("Riverside View South Block"). */
const SOCIETY = /\bblock\b|\bsector\b|\bphase\b|housing|\bvillas\b|\bhomes\b|enclave|\bscheme\b/i;
/** Officers' messes, staff canteens, hostel kitchens and wedding halls aren't open to visitors. */
const NOT_PUBLIC_FOOD = /\bmess\b|canteen|officers|\bstaff\b|hostel|marriage|banquet|marquee|wedding|event hall|\blawns?\b/i;

/** A place worth sending a visitor to: real landmarks, not just anything tagged as an attraction. */
export function worthVisiting(p: Place): boolean {
  if (p.wikidata || LANDMARK_TOWER.test(p.name)) return true;
  if (NOT_A_SIGHT.test(p.name)) return false;
  if (p.kind === 'attraction' || p.kind === 'historic' || p.kind === 'viewpoint') {
    if (p.photoUrl || p.ratingCount) return true;
    return SIGHT_WORDS.test(p.name) && !SOCIETY.test(p.name);
  }
  if ((p.kind === 'park' || p.kind === 'garden') && LOCAL_PARK.test(p.name.trim())) return !!(p.photoUrl || p.ratingCount);
  return true;
}

/** A small local park with nothing to say it's special: kept only when nothing better is nearby. */
const plainLocalPark = (p: Place) =>
  (p.kind === 'park' || p.kind === 'garden') && !p.wikidata && !p.photoUrl && !p.ratingCount && !LANDMARK_PARK.test(p.name);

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
  if (p.category !== 'eat' || NOT_PUBLIC_FOOD.test(p.name)) return false;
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
  // Hops between sights are limited by road distance: up to 12 km by road (8 km by bus), which is less
  // straight-line distance where roads wind around gated societies.
  const maxHopM = (transport === 'walk_bus' ? 8000 : 12000) / (input.roadFactor ?? ROAD_FACTOR);
  const allSightKinds = sightKinds([]);
  const used = new Set<string>();
  const out: Choice[] = [];
  let pos = input.start;
  let cursor = input.startMin;
  let sights = 0;
  const meals = MEALS.filter((m) => !o.drop.has(m.kind));

  const rank = (slot: SlotKind, filter: (p: Place) => boolean, minutes: (p: Place) => number, from?: number) => {
    const scored: { p: Place; score: number; arrive: number; d: number; each: number }[] = [];
    const meal = slot !== 'sight';
    for (const p of candidates) {
      if (used.has(p.id) || !filter(p)) continue;
      const d = haversineM(pos, p);
      if (d > (meal ? MEAL_MAX_M[slot] : maxHopM)) continue;
      // The day stays around where it started, so the evening drive home isn't across the city.
      const fromStart = haversineM(input.start, p);
      const leg = legFor(d, transport, people, s, input.kmPerLitre, null, input.roadFactor);
      if (slot === 'sight' && o.walkSights && leg.cost > 0) continue;
      const arrive = Math.max(cursor + leg.minutes, from ?? 0);
      if (arrive + minutes(p) > input.endMin || !openFor(p, input.date, arrive, minutes(p), slot)) continue;
      // A park "open 24/7" is still no outing at 1 am: late in the evening the day heads home.
      if (slot === 'sight' && arrive > LATEST_SIGHT_START) continue;
      const each = slot === 'sight' ? ticketPerPerson(p) : mealPerPerson(p, slot);
      const spend = each * people + leg.cost;
      const sameKind = out.filter((c) => c.place.kind === p.kind).length;
      if (slot === 'sight' && sameKind >= MAX_SAME_KIND) continue;
      const fit = slot === 'sight' ? -1.2 * sameKind - (plainLocalPark(p) ? 1.5 : 0) : mealBonus(p, slot);
      const quality = weightedRating(p) + fit + (p.photoUrl ? 0.6 : 0) + (p.wikidata ? 1.5 : 0) + (p.priceStatus === 'confirmed' ? 0.4 : 0) + (p.tips ? 0.3 : 0);
      // Meals weigh distance far more than sights: a visitor travels for a landmark, not for lunch.
      // Price always counts, so a good-value place beats a pricey one of similar quality.
      const score = o.cheap.has(slot)
        ? -spend / 100 + quality * 0.3 - d / (meal ? 1500 : 4000) - (meal ? 0 : fromStart / 6000)
        : quality + (foodie && meal ? 0.5 : 0) - d / (meal ? 700 : 1500) - (meal ? 0 : fromStart / 3000) - spend / Math.max(400, input.budget / 4);
      scored.push({ p, score, arrive, d, each });
    }
    scored.sort((a, b) => b.score - a.score);
    if (!meal) return scored;
    // The best meal comes from the closest ring with somewhere suitable; a few from the next ring go
    // after it as Swap choices. On a tight budget "suitable" means close to the cheapest price on
    // offer, so a dear restaurant next door doesn't push out a cheap one five minutes away.
    const cheapest = Math.min(...scored.map((x) => x.each));
    const affordable = (x: { each: number }) => !o.cheap.has(slot) || x.each <= cheapest * 1.3 + 200;
    const ringIdx = MEAL_RINGS_M.findIndex((r) => r <= MEAL_MAX_M[slot as Meal] && scored.some((x) => x.d <= r && affordable(x)));
    if (ringIdx < 0) return [];
    const ring = MEAL_RINGS_M[ringIdx];
    const inner = scored.filter((x) => x.d <= ring);
    const next = MEAL_RINGS_M[ringIdx + 1];
    const outer = inner.length < 4 && next ? scored.filter((x) => x.d > ring && x.d <= next) : [];
    return [...inner, ...outer];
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
      let list = rank('sight', sightFilter, sightMinutes);
      // A long empty afternoon is worse than a park or a market the user didn't tick: when the chosen
      // interests have nothing left nearby, fill a gap of 2 hours or more with another kind of sight.
      if (!list.length && gap >= 120) {
        list = rank('sight', (p) => p.category === 'visit' && allSightKinds.includes(p.kind) && !kinds.includes(p.kind) && worthVisiting(p) && !(o.drop.has('paid') && ticketPerPerson(p) > 0), sightMinutes);
      }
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

/**
 * Times, legs and costs for a chosen sequence of stops. Also used after a Swap. `roads` are the legs
 * measured along the real roads (start → first stop, …, last stop → start); missing ones are estimated.
 */
export function assemblePlan(
  input: PlanInput,
  choices: Choice[],
  meta: Pick<Plan, 'cheapened' | 'dropped' | 'fullDayEstimate'>,
  roads?: readonly (RoadLeg | null)[]
): Plan {
  const { settings: s, people, transport } = input;
  const parkingPerStop = transport === 'own_car' ? s.parking : transport === 'own_bike' ? ceil10(s.parking * 0.4) : 0;
  const vehicles = vehiclesNeeded(transport, people);
  const breakdown: Breakdown = { food: 0, tickets: 0, transport: 0, parking: 0 };
  const stops: PlanStop[] = [];
  let pos = input.start;
  let cursor = input.startMin;
  for (const [i, c] of choices.entries()) {
    const leg = legFor(haversineM(pos, c.place), transport, people, s, input.kmPerLitre, roads?.[i], input.roadFactor);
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
  const legHome = stops.length ? legFor(haversineM(pos, input.start), transport, people, s, input.kmPerLitre, roads?.[choices.length], input.roadFactor) : null;
  if (legHome) breakdown.transport += legHome.cost;
  const driven = [...stops.map((x) => x.legIn), ...(legHome ? [legHome] : [])].filter((l) => l.mode !== 'walk');
  const roadKm = Math.round(driven.reduce((a, l) => a + l.roadKm, 0) * 10) / 10;
  const measured = driven.every((l) => l.measured);
  const fuel = isOwnVehicle(transport) ? { kmPerLitre: input.kmPerLitre ?? DEFAULT_KM_PER_LITRE[transport], petrolPerLitre: s.petrolPerLitre } : undefined;
  const subtotal = breakdown.food + breakdown.tickets + breakdown.transport + breakdown.parking;
  const buffer = ceil10(subtotal * SAFETY_MARGIN);
  const total = subtotal + buffer;
  const fits = total <= input.budget;
  const warnings: PlanWarning[] = [];
  if (vehicles > 1) warnings.push('capacity');
  if (stops.length < 2) warnings.push('few_places');
  if (!fits) warnings.push('over_budget');
  return { stops, legHome, breakdown, subtotal, buffer, total, budget: input.budget, fits, warnings, roadKm, measured, ...(fuel ? { fuel } : {}), ...meta };
}

export type CostKind = keyof Breakdown;

/** One line behind a cost on the summary card: what was paid for, and how much. */
export interface CostItem {
  /** The stop this is for; null for the trip back to the start. */
  stop: number | null;
  amount: number;
  /** Food and tickets: the price per person the amount is made of. */
  perPerson?: number;
  /** Travel: the leg this pays for. */
  leg?: Leg;
}

/**
 * Every cost on the card split into the stops and legs it comes from. Each list adds up exactly to
 * its total in `plan.breakdown`, so people can check the sums themselves.
 */
export function costItems(plan: Plan, people: number): Record<CostKind, CostItem[]> {
  const out: Record<CostKind, CostItem[]> = { food: [], tickets: [], transport: [], parking: [] };
  plan.stops.forEach((s, i) => {
    if (s.perPerson > 0) out[s.slot === 'sight' ? 'tickets' : 'food'].push({ stop: i, amount: s.perPerson * people, perPerson: s.perPerson });
    if (s.legIn.cost > 0) out.transport.push({ stop: i, amount: s.legIn.cost, leg: s.legIn });
    if (s.parking > 0) out.parking.push({ stop: i, amount: s.parking });
  });
  if (plan.legHome && plan.legHome.cost > 0) out.transport.push({ stop: null, amount: plan.legHome.cost, leg: plan.legHome });
  return out;
}

/** The points a day visits, in order, ending back at the start: what the routing server measures. */
export function tripPoints(input: Pick<PlanInput, 'start'>, plan: Plan): LatLng[] {
  return plan.stops.length ? [input.start, ...plan.stops.map((s) => ({ lat: s.place.lat, lng: s.place.lng })), input.start] : [];
}

/** The same day re-costed with legs measured along the real roads. */
export function applyRoads(input: PlanInput, plan: Plan, roads: readonly (RoadLeg | null)[]): Plan {
  const choices = plan.stops.map((s) => ({ slot: s.slot, place: s.place, alternatives: s.alternatives }));
  return assemblePlan(input, choices, { cheapened: plan.cheapened, dropped: plan.dropped, fullDayEstimate: plan.fullDayEstimate }, roads);
}

/**
 * How winding the roads are around here: measured road km per straight-line km over the driven legs,
 * kept between 1.15 and 2.2. Null when too little was measured to say.
 */
export function learnRoadFactor(plan: Plan, roads: readonly (RoadLeg | null)[], points: readonly LatLng[]): number | null {
  let road = 0;
  let straight = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const r = roads[i];
    const d = haversineM(points[i], points[i + 1]);
    if (!r || d < 1000) continue;
    road += r.km;
    straight += d / 1000;
  }
  if (straight < 2) return null;
  return Math.min(2.2, Math.max(1.15, road / straight));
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
  // Other kinds of sight (a park, a market) fill an afternoon the chosen interests can't.
  const others = sightKinds([]).filter((k) => !kinds.includes(k));
  const fillers = all.filter((p) => p.category === 'visit' && others.includes(p.kind) && worthVisiting(p));
  return [...near(eat, maxEat), ...near(sights, maxSights), ...near(fillers, 100)];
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
