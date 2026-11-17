import { ISLAMABAD_BOUNDARY } from './islamabadBoundary';
import type { Category, CityId, LatLng, RegionId } from './types';

// The cities the app knows. The list comes from the database (tables `regions` and `cities`), so a
// new city appears on every phone without an app update; BUILT_IN_CATALOG below is the copy the
// app ships with and uses until the database answers, or when it can't.

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface Area extends LatLng {
  name: string;
  nameUr: string;
  city: CityId;
}

/** A home-screen card that runs a search ("Food streets of Karachi"). */
export interface Collection {
  key: string;
  title: string;
  titleUr: string;
  sub: string;
  subUr: string;
  query: string;
  category: Category;
  icon: string;
}

export interface City {
  id: CityId;
  name: string;
  nameUr: string;
  regionId: RegionId;
  center: LatLng;
  bbox: BBox;
}

/** One or more neighbouring cities shown together; "near you" spans all of them by distance. */
export interface Region {
  id: RegionId;
  name: string;
  nameUr: string;
  bbox: BBox;
  cities: CityId[];
  areas: Area[];
  collections: Collection[];
  /** Area the app starts in when there is no GPS. Defaults to the first area. */
  defaultArea?: string;
}

export interface Catalog {
  regions: Region[];
  cities: City[];
}

const k = (name: string, nameUr: string, lat: number, lng: number): Area => ({ name, nameUr, lat, lng, city: 'karachi' });
const isb = (name: string, nameUr: string, lat: number, lng: number): Area => ({ name, nameUr, lat, lng, city: 'islamabad' });
const rwp = (name: string, nameUr: string, lat: number, lng: number): Area => ({ name, nameUr, lat, lng, city: 'rawalpindi' });

/**
 * Approximate centres of well-known areas, used when the user picks an area by hand and as a
 * fallback area label. Islamabad/Rawalpindi centres are medians of OpenStreetMap places in each
 * neighbourhood; good to a few hundred metres.
 */
export const KARACHI_AREAS: Area[] = [
  k('Saddar', 'صدر', 24.8607, 67.0292),
  k('Burns Road', 'برنس روڈ', 24.856, 67.014),
  k('Clifton', 'کلفٹن', 24.8138, 67.03),
  k('Boat Basin', 'بوٹ بیسن', 24.8277, 67.0333),
  k('Sea View', 'سی ویو', 24.792, 67.052),
  k('DHA', 'ڈی ایچ اے', 24.8, 67.065),
  k('PECHS', 'پی ای سی ایچ ایس', 24.87, 67.06),
  k('Tariq Road', 'طارق روڈ', 24.872, 67.057),
  k('Bahadurabad', 'بہادرآباد', 24.882, 67.068),
  k('Gulshan-e-Iqbal', 'گلشنِ اقبال', 24.918, 67.0971),
  k('Gulistan-e-Jauhar', 'گلستانِ جوہر', 24.9165, 67.13),
  k('Nazimabad', 'ناظم آباد', 24.91, 67.03),
  k('North Nazimabad', 'نارتھ ناظم آباد', 24.942, 67.043),
  k('Federal B Area', 'فیڈرل بی ایریا', 24.93, 67.075),
  k('Gulberg', 'گلبرگ', 24.933, 67.08),
  k('North Karachi', 'نارتھ کراچی', 24.98, 67.06),
  k('Surjani Town', 'سرجانی ٹاؤن', 25.03, 67.05),
  k('Shah Faisal Colony', 'شاہ فیصل کالونی', 24.877, 67.15),
  k('Malir', 'ملیر', 24.893, 67.205),
  k('Korangi', 'کورنگی', 24.83, 67.13),
  k('Landhi', 'لانڈھی', 24.85, 67.2),
  k('Lyari', 'لیاری', 24.87, 66.995),
  k('Keamari', 'کیماڑی', 24.815, 66.985),
  k('Orangi Town', 'اورنگی ٹاؤن', 24.95, 66.99),
  k('Hawkes Bay', 'ہاکس بے', 24.86, 66.86),
  k('Bahria Town Karachi', 'بحریہ ٹاؤن کراچی', 25.03, 67.31),
  k('Jinnah Airport', 'جناح ایئرپورٹ', 24.9008, 67.1681),
  k('Cantt Station', 'کینٹ اسٹیشن', 24.8475, 67.041),
];

export const TWIN_AREAS: Area[] = [
  isb('Blue Area', 'بلیو ایریا', 33.712, 73.063),
  isb('E-7', 'ای-7', 33.73, 73.056),
  isb('E-8', 'ای-8', 33.7222, 73.0369),
  isb('E-11', 'ای-11', 33.6978, 72.9785),
  isb('F-6', 'ایف-6', 33.7294, 73.0755),
  isb('F-7', 'ایف-7', 33.7205, 73.0552),
  isb('F-8', 'ایف-8', 33.7115, 73.0395),
  isb('F-10', 'ایف-10', 33.6943, 73.0119),
  isb('F-11', 'ایف-11', 33.684, 72.9871),
  isb('G-6', 'جی-6', 33.7163, 73.085),
  isb('G-7', 'جی-7', 33.7054, 73.0688),
  isb('G-8', 'جی-8', 33.6989, 73.0508),
  isb('G-9', 'جی-9', 33.6877, 73.0344),
  isb('G-10', 'جی-10', 33.6757, 73.0159),
  isb('G-11', 'جی-11', 33.669, 72.9982),
  isb('G-13', 'جی-13', 33.6458, 72.9637),
  isb('H-8', 'ایچ-8', 33.6847, 73.0668),
  isb('H-9', 'ایچ-9', 33.6674, 73.0479),
  isb('I-8', 'آئی-8', 33.6685, 73.0753),
  isb('I-9', 'آئی-9', 33.6575, 73.0591),
  isb('I-10', 'آئی-10', 33.6476, 73.0386),
  isb('Saidpur Village', 'سید پور گاؤں', 33.744, 73.067),
  isb('Bani Gala', 'بنی گالہ', 33.715, 73.155),
  isb('Shahzad Town', 'شہزاد ٹاؤن', 33.6747, 73.1403),
  isb('DHA Islamabad', 'ڈی ایچ اے اسلام آباد', 33.5309, 73.1597),
  isb('Islamabad Airport', 'اسلام آباد ایئرپورٹ', 33.549, 72.8256),
  rwp('Saddar', 'صدر', 33.596, 73.053),
  rwp('Raja Bazaar', 'راجہ بازار', 33.6132, 73.0562),
  rwp('Committee Chowk', 'کمیٹی چوک', 33.6153, 73.0655),
  rwp('Murree Road', 'مری روڈ', 33.626, 73.071),
  rwp('Satellite Town', 'سیٹلائٹ ٹاؤن', 33.638, 73.0684),
  rwp('Commercial Market', 'کمرشل مارکیٹ', 33.644, 73.073),
  rwp('Faizabad', 'فیض آباد', 33.6625, 73.0846),
  rwp('Chaklala', 'چکلالہ', 33.586, 73.0891),
  rwp('Westridge', 'ویسٹریج', 33.6067, 73.0188),
  rwp('Civil Lines', 'سول لائنز', 33.5883, 73.0584),
  rwp('Askari', 'عسکری', 33.5975, 73.0345),
  rwp('Gulistan Colony', 'گلستان کالونی', 33.5659, 73.0827),
  rwp('Bahria Town', 'بحریہ ٹاؤن', 33.5529, 73.1139),
];

const collection = (
  key: string,
  [title, titleUr]: [string, string],
  [sub, subUr]: [string, string],
  query: string,
  category: Category,
  icon: string
): Collection => ({ key, title, titleUr, sub, subUr, query, category, icon });

/** Cards for a city we haven't added yet: the same searches, run around the user. */
export const NEARBY_COLLECTIONS: Collection[] = [
  collection('nearby_food', ['Food streets nearby', 'قریبی فوڈ اسٹریٹس'], ['Local favourites around you', 'آپ کے آس پاس کی مشہور جگہیں'], 'food street', 'eat', 'restaurant'),
  collection('nearby_heritage', ['Landmarks nearby', 'قریبی مشہور مقامات'], ['Monuments, museums and history', 'یادگاریں، عجائب گھر اور تاریخ'], 'heritage', 'visit', 'business'),
  collection('nearby_parks', ['Parks nearby', 'قریبی پارک'], ['Green spaces around you', 'آپ کے آس پاس سبزہ زار'], 'park', 'visit', 'leaf'),
  collection('nearby_markets', ['Malls and bazaars nearby', 'قریبی مالز اور بازار'], ['Shopping around you', 'آپ کے آس پاس خریداری'], 'mall', 'visit', 'bag-handle'),
];

export const KARACHI_BBOX: BBox = { south: 24.7, west: 66.65, north: 25.3, east: 67.65 };
const TWIN_BBOX: BBox = { south: 33.4, west: 72.75, north: 33.85, east: 73.45 };

export const BUILT_IN_CATALOG: Catalog = {
  regions: [
    {
      id: 'karachi',
      name: 'Karachi',
      nameUr: 'کراچی',
      bbox: KARACHI_BBOX,
      cities: ['karachi'],
      areas: KARACHI_AREAS,
      collections: [
        collection('food_streets', ['Food streets of Karachi', 'کراچی کی فوڈ اسٹریٹس'], ['Burns Road · Boat Basin · Do Darya', 'برنس روڈ · بوٹ بیسن · دو دریا'], 'food street', 'eat', 'restaurant'),
        collection('beaches', ['Beaches and sea views', 'ساحل اور سمندر کے نظارے'], ['Sea View · Hawkes Bay · French Beach', 'سی ویو · ہاکس بے · فرنچ بیچ'], 'beach', 'visit', 'sunny'),
        collection('heritage', ['Heritage and landmarks', 'تاریخی مقامات'], ['Mazar-e-Quaid · Frere Hall · Mohatta Palace', 'مزارِ قائد · فریئر ہال · موہٹہ پیلس'], 'heritage', 'visit', 'business'),
        collection('malls', ['Malls and markets', 'مالز اور بازار'], ['Dolmen · Lucky One · Tariq Road', 'ڈولمن · لکی ون · طارق روڈ'], 'mall', 'visit', 'bag-handle'),
      ],
    },
    {
      id: 'twin',
      name: 'Islamabad & Rawalpindi',
      nameUr: 'اسلام آباد و راولپنڈی',
      // Islamabad Capital Territory and Rawalpindi city, incl. the new airport, DHA and Bahria Town.
      bbox: TWIN_BBOX,
      cities: ['islamabad', 'rawalpindi'],
      areas: TWIN_AREAS,
      defaultArea: 'F-7',
      collections: [
        collection('twin_food', ['Food streets of the twin cities', 'جڑواں شہروں کی فوڈ اسٹریٹس'], ['Melody · Kohsar Market · Saddar Pindi', 'میلوڈی · کوہسار مارکیٹ · صدر پنڈی'], 'food street', 'eat', 'restaurant'),
        collection('twin_landmarks', ['Landmarks and heritage', 'تاریخی اور مشہور مقامات'], ['Faisal Mosque · Pakistan Monument · Lok Virsa', 'فیصل مسجد · پاکستان مونومنٹ · لوک ورثہ'], 'heritage', 'visit', 'business'),
        collection('twin_nature', ['Margalla Hills and parks', 'مارگلہ ہلز اور پارکس'], ['Daman-e-Koh · Lake View Park · F-9 Park', 'دامنِ کوہ · لیک ویو پارک · ایف-9 پارک'], 'park', 'visit', 'leaf'),
        collection('twin_markets', ['Malls and bazaars', 'مالز اور بازار'], ['Centaurus · Raja Bazaar · Jinnah Super', 'سینٹورس · راجہ بازار · جناح سپر'], 'mall', 'visit', 'bag-handle'),
      ],
    },
  ],
  cities: [
    { id: 'karachi', name: 'Karachi', nameUr: 'کراچی', regionId: 'karachi', center: { lat: 24.8607, lng: 67.0292 }, bbox: KARACHI_BBOX },
    { id: 'islamabad', name: 'Islamabad', nameUr: 'اسلام آباد', regionId: 'twin', center: { lat: 33.7205, lng: 73.0552 }, bbox: TWIN_BBOX },
    { id: 'rawalpindi', name: 'Rawalpindi', nameUr: 'راولپنڈی', regionId: 'twin', center: { lat: 33.596, lng: 73.053 }, bbox: TWIN_BBOX },
  ],
};

let catalog: Catalog = BUILT_IN_CATALOG;

export const getCatalog = (): Catalog => catalog;

/** Switches to the city list loaded from the database. A missing or empty list keeps the built-in one. */
export function setCatalog(next: Catalog | null | undefined): void {
  catalog = next && next.regions.length && next.cities.length ? next : BUILT_IN_CATALOG;
}

export const regionById = (id: RegionId | null | undefined): Region | undefined => (id ? catalog.regions.find((r) => r.id === id) : undefined);
export const cityById = (id: CityId | null | undefined): City | undefined => (id ? catalog.cities.find((c) => c.id === id) : undefined);

export const inBBox = (p: LatLng, b: BBox) => p.lat >= b.south && p.lat <= b.north && p.lng >= b.west && p.lng <= b.east;
export const isInKarachi = (p: LatLng) => inBBox(p, KARACHI_BBOX);

/** The listed region a point is in, or null for anywhere we haven't added yet. */
export function regionFor(p: LatLng): RegionId | null {
  return catalog.regions.find((r) => inBBox(p, r.bbox))?.id ?? null;
}

/** Where the app starts in a region when GPS is unavailable (the first region if none is given). */
export function defaultArea(region?: RegionId | null): Area {
  const r = regionById(region) ?? catalog.regions[0];
  return r.areas.find((a) => a.name === r.defaultArea) ?? r.areas[0];
}

/** The app's very first start point without GPS: Saddar, Karachi. */
export const DEFAULT_LOCATION = KARACHI_AREAS[0];

/** Area by name, optionally only within one region (several names exist in more than one city, e.g. "Saddar"). */
export function findArea(name: string | undefined, region?: RegionId | null): Area | undefined {
  if (!name) return undefined;
  const n = name.trim().toLowerCase();
  const list = region ? [regionById(region)].filter((r): r is Region => !!r) : catalog.regions;
  for (const r of list) {
    const hit = r.areas.find((a) => a.name.toLowerCase() === n);
    if (hit) return hit;
  }
  return undefined;
}

const sqDist = (a: LatLng, b: LatLng) => {
  const cos = Math.cos((a.lat * Math.PI) / 180);
  const dLat = a.lat - b.lat;
  const dLng = (a.lng - b.lng) * cos;
  return dLat * dLat + dLng * dLng;
};

function nearest<T extends LatLng>(p: LatLng, list: T[]): T | undefined {
  let best: T | undefined;
  let bestD = Infinity;
  for (const x of list) {
    const d = sqDist(p, x);
    if (d < bestD) {
      bestD = d;
      best = x;
    }
  }
  return best;
}

/** Nearest listed area in the point's own region; undefined outside every listed region. */
export function nearestArea(p: LatLng, region: RegionId | null = regionFor(p)): Area | undefined {
  const r = regionById(region);
  return r ? nearest(p, r.areas) : undefined;
}

/** An area's name in the user's language when we know it, else the name as given. */
export function localAreaName(name: string | undefined, lang: 'en' | 'ur', region?: RegionId | null): string {
  if (!name) return '';
  return lang === 'ur' ? (findArea(name, region)?.nameUr ?? name) : name;
}

const titleCase = (s: string) => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** City name in the user's language; unknown ids are shown readably ("dera-ghazi-khan" → "Dera Ghazi Khan"). */
export function cityName(city: CityId | null | undefined, lang: 'en' | 'ur'): string {
  if (!city) return '';
  const c = cityById(city);
  return c ? (lang === 'ur' ? c.nameUr || c.name : c.name) : titleCase(city);
}

export function regionName(region: RegionId | null | undefined, lang: 'en' | 'ur'): string {
  const r = regionById(region);
  return r ? (lang === 'ur' ? r.nameUr || r.name : r.name) : '';
}

/** True when the city shares its region with another city, so its places are labelled "Area, City". */
export function cityNeedsLabel(city: CityId | null | undefined): boolean {
  const c = cityById(city);
  return !!c && (regionById(c.regionId)?.cities.length ?? 0) > 1;
}

function insideRing(p: LatLng, ring: [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Inside the official Islamabad Capital Territory boundary. */
export const inIslamabadBoundary = (p: LatLng) => insideRing(p, ISLAMABAD_BOUNDARY);

/** Islamabad sector names: a letter A–I, a dash and a number ("F-7", "G-9/4", "I-8 Markaz"). */
export const ISLAMABAD_SECTOR = /^\s*[A-I]\s*-\s*\d{1,2}\b/i;
const ISLAMABAD_NAMES = /\b(blue area|saidpur|bani gala|margalla|shakarparian|daman-e-koh|chak shahzad|tarlai)\b/i;
/** Well-known Rawalpindi neighbourhoods. Placed next to Islamabad but part of Rawalpindi. */
const RAWALPINDI_NAMES = /\b(saddar|raja bazaar|committee chowk|satellite town|murree road|chaklala|westridge|civil lines|lalkurti|dhok[e]?|peshawar road|askari|gulistan colony|adiala|asghar mall|banni|tench bhatta|commercial market|bahria town|rawalpindi)\b/i;
const AIRPORT = { lat: 33.549, lng: 72.8256 };

export interface CityDecision {
  /** Undefined for places in a city we haven't listed yet. */
  city?: CityId;
  /** True when the rules disagree or the place is right at the border, so an admin should check it. */
  review: boolean;
}

/** Islamabad vs Rawalpindi: the place's address, local name rules, then the official boundary. */
function twinCityFor(p: LatLng, area: string, addr: string): CityDecision {
  const inside = inIslamabadBoundary(p);
  if (/islamabad/.test(addr)) return { city: 'islamabad', review: !inside };
  if (/rawalpindi|pindi/.test(addr)) return { city: 'rawalpindi', review: inside };
  if (ISLAMABAD_SECTOR.test(area) || ISLAMABAD_NAMES.test(area)) return { city: 'islamabad', review: !inside };
  if (RAWALPINDI_NAMES.test(area)) return { city: 'rawalpindi', review: inside };
  // The new airport lies just outside the territory but is Islamabad's airport in everyone's mind.
  if (Math.abs(p.lat - AIRPORT.lat) < 0.03 && Math.abs(p.lng - AIRPORT.lng) < 0.04) return { city: 'islamabad', review: false };
  return { city: inside ? 'islamabad' : 'rawalpindi', review: false };
}

/**
 * Which city a place belongs to. The label never filters anything (users always see the nearest
 * places in every direction); it only tells them where a place is.
 */
export function cityFor(p: LatLng, area?: string, addressCity?: string): CityDecision {
  const addr = (addressCity ?? '').toLowerCase().trim();
  if (regionFor(p) === 'twin' && cityById('islamabad') && cityById('rawalpindi')) return twinCityFor(p, area ?? '', addr);
  const named = addr ? catalog.cities.find((c) => addr.includes(c.name.toLowerCase())) : undefined;
  if (named) return { city: named.id, review: false };
  // Inside a listed city's box; where boxes overlap, the nearest city centre wins.
  const inside = catalog.cities.filter((c) => inBBox(p, c.bbox));
  return { city: nearest(p, inside.map((c) => ({ ...c.center, id: c.id })))?.id, review: false };
}
