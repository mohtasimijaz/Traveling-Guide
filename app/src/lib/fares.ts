import { estimateMinutes } from './geo';

/** Prices the admin can change from the website (app_settings "planner"), in rupees. */
export interface PlannerSettings {
  petrolPerLitre: number;
  rickshawBase: number;
  rickshawPerKm: number;
  rideCarBase: number;
  rideCarPerKm: number;
  rideBikeBase: number;
  rideBikePerKm: number;
  /** One public bus/metro ticket per person. */
  busFare: number;
  /** Parking per stop when people bring their own car. */
  parking: number;
}

export const DEFAULT_PLANNER_SETTINGS: PlannerSettings = {
  petrolPerLitre: 265,
  rickshawBase: 100,
  rickshawPerKm: 45,
  rideCarBase: 150,
  rideCarPerKm: 60,
  rideBikeBase: 60,
  rideBikePerKm: 25,
  busFare: 50,
  parking: 50,
};

// Database key → field, with the range a sane value must fall in (anything else uses the default).
const FIELDS: [keyof PlannerSettings, string, number, number][] = [
  ['petrolPerLitre', 'petrol_per_litre', 50, 2000],
  ['rickshawBase', 'rickshaw_base', 0, 2000],
  ['rickshawPerKm', 'rickshaw_per_km', 1, 500],
  ['rideCarBase', 'ride_car_base', 0, 3000],
  ['rideCarPerKm', 'ride_car_per_km', 1, 800],
  ['rideBikeBase', 'ride_bike_base', 0, 1000],
  ['rideBikePerKm', 'ride_bike_per_km', 1, 300],
  ['busFare', 'bus_fare', 0, 1000],
  ['parking', 'parking', 0, 2000],
];

/** Reads the admin's settings row, keeping defaults for anything missing or out of range. */
export function parsePlannerSettings(raw: unknown): PlannerSettings {
  const out = { ...DEFAULT_PLANNER_SETTINGS };
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const [field, key, min, max] of FIELDS) {
    const v = typeof obj[key] === 'string' ? Number(obj[key]) : obj[key];
    if (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max) out[field] = v;
  }
  return out;
}

/** The form's settings back into the database row shape. */
export function plannerSettingsToRow(s: PlannerSettings): Record<string, number> {
  return Object.fromEntries(FIELDS.map(([field, key]) => [key, s[field]]));
}

export type Transport = 'ride' | 'rickshaw' | 'bike_ride' | 'own_car' | 'own_bike' | 'walk_bus';

export const TRANSPORTS: Transport[] = ['ride', 'rickshaw', 'bike_ride', 'own_car', 'own_bike', 'walk_bus'];

/** People one vehicle carries (a bike taxi takes one passenger; your own bike, rider + one). */
export const CAPACITY: Record<Transport, number> = {
  ride: 4,
  rickshaw: 3,
  bike_ride: 1,
  own_car: 4,
  own_bike: 2,
  walk_bus: Infinity,
};

/** Typical fuel use when the user doesn't say: a small car and a 70 cc bike. */
export const DEFAULT_KM_PER_LITRE: Record<'own_car' | 'own_bike', number> = { own_car: 12, own_bike: 40 };

export const isOwnVehicle = (t: Transport): t is 'own_car' | 'own_bike' => t === 'own_car' || t === 'own_bike';

/**
 * Roads wind; this turns straight-line distance into an on-road estimate until the real road
 * distance has been measured (gated housing societies often make trips 1.5-2x the straight line).
 */
export const ROAD_FACTOR = 1.35;

/** A leg measured along the real roads by the routing server. */
export interface RoadLeg {
  km: number;
  /** Driving time, traffic included. */
  minutes: number;
}
/** Up to this far people walk, whatever transport they chose. */
export const WALK_MAX_M = 900;

export function vehiclesNeeded(transport: Transport, people: number): number {
  const cap = CAPACITY[transport];
  return Number.isFinite(cap) ? Math.max(1, Math.ceil(Math.max(1, people) / cap)) : 0;
}

/** Fuel cost in rupees for a road distance: km ÷ km per litre × petrol price. */
export function fuelCost(roadKm: number, kmPerLitre: number, petrolPerLitre: number): number {
  if (!(roadKm > 0) || !(kmPerLitre > 0)) return 0;
  return (roadKm / kmPerLitre) * petrolPerLitre;
}

export interface Leg {
  /** Straight-line metres between the two points. */
  distanceM: number;
  /** Kilometres on the road: measured when `measured`, otherwise estimated from the straight line. */
  roadKm: number;
  measured: boolean;
  minutes: number;
  /** How this leg is actually travelled: short hops are walked. */
  mode: Transport | 'walk';
  /** Total for the whole group, rounded to Rs 10. */
  cost: number;
  vehicles: number;
}

const round10 = (n: number) => Math.round(n / 10) * 10;

/**
 * Cost and time of one leg for the whole group. With `road` (measured along the real roads) fares and
 * fuel use the real kilometres; without it, the straight line times `roadFactor`.
 */
export function legFor(
  distanceM: number,
  transport: Transport,
  people: number,
  s: PlannerSettings,
  kmPerLitre?: number,
  road?: RoadLeg | null,
  roadFactor: number = ROAD_FACTOR
): Leg {
  const measured = !!road && Number.isFinite(road.km) && road.km >= 0;
  const roadKm = measured ? road!.km : Math.max(0, distanceM / 1000) * roadFactor;
  if (distanceM <= WALK_MAX_M) {
    return { distanceM, roadKm, measured, minutes: estimateMinutes(distanceM, 'walk'), mode: 'walk', cost: 0, vehicles: 0 };
  }
  const n = Math.max(1, Math.floor(people));
  const vehicles = vehiclesNeeded(transport, n);
  let cost: number;
  let minutes = measured && Number.isFinite(road!.minutes) && road!.minutes > 0 ? Math.round(road!.minutes) : estimateMinutes(distanceM, 'drive');
  switch (transport) {
    case 'ride':
      cost = vehicles * (s.rideCarBase + s.rideCarPerKm * roadKm);
      break;
    case 'rickshaw':
      cost = vehicles * (s.rickshawBase + s.rickshawPerKm * roadKm);
      break;
    case 'bike_ride':
      cost = vehicles * (s.rideBikeBase + s.rideBikePerKm * roadKm);
      break;
    case 'own_car':
    case 'own_bike':
      cost = vehicles * fuelCost(roadKm, kmPerLitre ?? DEFAULT_KM_PER_LITRE[transport], s.petrolPerLitre);
      break;
    case 'walk_bus':
      // Up to ~2 km people walk; beyond that a bus or metro ticket each, plus some waiting.
      if (distanceM <= 2000) return { distanceM, roadKm, measured, minutes: estimateMinutes(distanceM, 'walk'), mode: 'walk', cost: 0, vehicles: 0 };
      cost = n * s.busFare;
      minutes = Math.round(minutes * 1.5) + 10;
      break;
  }
  return { distanceM, roadKm, measured, minutes, mode: transport, cost: round10(cost), vehicles };
}

/** Warns when the group doesn't fit in one vehicle. */
export function capacityWarning(transport: Transport, people: number): { vehicles: number; capacity: number } | null {
  const vehicles = vehiclesNeeded(transport, people);
  return vehicles > 1 ? { vehicles, capacity: CAPACITY[transport] } : null;
}
