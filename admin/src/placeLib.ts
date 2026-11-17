// Helpers for the admin place editor. Opening hours, URLs and phone numbers go through the same
// code as the app (app/src/lib) so what the admin saves is exactly what the app can read.
import { parseOpeningHours } from '../../app/src/lib/openingHours';
import { cleanPhone, safeUrl } from '../../app/src/lib/osm';
import { cityFor, cityName, defaultArea, getCatalog } from '../../app/src/lib/regions';
import type { CityId } from '../../app/src/lib/types';

export type { CityId };

// Cities come from the database's cities list (loaded at sign-in, see App.tsx), so a city added
// with the import script appears here too.

/** [id, name] for every listed city, in list order. */
export const cityOptions = (): [CityId, string][] => getCatalog().cities.map((c) => [c.id, c.name]);

/** A city's name; unlisted ids are shown readably. */
export const cityLabel = (id: CityId) => cityName(id, 'en');

/** [id, name, where the map opens] for every listed region. */
export const regionStarts = () => getCatalog().regions.map((r) => { const a = defaultArea(r.id); return { id: r.id, name: r.name, center: { lat: a.lat, lng: a.lng } }; });

export type Category = 'eat' | 'stay' | 'visit' | 'need';

export const CATEGORY_LABELS: Record<Category, string> = { eat: 'Eat', stay: 'Stay', visit: 'Visit', need: 'Essentials' };

/** The place types the app understands for each category (they pick the icon and price rules). */
export const KINDS: Record<Category, [string, string][]> = {
  eat: [
    ['restaurant', 'Restaurant'],
    ['fast_food', 'Fast food'],
    ['cafe', 'Café / chai'],
    ['food_court', 'Food court / food street'],
    ['ice_cream', 'Ice cream / desserts'],
  ],
  stay: [
    ['hotel', 'Hotel'],
    ['guest_house', 'Guest house'],
    ['hostel', 'Hostel'],
  ],
  visit: [
    ['attraction', 'Attraction'],
    ['historic', 'Heritage / monument'],
    ['museum', 'Museum'],
    ['park', 'Park'],
    ['beach', 'Beach'],
    ['mall', 'Mall'],
    ['marketplace', 'Market / bazaar'],
  ],
  need: [
    ['atm', 'ATM'],
    ['bank', 'Bank'],
    ['pharmacy', 'Pharmacy'],
    ['hospital', 'Hospital'],
    ['clinic', 'Clinic'],
    ['fuel', 'Petrol pump'],
    ['place_of_worship', 'Mosque / place of worship'],
    ['mobile_shop', 'Mobile / SIM shop'],
    ['police', 'Police'],
    ['bus_station', 'Bus station'],
  ],
};

export interface LatLng {
  lat: number;
  lng: number;
}

/** Anywhere in Pakistan (the same box the database checks for suggested places). */
export const inPakistan = (p: LatLng) => p.lat >= 23.5 && p.lat <= 37.2 && p.lng >= 60.8 && p.lng <= 77.9;

/**
 * Reads a location typed or pasted by the admin: "24.86, 67.03", "24.86 67.03", or a Google Maps
 * link (…/@24.86,67.03,17z, …?q=24.86,67.03, …!3d24.86!4d67.03). Returns null if none is found.
 */
export function parseCoordinates(text: string): LatLng | null {
  const t = text.trim();
  if (!t) return null;
  const num = '(-?\\d{1,3}\\.\\d+)';
  const patterns = [
    new RegExp(`!3d${num}!4d${num}`),
    new RegExp(`@${num},${num}`),
    new RegExp(`[?&](?:q|query|ll|destination)=${num},${num}`),
    new RegExp(`^${num}\\s*[,\\s]\\s*${num}$`),
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (m) {
      const p = { lat: Number(m[1]), lng: Number(m[2]) };
      if (Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180) return p;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Opening hours: a simple weekly editor ⇄ the OpenStreetMap opening_hours format
// ---------------------------------------------------------------------------

export const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export interface DayHours {
  closed: boolean;
  /** "HH:MM", 24-hour. close may be earlier than open (past midnight) or "24:00". */
  open: string;
  close: string;
}

export const defaultWeek = (): DayHours[] => DAYS.map(() => ({ closed: false, open: '12:00', close: '23:00' }));

const pad = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dayKey = (d: DayHours) => (d.closed ? 'off' : `${d.open}-${d.close}`);

/** Turns the editor's week into an opening_hours string, grouping identical neighbouring days. */
export function weekToOsm(week: DayHours[]): string {
  if (week.every((d) => !d.closed && d.open === '00:00' && (d.close === '24:00' || d.close === '00:00'))) return '24/7';
  const keys = week.map(dayKey);
  if (keys.every((k) => k === keys[0])) return keys[0] === 'off' ? 'Mo-Su off' : `Mo-Su ${keys[0]}`;
  const rules: string[] = [];
  let start = 0;
  for (let i = 1; i <= 7; i++) {
    if (i === 7 || keys[i] !== keys[start]) {
      const span = i - 1 === start ? DAYS[start] : `${DAYS[start]}-${DAYS[i - 1]}`;
      rules.push(`${span} ${keys[start]}`);
      start = i;
    }
  }
  return rules.join('; ');
}

/**
 * Loads an existing opening_hours string into the editor. Returns null when the hours can't be
 * shown as one opening per day (split shifts, unknown formats); the editor then offers raw text.
 */
export function osmToWeek(raw: string | null | undefined): DayHours[] | null {
  const parsed = parseOpeningHours(raw);
  if (!parsed) return null;
  if (parsed.some((d) => d.length > 1)) return null;
  return parsed.map((d) => (d.length ? { closed: false, open: pad(d[0][0]), close: d[0][1] === 1440 ? '24:00' : pad(d[0][1] % 1440) } : { closed: true, open: '12:00', close: '23:00' }));
}

export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(s);

// ---------------------------------------------------------------------------
// The place form
// ---------------------------------------------------------------------------

export interface PlaceDraft {
  name: string;
  category: Category;
  kind: string;
  lat: number | null;
  lng: number | null;
  address: string;
  area: string;
  /** '' = work it out from the location (official boundary + area name). */
  city: '' | CityId;
  phone: string;
  website: string;
  hoursMode: 'unknown' | 'week' | 'raw';
  week: DayHours[];
  hoursRaw: string;
  priceMin: string;
  priceMax: string;
  priceBand: string;
  free: boolean;
  tips: string;
  hidden: boolean;
}

export const emptyDraft = (): PlaceDraft => ({
  name: '',
  category: 'eat',
  kind: 'restaurant',
  lat: null,
  lng: null,
  address: '',
  area: '',
  city: '',
  phone: '',
  website: '',
  hoursMode: 'unknown',
  week: defaultWeek(),
  hoursRaw: '',
  priceMin: '',
  priceMax: '',
  priceBand: '',
  free: false,
  tips: '',
  hidden: false,
});

const clean = (s: string) => s.replace(/[,\s]/g, '').replace(/^rs\.?/i, '');

export interface PlaceRowOut {
  name: string;
  category: Category;
  kind: string;
  lat: number;
  lng: number;
  address: string | null;
  area: string | null;
  city: CityId | null;
  /** True when the admin picked the city, so the importer keeps it. */
  city_locked: boolean;
  city_review: boolean;
  phone: string | null;
  website: string | null;
  opening_hours: string | null;
  price_min: number | null;
  price_max: number | null;
  price_band: number | null;
  price_status: 'confirmed' | 'unknown';
  price_locked: boolean;
  free: boolean;
  tips: string | null;
  is_hidden: boolean;
}

/** Validates the form and builds the database row. Errors are keyed by field. */
export function buildPlaceRow(d: PlaceDraft): { row?: PlaceRowOut; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const name = d.name.trim();
  if (name.length < 2 || name.length > 120) errors.name = 'Enter a name (2–120 characters)';
  if (!KINDS[d.category]?.some(([k]) => k === d.kind)) errors.kind = 'Pick a type';
  if (d.lat == null || d.lng == null) errors.location = 'Set the location: click the map or paste coordinates';
  else if (!inPakistan({ lat: d.lat, lng: d.lng })) errors.location = 'The location must be in Pakistan';

  let phone: string | null = null;
  if (d.phone.trim()) {
    phone = cleanPhone(d.phone) ?? null;
    if (!phone) errors.phone = 'Enter a valid phone number, e.g. 021 3456 7890';
  }
  let website: string | null = null;
  if (d.website.trim()) {
    website = safeUrl(d.website) ?? null;
    if (!website) errors.website = 'Enter a website like example.com';
  }

  let opening: string | null = null;
  if (d.hoursMode === 'week') {
    const bad = d.week.findIndex((x) => !x.closed && (!isTime(x.open) || !isTime(x.close) || x.open === x.close));
    if (bad >= 0) errors.hours = `Check the times for ${DAY_NAMES[bad]}`;
    else opening = weekToOsm(d.week);
  } else if (d.hoursMode === 'raw' && d.hoursRaw.trim()) {
    if (!parseOpeningHours(d.hoursRaw.trim())) errors.hours = 'The app cannot read these hours. Use the weekly editor or a format like "Mo-Su 12:00-23:00"';
    else opening = d.hoursRaw.trim();
  }

  let priceMin: number | null = null;
  let priceMax: number | null = null;
  if (d.priceMin.trim() || d.priceMax.trim()) {
    const a = Number(clean(d.priceMin || d.priceMax));
    const b = Number(clean(d.priceMax || d.priceMin));
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) errors.price = 'Use whole rupees';
    else if (b < a) errors.price = 'Maximum must be at least the minimum';
    else {
      priceMin = a;
      priceMax = b;
    }
  }
  const band = d.priceBand ? Number(d.priceBand) : null;
  if (band !== null && !(band >= 1 && band <= 4)) errors.price = 'Pick a budget band';
  if (d.tips.length > 500) errors.tips = 'Keep tips under 500 characters';

  if (Object.keys(errors).length) return { errors };
  const hasPrice = priceMin !== null || band !== null || d.free;
  const auto = cityFor({ lat: d.lat!, lng: d.lng! }, d.area.trim() || undefined);
  return {
    errors,
    row: {
      name,
      category: d.category,
      kind: d.kind,
      lat: Number(d.lat!.toFixed(7)),
      lng: Number(d.lng!.toFixed(7)),
      address: d.address.trim() || null,
      area: d.area.trim() || null,
      city: d.city || auto.city || null,
      city_locked: !!d.city,
      city_review: d.city ? false : auto.review,
      phone,
      website,
      opening_hours: opening,
      price_min: priceMin,
      price_max: priceMax,
      price_band: band,
      price_status: hasPrice ? 'confirmed' : 'unknown',
      price_locked: hasPrice,
      free: d.free,
      tips: d.tips.trim() || null,
      is_hidden: d.hidden,
    },
  };
}

export interface DbPlace {
  id: string;
  name: string;
  category: Category;
  kind: string;
  lat: number;
  lng: number;
  address: string | null;
  area: string | null;
  city: CityId | null;
  city_locked: boolean;
  city_review: boolean;
  phone: string | null;
  website: string | null;
  opening_hours: string | null;
  price_min: number | null;
  price_max: number | null;
  price_band: number | null;
  price_status: string;
  price_locked: boolean;
  free: boolean;
  tips: string | null;
  is_hidden: boolean;
  photo_url: string | null;
  rating_avg: string | null;
  rating_count: number;
  source: string;
}

/** Fills the form from an existing place. */
export function draftFromPlace(p: DbPlace): PlaceDraft {
  const week = osmToWeek(p.opening_hours);
  const kindKnown = KINDS[p.category]?.some(([k]) => k === p.kind);
  return {
    name: p.name,
    category: p.category,
    kind: kindKnown ? p.kind : KINDS[p.category][0][0],
    lat: p.lat,
    lng: p.lng,
    address: p.address ?? '',
    area: p.area ?? '',
    city: p.city_locked && p.city ? p.city : '',
    phone: p.phone ?? '',
    website: p.website ?? '',
    hoursMode: !p.opening_hours ? 'unknown' : week ? 'week' : 'raw',
    week: week ?? defaultWeek(),
    hoursRaw: p.opening_hours ?? '',
    priceMin: p.price_min?.toString() ?? '',
    priceMax: p.price_max?.toString() ?? '',
    priceBand: p.price_band?.toString() ?? '',
    free: p.free,
    tips: p.tips ?? '',
    hidden: p.is_hidden,
  };
}

/**
 * Only the fields that changed, so editing tips doesn't silently lock an OpenStreetMap estimate
 * as "confirmed". Price fields count as changed only if the admin touched them.
 */
export function changedFields(before: DbPlace, row: PlaceRowOut): Partial<PlaceRowOut> {
  const out: Partial<PlaceRowOut> = {};
  const keys = Object.keys(row) as (keyof PlaceRowOut)[];
  const priceKeys = new Set<keyof PlaceRowOut>(['price_min', 'price_max', 'price_band', 'free', 'price_status', 'price_locked']);
  const priceTouched = row.price_min !== before.price_min || row.price_max !== before.price_max || row.price_band !== before.price_band || row.free !== before.free;
  for (const k of keys) {
    if (priceKeys.has(k)) continue;
    if ((row[k] ?? null) !== ((before as unknown as Record<string, unknown>)[k] ?? null)) (out as Record<string, unknown>)[k] = row[k];
  }
  if (priceTouched) {
    out.price_min = row.price_min;
    out.price_max = row.price_max;
    out.price_band = row.price_band;
    out.free = row.free;
    out.price_status = row.price_status;
    out.price_locked = row.price_locked;
  }
  return out;
}

/** Shrinks a photo to at most `maxWidth` px wide, as JPEG, before upload (~200 KB). Browser only. */
export async function resizeImage(file: File, maxWidth = 1280, quality = 0.78): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process the image'))), 'image/jpeg', quality));
}
