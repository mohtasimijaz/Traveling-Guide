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
  applyRoads,
  ceil100,
  costItems,
  LATEST_SIGHT_START,
  learnRoadFactor,
  mealPerPerson,
  planDay,
  planText,
  SAFETY_MARGIN,
  swapStop,
  ticketPerPerson,
  tripPoints,
  worthVisiting,
  type PlanInput,
} from '@/lib/planner';
import { haversineM } from '@/lib/geo';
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

  it('never sends visitors to gates, roundabouts, housing blocks or neighbourhood parks', () => {
    const v = (name: string, kind: string, over: Partial<Place> = {}) => worthVisiting(makePlace({ name, kind, category: 'visit', ...over }));
    expect(v('DHA 5 Gate 1', 'historic')).toBe(false);
    expect(v('Hub Commercial Roundabout', 'park')).toBe(false);
    expect(v('Lakeview Junction', 'park')).toBe(false);
    expect(v('DHA IV: Riverside View South Block', 'attraction')).toBe(false);
    expect(v('Garrison Officers Mess', 'attraction')).toBe(false);
    expect(v('PARK SECTOR-B', 'park')).toBe(false);
    expect(v('Family park', 'park')).toBe(false);
    expect(v('Street 5 Park', 'park')).toBe(false);
    // Real places still count.
    expect(v('Eiffel Tower', 'historic')).toBe(true);
    expect(v('Bahria Town Zoo', 'zoo')).toBe(true);
    expect(v('Rawat Fort', 'attraction', { wikidata: 'Q7296947' })).toBe(true);
    expect(v('Fatima Jinnah Park', 'park')).toBe(true);
    expect(v('Family park', 'park', { ratingCount: 120, ratingAvg: 4.3 })).toBe(true);
    // Office "towers" are not sights.
    expect(v('Saima Trade Tower', 'attraction')).toBe(false);
  });
});

describe('meals stay close', () => {
  const ATTEMPTS = 4;
  const day = (over: Partial<PlanInput> = {}) => input({ startMin: 10 * 60 + 30, transport: 'own_car', kmPerLitre: 12, ...over });

  it('has breakfast at the café down the road, not at a famous place 7 km away', () => {
    const places = [
      eat('Corner Fast Food', 0.9, { kind: 'fast_food', priceBand: 1 }),
      eat('Famous Donuts', 7, { kind: 'cafe', cuisine: 'coffee_shop;donut', priceBand: 2, ratingAvg: 4.8, ratingCount: 900, photoUrl: 'x' }),
      eat('Local Karahi', 1.3, { priceBand: 2 }),
      eat('Dinner Grill', 1.6, { priceBand: 2 }),
      sight('Old Fort', 3, 'historic', { wikidata: 'Q3', free: true }),
    ];
    const plan = planDay(day(), places);
    expect(plan.stops.find((s) => s.slot === 'breakfast')?.place.name).toBe('Corner Fast Food');
    expect(plan.stops.map((s) => s.place.name)).not.toContain('Famous Donuts');
  });

  it('keeps every meal within a short drive of the stop before it', () => {
    for (let i = 0; i < ATTEMPTS; i++) {
      const plan = planDay(day({ people: 1 + i }), town());
      let prev = F7;
      for (const s of plan.stops) {
        const d = haversineM(prev, s.place);
        if (s.slot === 'snack') expect(d).toBeLessThanOrEqual(3000);
        if (s.slot === 'breakfast') expect(d).toBeLessThanOrEqual(5000);
        if (s.slot === 'lunch' || s.slot === 'dinner') expect(d).toBeLessThanOrEqual(8000);
        prev = s.place;
      }
    }
  });

  it('prefers a decent place nearby over a better-rated one across town for lunch', () => {
    const places = [
      eat('Nearby Biryani', 1.0, { priceBand: 1 }),
      eat('Top Rated Steakhouse', 4.5, { priceBand: 2, ratingAvg: 4.9, ratingCount: 2000, photoUrl: 'x' }),
    ];
    const plan = planDay(day({ startMin: 12 * 60, endMin: 15 * 60 + 30 }), places);
    expect(plan.stops.find((s) => s.slot === 'lunch')?.place.name).toBe('Nearby Biryani');
  });

  it('skips a snack rather than driving across town for it', () => {
    const places = [eat('Far Kulfi', 6, { kind: 'ice_cream', priceBand: 1 }), eat('Lunch Place', 0.8, { priceBand: 1 }), eat('Dinner Place', 1.1, { priceBand: 1 })];
    const plan = planDay(day({ startMin: 12 * 60 }), places);
    expect(plan.stops.some((s) => s.slot === 'snack')).toBe(false);
  });

  it("never plans a meal at an officers' mess or staff canteen", () => {
    const places = [eat('New Mess Hall', 0.5, { priceBand: 3 }), eat('Staff Canteen', 0.6, { priceBand: 1 }), eat('Public Diner', 2, { priceBand: 2 })];
    const plan = planDay(day({ startMin: 12 * 60, endMin: 22 * 60 }), places);
    const names = plan.stops.map((s) => s.place.name);
    expect(names).not.toContain('New Mess Hall');
    expect(names).not.toContain('Staff Canteen');
  });

  it('never plans a meal at a wedding or banquet hall', () => {
    const places = [eat('Royal Dynasty Marriage Hall', 0.4, { priceBand: 4 }), eat('Grand Banquet', 0.5, { priceBand: 4 }), eat('Family Restaurant', 1.2, { priceBand: 2 })];
    const plan = planDay(day({ startMin: 12 * 60, endMin: 22 * 60, budget: 100000 }), places);
    expect(plan.stops.map((s) => s.place.name).filter((n) => /hall|banquet/i.test(n))).toEqual([]);
  });

  it('on a tight budget, walks a little further for a cheap lunch rather than pay for a dear one next door', () => {
    const places = [eat('Posh Grill', 0.5, { priceBand: 4 }), eat('Dhaba Lunch', 2.2, { priceBand: 1 }), eat('Dinner Dhaba', 2.4, { priceBand: 1 })];
    const plan = planDay(day({ startMin: 12 * 60, endMin: 22 * 60, budget: 2500, transport: 'walk_bus' }), places);
    expect(plan.stops.find((s) => s.slot === 'lunch')?.place.name).toBe('Dhaba Lunch');
    expect(plan.fits).toBe(true);
  });

  it('chooses good-value places when the budget is modest, even before cutting anything', () => {
    const places = [eat('Fine Dining', 1.0, { priceBand: 4, ratingAvg: 4.4, ratingCount: 30 }), eat('Good Karahi', 1.1, { priceBand: 1, ratingAvg: 4.2, ratingCount: 30 }), eat('Dinner Spot', 1.2, { priceBand: 1 })];
    const plan = planDay(day({ startMin: 12 * 60, endMin: 15 * 60 + 30, budget: 3000 }), places);
    expect(plan.stops.find((s) => s.slot === 'lunch')?.place.name).toBe('Good Karahi');
  });
});

describe('a full day, not an empty afternoon', () => {
  it('fills a long gap with a park or market when the chosen interests have nothing left nearby', () => {
    const places = [
      eat('Lunch Place', 0.5, { priceBand: 1 }),
      eat('Dinner Place', 0.8, { priceBand: 1 }),
      sight('City Museum', 1.0, 'museum', { wikidata: 'Q8', free: true }),
      sight('Lake View Park', 1.5, 'park', { free: true }),
      sight('Old Bazaar', 1.8, 'marketplace'),
    ];
    const plan = planDay(input({ interests: ['food', 'sights'], startMin: 12 * 60, endMin: 21 * 60 }), places);
    const afterLunch = plan.stops.filter((s) => s.slot === 'sight' && s.arrive > 13 * 60);
    expect(afterLunch.length).toBeGreaterThan(0);
    // The museum (the interest picked) still comes first.
    expect(plan.stops.find((s) => s.slot === 'sight')?.place.name).toBe('City Museum');
  });
});

describe('fuel and fares from real road distances', () => {
  const ownCar = (over: Partial<PlanInput> = {}) => input({ transport: 'own_car', kmPerLitre: 12, settings: { ...S, petrolPerLitre: 338 }, ...over });

  it('works out fuel from the road kilometres, the fuel average and the petrol price', () => {
    const leg = legFor(5000, 'own_car', 1, { ...S, petrolPerLitre: 338 }, 12, { km: 9, minutes: 14 });
    expect(leg).toMatchObject({ roadKm: 9, measured: true, minutes: 14 });
    expect(leg.cost).toBe(Math.round(((9 / 12) * 338) / 10) * 10);
    // Without a measured road it estimates from the straight line.
    const est = legFor(5000, 'own_car', 1, { ...S, petrolPerLitre: 338 }, 12, null, 1.8);
    expect(est).toMatchObject({ roadKm: 9, measured: false });
  });

  it('re-costs the whole day with measured legs: fuel = road km ÷ km per litre × petrol price', () => {
    const inp = ownCar();
    const plan = planDay(inp, town());
    const points = tripPoints(inp, plan);
    expect(points.length).toBe(plan.stops.length + 2);
    const roads = points.slice(1).map(() => ({ km: 4.2, minutes: 11 }));
    const real = applyRoads(inp, plan, roads);
    expect(real.measured).toBe(true);
    expect(real.fuel).toEqual({ kmPerLitre: 12, petrolPerLitre: 338 });
    const driven = [...real.stops.map((s) => s.legIn), real.legHome!].filter((l) => l.mode !== 'walk');
    expect(real.roadKm).toBeCloseTo(driven.length * 4.2, 5);
    for (const l of driven) expect(l.cost).toBe(Math.round(((4.2 / 12) * 338) / 10) * 10);
    expect(real.breakdown.transport).toBe(driven.reduce((a, l) => a + l.cost, 0));
    expect(real.total).toBe(real.subtotal + real.buffer);
    // Same stops, same food: only travel changes.
    expect(real.stops.map((s) => s.place.id)).toEqual(plan.stops.map((s) => s.place.id));
    expect(real.breakdown.food).toBe(plan.breakdown.food);
  });

  it('marks the plan as estimated when a leg could not be measured', () => {
    const inp = ownCar();
    const plan = planDay(inp, town());
    const roads = tripPoints(inp, plan).slice(1).map((_, i) => (i === 0 ? null : { km: 3, minutes: 9 }));
    const mixed = applyRoads(inp, plan, roads);
    const firstDriven = [...mixed.stops.map((s) => s.legIn), mixed.legHome!].find((l) => l.mode !== 'walk');
    if (firstDriven && !firstDriven.measured) expect(mixed.measured).toBe(false);
  });

  it('learns how winding the roads are, within sane limits', () => {
    const a = { lat: 33.5, lng: 73.1 };
    const b = { lat: 33.5, lng: 73.1 + 5 * 0.0108 }; // about 5 km east
    const plan = { stops: [] } as any;
    expect(learnRoadFactor(plan, [{ km: 9, minutes: 12 }, { km: 9, minutes: 12 }], [a, b, a])).toBeCloseTo(1.8, 1);
    expect(learnRoadFactor(plan, [{ km: 50, minutes: 12 }, { km: 50, minutes: 12 }], [a, b, a])).toBe(2.2);
    expect(learnRoadFactor(plan, [{ km: 5, minutes: 12 }, { km: 5, minutes: 12 }], [a, b, a])).toBe(1.15);
    expect(learnRoadFactor(plan, [null, null], [a, b, a])).toBeNull();
  });

  it('keeps old saved plans readable (no road figures saved with them)', () => {
    const inp = ownCar();
    const plan = planDay(inp, town());
    const old = { ...plan } as any;
    delete old.roadKm;
    delete old.measured;
    delete old.fuel;
    const swapped = swapStop(inp, old, 0);
    expect(swapped.total).toBe(swapped.subtotal + swapped.buffer);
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

  it('fills sights from the interests picked first; other kinds only once those run out', () => {
    const nature = ['park', 'garden', 'viewpoint', 'beach', 'zoo'];
    const plan = planDay(input({ interests: ['nature'] }), town());
    const kinds = plan.stops.filter((x) => x.slot === 'sight').map((s) => s.place.kind);
    expect(nature).toContain(kinds[0]);
    const firstOther = kinds.findIndex((k) => !nature.includes(k));
    if (firstOther >= 0) expect(kinds.slice(firstOther).some((k) => nature.includes(k))).toBe(false);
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

describe('what each cost on the card is made of', () => {
  const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);

  it.each(['own_car', 'own_bike', 'rickshaw', 'ride', 'walk_bus'] as const)('with %s, every list adds up exactly to its total', (transport) => {
    const inp = input({ transport, people: 3, kmPerLitre: 12 });
    const plan = applyRoads(inp, planDay(inp, town()), Array.from({ length: 12 }, (_, i) => ({ km: 2 + i * 0.7, minutes: 9 })));
    const items = costItems(plan, inp.people);
    expect(sum(items.food)).toBe(plan.breakdown.food);
    expect(sum(items.tickets)).toBe(plan.breakdown.tickets);
    expect(sum(items.transport)).toBe(plan.breakdown.transport);
    expect(sum(items.parking)).toBe(plan.breakdown.parking);
  });

  it('lists each meal with what was spent: the price per person times the group', () => {
    const inp = input({ people: 2 });
    const plan = planDay(inp, town());
    const food = costItems(plan, 2).food;
    const meals = plan.stops.filter((s) => s.slot !== 'sight');
    expect(food.map((f) => plan.stops[f.stop!].place.name)).toEqual(meals.map((m) => m.place.name));
    for (const f of food) expect(f.amount).toBe(f.perPerson! * 2);
  });

  it('lists each drive, including the one back to the start, and never a free walk', () => {
    const inp = input({ transport: 'own_car', kmPerLitre: 10 });
    const plan = planDay(inp, town());
    const legs = costItems(plan, 1).transport;
    expect(legs.every((l) => l.leg && l.leg.mode !== 'walk' && l.amount > 0)).toBe(true);
    expect(legs.filter((l) => l.stop === null).length).toBe(plan.legHome!.mode === 'walk' ? 0 : 1);
    // A day that ends far from the start drives back, and that drive is listed last.
    const far = input({ transport: 'own_car', kmPerLitre: 10, start: east(-6) });
    const farPlan = planDay(far, town());
    const farLegs = costItems(farPlan, 1).transport;
    expect(farLegs[farLegs.length - 1].stop).toBeNull();
    expect(farLegs[farLegs.length - 1].leg).toBe(farPlan.legHome);
  });
});

describe('a day that runs past midnight', () => {
  it('plans the evening, but starts no sightseeing after 10:30 pm, even at places open all night', () => {
    const nightOwls = [
      ...town(),
      sight('Night Park', 0.9, 'park', { free: true, openingHours: '24/7' }),
      sight('Late Viewpoint', 1.4, 'viewpoint', { free: true, openingHours: '24/7' }),
      sight('All-night Beach', 1.8, 'beach', { free: true }),
    ];
    const inp = input({ startMin: 18 * 60, endMin: 25 * 60 + 30 }); // 6:00 pm to 1:30 am
    const plan = planDay(inp, nightOwls);
    expect(plan.stops.length).toBeGreaterThan(1);
    expect(plan.stops.some((x) => x.slot === 'dinner')).toBe(true);
    for (const x of plan.stops.filter((y) => y.slot === 'sight')) expect(x.arrive).toBeLessThanOrEqual(LATEST_SIGHT_START);
    for (const x of plan.stops) expect(x.leave).toBeLessThanOrEqual(inp.endMin);
    expect(plan.legHome).not.toBeNull();
  });

  it("uses the plan day's own evening opening hours", () => {
    // Open Saturday evenings till 2 am; the plan is for Saturday.
    const club = sight('Late Show', 0.8, 'attraction', { openingHours: 'Sa 20:00-02:00', ticket: 300, wikidata: 'Q9' } as Partial<Place>);
    const plan = planDay(input({ startMin: 20 * 60, endMin: 25 * 60, interests: ['sights'] }), [...town(), club]);
    expect(plan.stops.map((x) => x.place.name)).toContain('Late Show');
  });
});
