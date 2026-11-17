import type { Category, Place } from './types';

/** Lower-case, strip accents and punctuation, collapse spaces. */
export function normalize(s: string | undefined | null): string {
  if (!s) return '';
  // Fast path for plain ASCII (most names): no accents to strip.
  if (/^[\x20-\x7E]*$/.test(s)) {
    return s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Intent {
  category?: Category;
  kinds?: string[];
  cuisines?: string[];
  /** Words that also count as a match in names. */
  words: string[];
  /** The normalised query and its tokens, computed once per search. */
  q?: string;
  tokens?: string[];
}

/** Everyday words (English and Roman Urdu) mapped to what they mean in OSM data. */
const SYNONYMS: { match: string[]; intent: Omit<Intent, 'words'> & { words?: string[] } }[] = [
  { match: ['biryani', 'biriyani', 'biryanee', 'biriani'], intent: { category: 'eat', cuisines: ['biryani', 'pakistani'], words: ['biryani'] } },
  { match: ['chai', 'tea', 'dhaba', 'chaye'], intent: { category: 'eat', kinds: ['cafe'], cuisines: ['tea'], words: ['chai', 'tea', 'dhaba'] } },
  { match: ['bbq', 'barbecue', 'barbeque', 'tikka', 'kabab', 'kebab', 'grill', 'seekh'], intent: { category: 'eat', cuisines: ['barbecue', 'kebab', 'grill'], words: ['bbq', 'tikka', 'kabab', 'kebab', 'grill'] } },
  { match: ['nihari', 'haleem', 'paya', 'karahi', 'desi', 'pakistani'], intent: { category: 'eat', cuisines: ['pakistani', 'regional', 'nihari'], words: ['nihari', 'karahi', 'desi'] } },
  { match: ['burger', 'burgers', 'fastfood', 'zinger'], intent: { category: 'eat', kinds: ['fast_food'], cuisines: ['burger'], words: ['burger'] } },
  { match: ['pizza'], intent: { category: 'eat', cuisines: ['pizza'], words: ['pizza'] } },
  { match: ['chinese'], intent: { category: 'eat', cuisines: ['chinese'], words: ['chinese'] } },
  { match: ['seafood', 'fish', 'prawn'], intent: { category: 'eat', cuisines: ['seafood', 'fish'], words: ['fish', 'seafood'] } },
  { match: ['cafe', 'coffee'], intent: { category: 'eat', kinds: ['cafe'], cuisines: ['coffee_shop'], words: ['cafe', 'coffee'] } },
  { match: ['icecream', 'kulfi', 'dessert', 'sweets', 'mithai'], intent: { category: 'eat', kinds: ['ice_cream'], cuisines: ['ice_cream', 'dessert'], words: ['kulfi', 'sweets', 'ice cream'] } },
  { match: ['food', 'restaurant', 'restaurants', 'eat', 'lunch', 'dinner', 'breakfast', 'khana'], intent: { category: 'eat' } },
  { match: ['hotel', 'hotels', 'stay', 'room', 'rooms', 'lodge', 'guesthouse', 'hostel', 'motel'], intent: { category: 'stay', words: ['hotel', 'guest house', 'hostel', 'lodge'] } },
  { match: ['beach', 'sea', 'seaview', 'samandar'], intent: { category: 'visit', kinds: ['beach'], words: ['beach', 'sea'] } },
  { match: ['museum'], intent: { category: 'visit', kinds: ['museum'], words: ['museum'] } },
  { match: ['park', 'garden', 'bagh'], intent: { category: 'visit', kinds: ['park', 'garden'], words: ['park', 'garden', 'bagh'] } },
  { match: ['trail', 'trails', 'hiking', 'hike', 'viewpoint', 'view', 'nature', 'margalla', 'hills', 'pahar'], intent: { category: 'visit', kinds: ['viewpoint', 'park', 'attraction'], words: ['trail', 'margalla', 'view', 'hill'] } },
  { match: ['mall', 'shopping', 'market', 'bazaar', 'bazar'], intent: { category: 'visit', kinds: ['mall', 'marketplace'], words: ['mall', 'market', 'bazaar'] } },
  { match: ['monument', 'heritage', 'historic', 'landmark', 'sightseeing', 'tourist', 'visit'], intent: { category: 'visit', kinds: ['historic', 'attraction', 'museum'] } },
  { match: ['mosque', 'masjid', 'namaz', 'pray', 'prayer'], intent: { category: 'need', kinds: ['place_of_worship'], words: ['masjid', 'mosque'] } },
  { match: ['atm', 'cash', 'bank'], intent: { category: 'need', kinds: ['atm', 'bank'], words: ['atm', 'bank'] } },
  { match: ['pharmacy', 'medical', 'chemist', 'medicine', 'dawai'], intent: { category: 'need', kinds: ['pharmacy'], words: ['pharmacy', 'medical'] } },
  { match: ['hospital', 'clinic', 'doctor', 'emergency'], intent: { category: 'need', kinds: ['hospital', 'clinic', 'doctors'], words: ['hospital', 'clinic'] } },
  { match: ['petrol', 'fuel', 'pump', 'cng'], intent: { category: 'need', kinds: ['fuel'], words: ['petrol', 'fuel'] } },
  { match: ['sim', 'mobile', 'jazz', 'zong', 'telenor', 'ufone'], intent: { category: 'need', kinds: ['mobile_shop'], words: ['mobile'] } },
  { match: ['police'], intent: { category: 'need', kinds: ['police'], words: ['police'] } },
  { match: ['bus', 'station'], intent: { category: 'need', kinds: ['bus_station'], words: ['bus', 'station'] } },
];

export function queryIntent(query: string): Intent {
  const q = normalize(query);
  const tokens = q.split(' ').filter(Boolean);
  const intent: Intent = { words: [], q, tokens: tokens.filter((t) => t.length > 1 || q.length === 1) };
  for (const t of tokens) {
    const syn = SYNONYMS.find((s) => s.match.includes(t));
    if (!syn) continue;
    intent.category ??= syn.intent.category;
    if (syn.intent.kinds) intent.kinds = [...(intent.kinds ?? []), ...syn.intent.kinds];
    if (syn.intent.cuisines) intent.cuisines = [...(intent.cuisines ?? []), ...syn.intent.cuisines];
    if (syn.intent.words) intent.words.push(...syn.intent.words);
  }
  return intent;
}

/**
 * How well a place matches a free-text query. 0 means no match. Higher is better.
 * Name matches beat type matches, which beat area matches.
 */
export function matchScore(place: Place, query: string, intent: Intent = queryIntent(query)): number {
  const q = intent.q ?? normalize(query);
  if (!q) return 1;
  const tokens = intent.tokens ?? q.split(' ').filter((t) => t.length > 1 || q.length === 1);
  const f = searchFields(place);
  let score = 0;
  if (f.name === q) score += 100;
  else if (f.name.startsWith(q)) score += 60;
  else if (f.name.includes(q)) score += 40;

  let matched = 0;
  for (const t of tokens) if (f.haystack.includes(t)) matched++;
  if (tokens.length && matched === tokens.length) score += 25;
  else score += matched * 8;

  for (const w of intent.words) if (f.name.includes(w)) score += 6;
  if (intent.kinds?.includes(place.kind)) score += 15;
  if (intent.cuisines?.some((c) => f.cuisines.includes(c))) score += 15;
  // A category-only query ("food", "hotel") matches every place in that category weakly.
  if (score === 0 && intent.category === place.category && !intent.kinds && !intent.cuisines) score += 5;
  if (score === 0 && f.area.includes(q)) score += 4;
  return score;
}

interface SearchFields {
  name: string;
  haystack: string;
  cuisines: string[];
  area: string;
}

// Normalised text per place, computed once. Searching re-scores the same places on every keystroke.
const fieldCache = new WeakMap<Place, SearchFields>();

function searchFields(place: Place): SearchFields {
  let f = fieldCache.get(place);
  if (!f) {
    const name = normalize(place.name);
    const cuisine = normalize(place.cuisine);
    f = { name, haystack: `${name} ${normalize(place.brand)} ${cuisine} ${normalize(place.kind)}`, cuisines: cuisine.split(' '), area: normalize(place.area) };
    fieldCache.set(place, f);
  }
  return f;
}
