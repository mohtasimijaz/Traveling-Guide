import type { Category, Place, PriceBand, PriceStatus } from './types';

/** Band limits in PKR. Food is per person, stays are per night. */
const BAND_LIMITS: Record<'eat' | 'stay', [number, number | null][]> = {
  eat: [
    [0, 1000],
    [1000, 2500],
    [2500, 5000],
    [5000, null],
  ],
  stay: [
    [0, 6000],
    [6000, 15000],
    [15000, 30000],
    [30000, null],
  ],
};

export const BANDS: PriceBand[] = [1, 2, 3, 4];

export function hasPrices(category: Category): category is 'eat' | 'stay' {
  return category === 'eat' || category === 'stay';
}

export function bandRange(band: PriceBand, category: Category): [number, number | null] {
  return BAND_LIMITS[category === 'stay' ? 'stay' : 'eat'][band - 1];
}

export function bandFromAmount(amount: number, category: Category): PriceBand {
  const limits = BAND_LIMITS[category === 'stay' ? 'stay' : 'eat'];
  for (let i = 0; i < limits.length; i++) {
    const max = limits[i][1];
    if (max === null || amount < max) return (i + 1) as PriceBand;
  }
  return 4;
}

/** "1,250" style grouping without relying on Intl (not complete on every JS engine). */
export function groupDigits(n: number): string {
  const s = String(Math.round(Math.abs(n)));
  const grouped = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 ? `-${grouped}` : grouped;
}

export const formatRs = (n: number) => `Rs ${groupDigits(n)}`;

/** "Under Rs 1,000" / "Rs 1,000 سے کم". Rupee amounts stay in digits, which read the same in Urdu. */
export function bandLabel(band: PriceBand, category: Category = 'eat', lang: 'en' | 'ur' = 'en'): string {
  const [min, max] = bandRange(band, category);
  if (min === 0 && max !== null) return lang === 'ur' ? `Rs ${groupDigits(max)} سے کم` : `Under ${formatRs(max)}`;
  if (max === null) return `${formatRs(min)}+`;
  return `${formatRs(min)}–${groupDigits(max)}`;
}

/** Short label for chips and map pins, e.g. "Rs 900", "Under 1k", "Free". */
export function shortPriceLabel(p: Pick<Place, 'free' | 'priceMin' | 'priceMax' | 'priceBand' | 'category'>): string | null {
  if (p.free) return 'Free';
  if (p.priceMin != null && p.priceMax != null) return formatRs(Math.round((p.priceMin + p.priceMax) / 2 / 50) * 50);
  if (p.priceBand) {
    const [min, max] = bandRange(p.priceBand, p.category);
    const k = (n: number) => (n >= 1000 ? `${n % 1000 === 0 ? n / 1000 : (n / 1000).toFixed(1)}k` : String(n));
    if (min === 0 && max !== null) return `Under ${k(max)}`;
    if (max === null) return `${k(min)}+`;
    return `${k(min)}–${k(max)}`;
  }
  return null;
}

/** Full label for badges, or null when there is nothing to show. */
export function priceLabel(p: Pick<Place, 'free' | 'priceMin' | 'priceMax' | 'priceBand' | 'category'>, lang: 'en' | 'ur' = 'en'): string | null {
  const suffix = p.category === 'stay' ? (lang === 'ur' ? ' / رات' : ' / night') : '';
  if (p.free) return lang === 'ur' ? 'داخلہ مفت' : 'Free entry';
  if (p.priceMin != null && p.priceMax != null) {
    const range = p.priceMin === p.priceMax ? formatRs(p.priceMin) : `${formatRs(p.priceMin)}–${groupDigits(p.priceMax)}`;
    return range + suffix;
  }
  if (p.priceBand) return bandLabel(p.priceBand, p.category, lang) + suffix;
  return null;
}

/**
 * Karachi chains with a typical spend per person. Used to estimate prices for every branch.
 * Matched against the OSM brand tag or the place name. Estimates only; users correct them.
 */
const CHAIN_BANDS: [RegExp, PriceBand][] = [
  [/student biryani/, 1],
  [/savou?r foods?/, 1],
  [/dunkin/, 1],
  [/kfc|kentucky/, 2],
  [/mcdonald/, 2],
  [/pizza hut/, 2],
  [/domino/, 2],
  [/hardee/, 2],
  [/burger king/, 2],
  [/subway/, 2],
  [/kababjees/, 2],
  [/optp/, 2],
  [/broadway pizza/, 2],
  [/howdy/, 2],
  [/johnny ?(&|and) ?jugnu/, 2],
  [/tim horton/, 2],
  [/gloria jean/, 2],
  [/espresso/, 2],
  [/butlers/, 2],
  [/ginsoy/, 3],
  [/xander/, 3],
  [/bbq tonight/, 3],
  [/kolachi/, 4],
  [/cafe flo|café flo/, 4],
];

const CHEAP_CUISINES = ['pakistani', 'biryani', 'nihari', 'regional', 'tea', 'indian', 'kebab', 'paratha', 'haleem', 'street_food'];
const PRICEY_CUISINES = ['italian', 'steak_house', 'steak', 'japanese', 'sushi', 'french', 'thai', 'seafood', 'mediterranean', 'fine_dining'];
const CHEAP_NAME = /\b(dhaba|chai|tea|hotel|biryani|paratha|naan|halwa|puri|bun kabab|chaat|haleem|nihari|tikka|degi)\b/;
const PRICEY_NAME = /\b(grill|steak|lounge|bistro|fine dining|brasserie|sushi|rooftop)\b/;
/** Areas where the same type of place usually costs more. */
const PRICEY_AREAS = ['dha', 'clifton', 'boat basin', 'sea view', 'bahria town karachi', 'zamzama', 'khayaban', 'f-6', 'f-7', 'e-7', 'blue area', 'kohsar', 'centaurus', 'bahria'];

export interface EstimateInput {
  category: Category;
  kind: string;
  name?: string;
  brand?: string;
  cuisine?: string;
  area?: string;
  tags?: Record<string, string | undefined>;
}

export interface Estimate {
  priceBand?: PriceBand;
  priceStatus: PriceStatus;
  free?: boolean;
}

const norm = (s?: string) => (s ?? '').toLowerCase();

export function estimatePrice(input: EstimateInput): Estimate {
  const tags = input.tags ?? {};
  const name = norm(input.name);
  const brand = norm(input.brand);

  if (input.category === 'need') return { priceStatus: 'unknown' };

  if (input.category === 'visit') {
    const fee = norm(tags.fee);
    if (fee === 'no' || ['park', 'beach', 'viewpoint', 'place_of_worship', 'mall', 'marketplace', 'garden'].includes(input.kind)) {
      return { priceStatus: 'estimated', free: true };
    }
    if (fee === 'yes' || ['museum', 'zoo', 'theme_park', 'gallery', 'aquarium'].includes(input.kind)) {
      return { priceStatus: 'estimated', priceBand: 1 };
    }
    return { priceStatus: 'unknown' };
  }

  if (input.category === 'stay') {
    const stars = parseInt(tags.stars ?? '', 10);
    let band: PriceBand = 2;
    if (input.kind === 'hostel' || input.kind === 'motel') band = 1;
    else if (stars >= 5) band = 4;
    else if (stars === 4) band = 3;
    else if (stars > 0 && stars <= 2) band = 1;
    return { priceStatus: 'estimated', priceBand: band };
  }

  // Food
  for (const [re, band] of CHAIN_BANDS) {
    if (re.test(brand) || re.test(name)) return { priceStatus: 'estimated', priceBand: band };
  }
  const cuisines = norm(input.cuisine).split(/[;,]\s*/).filter(Boolean);
  let band: PriceBand;
  if (['fast_food', 'food_court', 'ice_cream'].includes(input.kind)) band = 1;
  else if (input.kind === 'cafe') band = 2;
  else if (cuisines.some((c) => PRICEY_CUISINES.includes(c)) || PRICEY_NAME.test(name)) band = 3;
  else if (cuisines.some((c) => CHEAP_CUISINES.includes(c)) || CHEAP_NAME.test(name)) band = 1;
  else band = 2;

  const area = norm(input.area);
  if (area && PRICEY_AREAS.some((a) => area.includes(a)) && band < 4) band = (band + 1) as PriceBand;
  return { priceStatus: 'estimated', priceBand: band };
}

/** Round to the nearest Rs 50 so ranges read naturally. */
const round50 = (n: number) => Math.round(n / 50) * 50;

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface ReportSummary {
  count: number;
  median: number | null;
  agreeing: number;
  min: number | null;
  max: number | null;
  confirmed: boolean;
}

/** Number of agreeing user reports needed before a price shows as confirmed. */
export const CONFIRMATIONS_NEEDED = 3;
/** Reports within this fraction of the median count as agreeing. */
export const AGREEMENT_TOLERANCE = 0.35;

/**
 * Turns user price reports into a confirmed range. Mirrors recompute_place_price() in the
 * database so the app can preview the result before the server confirms it.
 */
export function summarizeReports(amounts: number[]): ReportSummary {
  const valid = amounts.filter((a) => Number.isFinite(a) && a > 0 && a <= 1_000_000).sort((a, b) => a - b);
  if (!valid.length) return { count: 0, median: null, agreeing: 0, min: null, max: null, confirmed: false };
  const median = quantile(valid, 0.5);
  const agreeingValues = valid.filter((a) => Math.abs(a - median) <= median * AGREEMENT_TOLERANCE);
  const confirmed = agreeingValues.length >= CONFIRMATIONS_NEEDED;
  return {
    count: valid.length,
    median,
    agreeing: agreeingValues.length,
    min: confirmed ? round50(quantile(agreeingValues, 0.25)) : null,
    max: confirmed ? round50(quantile(agreeingValues, 0.75)) : null,
    confirmed,
  };
}

/** Validates a price typed by a user. Returns an error key or null. */
export function validateReportedAmount(raw: string): { amount?: number; error?: 'empty' | 'invalid' | 'too_low' | 'too_high' } {
  const cleaned = raw.replace(/[,\s]/g, '').replace(/^rs\.?/i, '');
  if (!cleaned) return { error: 'empty' };
  if (!/^\d+$/.test(cleaned)) return { error: 'invalid' };
  const amount = parseInt(cleaned, 10);
  if (amount < 50) return { error: 'too_low' };
  if (amount > 500000) return { error: 'too_high' };
  return { amount };
}
