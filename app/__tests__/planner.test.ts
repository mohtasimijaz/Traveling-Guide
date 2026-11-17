import {
  capacityWarning,
  DEFAULT_PLANNER_SETTINGS as S,
  fuelCost,
  legFor,
  parsePlannerSettings,
  plannerSettingsToRow,
  vehiclesNeeded,
  WALK_MAX_M,
} from '@/lib/fares';
import {
  ceil100,
  mealPerPerson,
  planDay,
  planText,
  SAFETY_MARGIN,
  swapStop,
  ticketPerPerson,
  worthVisiting,
  type PlanInput,
} from '@/lib/planner';
import type { Place } from '@/lib/types';
import { makePlace } from '../test-utils/helpers';

const F7 = { lat: 33.7205, lng: 73.0552 };
// Points `km` east of F-7 (1 km ≈ 0.0108° of longitude here).
const east = (km: number) => ({ lat: F7.lat, lng: F7.lng + km * 0.0108 });
const SATURDAY = new Date('2026-10-31T08:00:00');

let n = 0;
const eat = (name: string, km: number, over: Partial<Place> = {}) => makePlace({ id: `e${++n}`, name, category: 'eat', kind: 'restaurant', cuisine: undefined, ...east(km), area: 'F-7', city: 'islamabad', ...over });
const sight = (name: string, km: number, kind: string, over: Partial<Place> = {}) =>
  makePlace({ id: `s${++n}`, name, category: 'visit', kind, cuisine: undefined, priceBand: undefined, ...east(km), area: 'F-7', city: 'islamabad', ...over });

/** A small, realistic neighbourhood: places to eat at each price level and a mix of sights. */
function town(): Place[] {
  return [
    eat('Chai Dhaba', 0.3, { kind: 'cafe', cuisine: 'tea', priceBand: 1 }),
    eat('Halwa Puri House', 0.5, { cuisine: 'breakfast', priceBand: 1 }),
    eat('Bakers Corner', 0.6, { kind: 'bakery', priceBand: 1 }),
    eat('Scoops Ice Cream', 0.4, { kind: 'fast_food', priceBand: 1 }),
    eat('Savour Foods', 1.2, { priceBand: 1 }),
    eat('Kabul Restaurant', 0.8, { priceBand: 2 }),
    eat('Monal Heights', 2.5, { priceBand: 3, ratingAvg: 4.6, ratingCount: 40 }),
    eat('Tuscany Courtyard', 1.6, { priceBand: 4 }),
    eat('Street Tikka', 1.9, { kind: 'fast_food', cuisine: 'barbecue', priceBand: 1 }),
    sight('Lok Virsa Museum', 2.0, 'museum', { wikidata: 'Q1', ticket: undefined } as Partial<Place>),
    sight('Fatima Jinnah Park', 0.7, 'park', { free: true }),
    sight('Pakistan Monument', 3.0, 'historic', { wikidata: 'Q2', free: true }),
    sight('Daman-e-Koh Viewpoint', 3.5, 'viewpoint', { free: true, ratingAvg: 4.8, ratingCount: 10 }),
    sight('Centaurus Mall', 2.2, 'mall'),
    sight('Al Noor Boys Hostel', 0.2, 'attraction'),
    sight('Kali Tanki', 0.25, 'viewpoint'),
  ];
}

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  start: F7,
  people: 1,
  budget: 20000,
  startMin: 9 * 60,
  endMin: 22 * 60,
  interests: ['food', 'sights', 'nature', 'shopping'],
  transport: 'rickshaw',
  date: SATURDAY,
  settings: S,
  ...over,
});

describe('fares', () => {
  it('reads admin settings, keeping defaults for missing or silly values', () => {
    expect(parsePlannerSettings(null)).toEqual(S);
    const s = parsePlannerSettings({ petrol_per_litre: '280', rickshaw_per_km: 0, bus_fare: -5, parking: 'abc', ride_car_base: 99999 });
    expect(s.petrolPerLitre).toBe(280);
    expect(s.rickshawPerKm).toBe(S.rickshawPerKm);
    expect(s.busFare).toBe(S.busFare);
    expect(s.parking).toBe(S.parking);
    expect(s.rideCarBase).toBe(S.rideCarBase);
    expect(parsePlannerSettings(plannerSettingsToRow({ ...S, petrolPerLitre: 300 })).petrolPerLitre).toBe(300);
  });

  it('counts vehicles by how many people fit', () => {
    expect(vehiclesNeeded('rickshaw', 3)).toBe(1);
    expect(vehiclesNeeded('rickshaw', 4)).toBe(2);
    expect(vehiclesNeeded('ride', 4)).toBe(1);
    expect(vehiclesNeeded('ride', 5)).toBe(2);
    expect(vehiclesNeeded('own_bike', 2)).toBe(1);
    expect(vehiclesNeeded('own_bike', 3)).toBe(2);
    expect(vehiclesNeeded('bike_ride', 2)).toBe(2);
    expect(vehiclesNeeded('walk_bus', 10)).toBe(0);
    expect(capacityWarning('rickshaw', 3)).toBeNull();
    expect(capacityWarning('rickshaw', 7)).toEqual({ vehicles: 3, capacity: 3 });
  });

  it('works out fuel as distance ÷ km per litre × petrol price', () => {
    expect(fuelCost(12, 12, 265)).toBeCloseTo(265);
    expect(fuelCost(10, 40, 280)).toBeCloseTo(70);
    expect(fuelCost(0, 12, 265)).toBe(0);
    expect(fuelCost(10, 0, 265)).toBe(0);
  });

  it('walks short hops for free whatever the transport', () => {
    const leg = legFor(WALK_MAX_M - 1, 'ride', 4, S);
    expect(leg).toMatchObject({ mode: 'walk', cost: 0, vehicles: 0 });
  });

  it('prices each transport for the whole group', () => {
    const d = 5000; // 5 km straight line ≈ 6.75 km on the road
    const road = 5 * 1.35;
    expect(legFor(d, 'rickshaw', 2, S).cost).toBe(Math.round((S.rickshawBase + S.rickshawPerKm * road) / 10) * 10);
    // Four people need two rickshaws; the group total is rounded once.
    expect(legFor(d, 'rickshaw', 4, S).cost).toBe(Math.round((2 * (S.rickshawBase + S.rickshawPerKm * road)) / 10) * 10);
    expect(legFor(d, 'ride', 4, S).vehicles).toBe(1);
    expect(legFor(d, 'own_car', 4, S, 12).cost).toBe(Math.round(((road / 12) * S.petrolPerLitre) / 10) * 10);
    // A better fuel average costs less.
    expect(legFor(d, 'own_car', 1, S, 20).cost).toBeLessThan(legFor(d, 'own_car', 1, S, 10).cost);
    expect(legFor(d, 'walk_bus', 3, S).cost).toBe(3 * S.busFare);
    expect(legFor(1500, 'walk_bus', 3, S)).toMatchObject({ mode: 'walk', cost: 0 });
    expect(legFor(d, 'walk_bus', 1, S).minutes).toBeGreaterThan(legFor(d, 'ride', 1, S).minutes);
  });
});

describe('planner pieces', () => {
  it('estimates meal and ticket prices per person', () => {
    expect(mealPerPerson(makePlace({ priceBand: 2 }), 'lunch')).toBe(1700);
    expect(mealPerPerson(makePlace({ priceBand: 2 }), 'breakfast')).toBeLessThan(1700);
    expect(mealPerPerson(makePlace({ priceMin: 800, priceMax: 1200, priceBand: 2 }), 'lunch')).toBe(1000);
    expect(mealPerPerson(makePlace({ priceBand: 1, kind: 'cafe' }), 'snack')).toBeGreaterThanOrEqual(150);
    expect(ticketPerPerson(makePlace({ category: 'visit', kind: 'museum' }))).toBe(100);
    expect(ticketPerPerson(makePlace({ category: 'visit', kind: 'museum', free: true }))).toBe(0);
    expect(ticketPerPerson(makePlace({ category: 'visit', kind: 'park' }))).toBe(0);
    expect(ticketPerPerson(makePlace({ category: 'visit', kind: 'zoo', priceMin: 50 }))).toBe(50);
  });

  it('only sends visitors to real sights', () => {
    const v = (name: string, kind: string, over: Partial<Place> = {}) => worthVisiting(makePlace({ name, kind, category: 'visit', ...over }));
    expect(v('Faisal Mosque', 'attraction')).toBe(true);
    expect(v('Pakistan Monument', 'historic')).toBe(true);
    expect(v('Al Jannat Girls Hostel', 'attraction')).toBe(false);
    expect(v('Hara Electronics', 'attraction')).toBe(false);
    expect(v('Sir Syed Chowk', 'historic')).toBe(false);
    expect(v('Muhammadi Colony', 'viewpoint')).toBe(false);
    expect(v('Random Spot', 'attraction')).toBe(false);
    expect(v('Parsi House For Shoot', 'museum')).toBe(false);
    expect(v('Royal Banquet', 'attraction')).toBe(false);
    expect(v('Frere Hall', 'historic', { wikidata: 'Q5502454' })).toBe(true);
    expect(v('Shadi Marriage Hall', 'attraction')).toBe(false);
    expect(v('Random Spot', 'attraction', { ratingCount: 3 })).toBe(true);
    expect(v('Shop With Wikipedia Page', 'attraction', { wikidata: 'Q9' })).toBe(true);
    expect(v('Lake View Park', 'park')).toBe(true);
  });
});

describe('planDay', () => {
  beforeEach(() => {
    n = 0;
  });

  it('plans a full day for one person, in time order, within budget', () => {
    const plan = planDay(input(), town());
    const slots = plan.stops.map((s) => s.slot);
    expect(slots).toEqual(expect.arrayContaining(['breakfast', 'lunch', 'snack', 'dinner', 'sight']));
    for (let i = 1; i < plan.stops.length; i++) expect(plan.stops[i].arrive).toBeGreaterThanOrEqual(plan.stops[i - 1].leave);
    expect(plan.stops[0].arrive).toBeGreaterThanOrEqual(9 * 60);
    expect(plan.stops[plan.stops.length - 1].leave).toBeLessThanOrEqual(22 * 60);
    expect(new Set(plan.stops.map((s) => s.place.id)).size).toBe(plan.stops.length);
    expect(plan.fits).toBe(true);
    expect(plan.dropped).toEqual([]);
    expect(plan.fullDayEstimate).toBeNull();
  });

  it('adds up honestly: parts + 10% safety margin = total', () => {
    const plan = planDay(input(), town());
    const b = plan.breakdown;
    expect(plan.subtotal).toBe(b.food + b.tickets + b.transport + b.parking);
    expect(plan.buffer).toBe(Math.ceil((plan.subtotal * SAFETY_MARGIN) / 10) * 10);
    expect(plan.total).toBe(plan.subtotal + plan.buffer);
    const legs = plan.stops.reduce((a, s) => a + s.legIn.cost, 0) + (plan.legHome?.cost ?? 0);
    expect(b.transport).toBe(legs);
    expect(b.food).toBe(plan.stops.filter((s) => s.slot !== 'sight').reduce((a, s) => a + s.perPerson, 0));
  });

  it('never picks junk "attractions" or an ice-cream shop for lunch', () => {
    const plan = planDay(input(), town());
    const names = plan.stops.map((s) => s.place.name);
    expect(names).not.toContain('Al Noor Boys Hostel');
    expect(names).not.toContain('Kali Tanki');
    const lunch = plan.stops.find((s) => s.slot === 'lunch')!;
    expect(lunch.place.name).not.toMatch(/scoop|bakers/i);
  });

  it('prefers breakfast places for breakfast', () => {
    const plan = planDay(input(), town());
    expect(plan.stops.find((s) => s.slot === 'breakfast')?.place.name).toMatch(/halwa puri|chai|bakers/i);
  });

  it('multiplies food and tickets by the group size', () => {
    const solo = planDay(input({ budget: 100000 }), town());
    const four = planDay(input({ budget: 100000, people: 4 }), town());
    const perPersonSolo = solo.stops.map((s) => s.perPerson);
    // Same places for the same plan, four times the food and tickets.
    if (JSON.stringify(four.stops.map((s) => s.place.id)) === JSON.stringify(solo.stops.map((s) => s.place.id))) {
      expect(four.breakdown.food).toBe(4 * solo.breakdown.food);
      expect(four.stops.map((s) => s.perPerson)).toEqual(perPersonSolo);
    }
    expect(four.breakdown.food).toBeGreaterThan(solo.breakdown.food);
  });

  it('respects opening hours when a place lists them', () => {
    const places = [...town(), sight('Morning Museum', 0.35, 'museum', { wikidata: 'Q7', openingHours: 'Mo-Su 06:00-07:00', free: true })];
    const plan = planDay(input(), places);
    expect(plan.stops.map((s) => s.place.name)).not.toContain('Morning Museum');
  });

  it('cheapens first when the budget is a little short', () => {
    const rich = planDay(input(), town());
    const plan = planDay(input({ budget: Math.round(rich.total * 0.6) }), town());
    expect(plan.fits).toBe(true);
    expect(plan.cheapened).toBe(true);
    expect(plan.total).toBeLessThanOrEqual(plan.budget);
  });

  it('drops paid extras, then the snack, then breakfast, keeping lunch and dinner longest', () => {
    const plan = planDay(input({ budget: 1500 }), town());
    const order = ['paid', 'snack', 'breakfast', 'lunch', 'dinner'];
    expect(order.slice(0, plan.dropped.length)).toEqual(plan.dropped);
    expect(plan.fullDayEstimate).toBeGreaterThan(1500);
    expect(plan.fullDayEstimate! % 100).toBe(0);
    if (!plan.dropped.includes('dinner')) expect(plan.stops.some((s) => s.slot === 'dinner')).toBe(true);
    // Free sights always stay.
    expect(plan.stops.some((s) => s.slot === 'sight' && s.perPerson === 0)).toBe(true);
    expect(plan.stops.some((s) => s.slot === 'sight' && s.perPerson > 0)).toBe(false);
  });

  it('keeps lunch and dinner on a budget that covers just them', () => {
    const plan = planDay(input({ budget: 2600, transport: 'walk_bus' }), town());
    expect(plan.fits).toBe(true);
    expect(plan.stops.map((s) => s.slot)).toEqual(expect.arrayContaining(['lunch', 'dinner']));
  });

  it('says what a full day needs when even the simplest plan is too much', () => {
    const plan = planDay(input({ budget: 500, people: 6, transport: 'ride' }), town());
    expect(plan.dropped.length).toBeGreaterThan(0);
    expect(plan.fullDayEstimate).toBeGreaterThan(500);
    if (!plan.fits) expect(plan.warnings).toContain('over_budget');
  });

  it('counts fuel and parking for an own car, and warns when the group needs two cars', () => {
    const plan = planDay(input({ transport: 'own_car', people: 5, kmPerLitre: 10 }), town());
    const driven = plan.stops.filter((s) => s.legIn.mode !== 'walk');
    expect(plan.breakdown.parking).toBe(driven.length * S.parking * 2);
    expect(plan.warnings).toContain('capacity');
  });

  it('returns an empty plan with a warning when nothing is nearby', () => {
    const plan = planDay(input(), []);
    expect(plan.stops).toEqual([]);
    expect(plan.legHome).toBeNull();
    expect(plan.total).toBe(0);
    expect(plan.warnings).toContain('few_places');
  });

  it('handles a short afternoon window', () => {
    const plan = planDay(input({ startMin: 14 * 60, endMin: 18 * 60 }), town());
    expect(plan.stops.every((s) => s.arrive >= 14 * 60 && s.leave <= 18 * 60)).toBe(true);
    expect(plan.stops.some((s) => s.slot === 'breakfast' || s.slot === 'dinner')).toBe(false);
  });

  it('only fills sights from the interests picked', () => {
    const plan = planDay(input({ interests: ['nature'] }), town());
    for (const s of plan.stops.filter((x) => x.slot === 'sight')) expect(['park', 'garden', 'viewpoint', 'beach', 'zoo']).toContain(s.place.kind);
  });
});

describe('swap and share', () => {
  it('swaps one stop for its next alternative and re-times the day', () => {
    const inp = input();
    const plan = planDay(inp, town());
    const i = plan.stops.findIndex((s) => s.alternatives.length > 0);
    const swapped = swapStop(inp, plan, i);
    expect(swapped.stops[i].place.id).not.toBe(plan.stops[i].place.id);
    expect(swapped.stops[i].slot).toBe(plan.stops[i].slot);
    swapped.stops.forEach((s, j) => j !== i && expect(s.place.id).toBe(plan.stops[j].place.id));
    expect(swapped.total).toBe(swapped.subtotal + swapped.buffer);
    // The replaced place goes to the back, so swapping keeps cycling.
    expect(swapped.stops[i].alternatives.map((p) => p.id)).toContain(plan.stops[i].place.id);
    expect(swapStop(inp, plan, 99)).toBe(plan);
  });

  it('writes a plain-text plan with map links', () => {
    const plan = planDay(input(), town());
    const text = planText(plan, { title: 'My day', clock: (m) => `${Math.floor(m / 60)}h`, money: (x) => `Rs ${x}`, label: (s) => s });
    expect(text.split('\n')[0]).toBe('My day');
    for (const s of plan.stops) expect(text).toContain(s.place.name);
    expect(text).toContain('https://www.google.com/maps/search/?api=1&query=');
    expect(text).toContain(`Rs ${plan.total}`);
  });

  it('rounds the full-day estimate up to Rs 100', () => {
    expect(ceil100(3401)).toBe(3500);
    expect(ceil100(3400)).toBe(3400);
  });
});
