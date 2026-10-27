import type { LatLng } from './types';

/** Generous box around Karachi Division, used to keep searches inside the city. */
export const KARACHI_BBOX = { south: 24.7, west: 66.65, north: 25.3, east: 67.65 };

export function isInKarachi(p: LatLng): boolean {
  return (
    p.lat >= KARACHI_BBOX.south &&
    p.lat <= KARACHI_BBOX.north &&
    p.lng >= KARACHI_BBOX.west &&
    p.lng <= KARACHI_BBOX.east
  );
}

export interface KarachiArea extends LatLng {
  name: string;
  nameUr: string;
}

/**
 * Approximate centres of well-known areas. Used when the user picks an area by hand
 * (no GPS) and as a fallback area label. Not survey-accurate; good to a few hundred metres.
 */
export const KARACHI_AREAS: KarachiArea[] = [
  { name: 'Saddar', nameUr: 'صدر', lat: 24.8607, lng: 67.0292 },
  { name: 'Burns Road', nameUr: 'برنس روڈ', lat: 24.856, lng: 67.014 },
  { name: 'Clifton', nameUr: 'کلفٹن', lat: 24.8138, lng: 67.03 },
  { name: 'Boat Basin', nameUr: 'بوٹ بیسن', lat: 24.8277, lng: 67.0333 },
  { name: 'Sea View', nameUr: 'سی ویو', lat: 24.792, lng: 67.052 },
  { name: 'DHA', nameUr: 'ڈی ایچ اے', lat: 24.8, lng: 67.065 },
  { name: 'PECHS', nameUr: 'پی ای سی ایچ ایس', lat: 24.87, lng: 67.06 },
  { name: 'Tariq Road', nameUr: 'طارق روڈ', lat: 24.872, lng: 67.057 },
  { name: 'Bahadurabad', nameUr: 'بہادرآباد', lat: 24.882, lng: 67.068 },
  { name: 'Gulshan-e-Iqbal', nameUr: 'گلشنِ اقبال', lat: 24.918, lng: 67.0971 },
  { name: 'Gulistan-e-Jauhar', nameUr: 'گلستانِ جوہر', lat: 24.9165, lng: 67.13 },
  { name: 'Nazimabad', nameUr: 'ناظم آباد', lat: 24.91, lng: 67.03 },
  { name: 'North Nazimabad', nameUr: 'نارتھ ناظم آباد', lat: 24.942, lng: 67.043 },
  { name: 'Federal B Area', nameUr: 'فیڈرل بی ایریا', lat: 24.93, lng: 67.075 },
  { name: 'Gulberg', nameUr: 'گلبرگ', lat: 24.933, lng: 67.08 },
  { name: 'North Karachi', nameUr: 'نارتھ کراچی', lat: 24.98, lng: 67.06 },
  { name: 'Surjani Town', nameUr: 'سرجانی ٹاؤن', lat: 25.03, lng: 67.05 },
  { name: 'Shah Faisal Colony', nameUr: 'شاہ فیصل کالونی', lat: 24.877, lng: 67.15 },
  { name: 'Malir', nameUr: 'ملیر', lat: 24.893, lng: 67.205 },
  { name: 'Korangi', nameUr: 'کورنگی', lat: 24.83, lng: 67.13 },
  { name: 'Landhi', nameUr: 'لانڈھی', lat: 24.85, lng: 67.2 },
  { name: 'Lyari', nameUr: 'لیاری', lat: 24.87, lng: 66.995 },
  { name: 'Keamari', nameUr: 'کیماڑی', lat: 24.815, lng: 66.985 },
  { name: 'Orangi Town', nameUr: 'اورنگی ٹاؤن', lat: 24.95, lng: 66.99 },
  { name: 'Hawkes Bay', nameUr: 'ہاکس بے', lat: 24.86, lng: 66.86 },
  { name: 'Bahria Town Karachi', nameUr: 'بحریہ ٹاؤن کراچی', lat: 25.03, lng: 67.31 },
  { name: 'Jinnah Airport', nameUr: 'جناح ایئرپورٹ', lat: 24.9008, lng: 67.1681 },
  { name: 'Cantt Station', nameUr: 'کینٹ اسٹیشن', lat: 24.8475, lng: 67.041 },
];

/** Where the app starts when GPS is unavailable or the user is outside Karachi. */
export const DEFAULT_LOCATION: KarachiArea = KARACHI_AREAS[0];

export function findArea(name: string | undefined): KarachiArea | undefined {
  if (!name) return undefined;
  const n = name.trim().toLowerCase();
  return KARACHI_AREAS.find((a) => a.name.toLowerCase() === n);
}

/** An area's name in the user's language when we know it, else the name as given. */
export function localAreaName(name: string | undefined, lang: 'en' | 'ur'): string {
  if (!name) return '';
  return lang === 'ur' ? (findArea(name)?.nameUr ?? name) : name;
}

/** Nearest listed area, used to label places that have no address. */
export function nearestArea(p: LatLng): KarachiArea {
  let best = KARACHI_AREAS[0];
  let bestD = Infinity;
  for (const a of KARACHI_AREAS) {
    const dLat = a.lat - p.lat;
    const dLng = (a.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180);
    const d = dLat * dLat + dLng * dLng;
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}
