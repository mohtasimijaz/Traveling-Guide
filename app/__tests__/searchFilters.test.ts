import { applyFilters, dedupePlaces, sortPlaces, weightedRating, withinBudget, withinByRoad } from '@/lib/filters';
import { matchScore, normalize, queryIntent } from '@/lib/search';
import { makePlace } from '../test-utils/helpers';

const SADDAR = { lat: 24.8607, lng: 67.0292 };
const north = (km: number) => ({ lat: SADDAR.lat + km * 0.008993, lng: SADDAR.lng });
const MONDAY_NOON = new Date(2026, 9, 26, 12, 0);

const places = [
  makePlace({ id: 'a', name: 'Saddar Biryani Corner', ...north(0.5), priceBand: 1, cuisine: 'biryani', openingHours: 'Mo-Su 11:00-23:00' }),
  makePlace({ id: 'b', name: 'Burns Road Grill', ...north(2), priceBand: 3, cuisine: 'barbecue', openingHours: 'Mo-Su 18:00-02:00' }),
  makePlace({ id: 'c', name: 'Chai Dhaba', ...north(1), priceBand: undefined, priceStatus: 'unknown', kind: 'cafe', cuisine: undefined }),
  makePlace({ id: 'd', name: 'Seaside Hotel', ...north(1.5), category: 'stay', kind: 'hotel', priceBand: 2, cuisine: undefined }),
  makePlace({ id: 'e', name: 'Frere Hall', ...north(1.2), category: 'visit', kind: 'historic', priceBand: undefined, free: true, cuisine: undefined }),
  makePlace({ id: 'f', name: 'HBL ATM', ...north(0.3), category: 'need', kind: 'atm', priceBand: undefined, priceStatus: 'unknown', cuisine: undefined, area: 'Saddar' }),
  makePlace({ id: 'g', name: 'Far Cafe', ...north(8), kind: 'cafe', priceBand: 2, cuisine: undefined, area: 'North Nazimabad' }),
];

describe('normalize / intent', () => {
  it('normalizes accents, case and punctuation', () => {
    expect(normalize("  Café  FLO's!! ")).toBe('cafe flo s');
    expect(normalize(null)).toBe('');
  });
  it('understands everyday Karachi words', () => {
    expect(queryIntent('biriyani').category).toBe('eat');
    expect(queryIntent('hotel near me').category).toBe('stay');
    expect(queryIntent('masjid').kinds).toContain('place_of_worship');
    expect(queryIntent('petrol pump').kinds).toContain('fuel');
    expect(queryIntent('sim').kinds).toContain('mobile_shop');
    expect(queryIntent('zzzz')).toMatchObject({ words: [], q: 'zzzz', tokens: ['zzzz'] });
    expect(queryIntent('zzzz').category).toBeUndefined();
  });
});

describe('matchScore', () => {
  it('ranks exact > prefix > contains > type', () => {
    const exact = matchScore(places[0], 'saddar biryani corner');
    const prefix = matchScore(places[0], 'saddar bir');
    const typeOnly = matchScore(makePlace({ name: 'Lala Khana', cuisine: 'biryani' }), 'biryani');
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(typeOnly);
    expect(typeOnly).toBeGreaterThan(0);
  });
  it('matches synonyms and rejects unrelated places', () => {
    expect(matchScore(places[2], 'tea')).toBeGreaterThan(0);
    expect(matchScore(places[5], 'cash')).toBeGreaterThan(0);
    expect(matchScore(places[4], 'heritage')).toBeGreaterThan(0);
    expect(matchScore(places[3], 'biryani')).toBe(0);
    expect(matchScore(places[0], '')).toBe(1);
  });
  it('is safe with regex characters', () => {
    expect(() => matchScore(places[0], '.*(['))
      .not.toThrow();
  });
});

describe('applyFilters', () => {
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();

  it('filters by radius and category', () => {
    expect(ids(applyFilters(places, { radiusM: 1100 }, SADDAR))).toEqual(['a', 'c', 'f']);
    expect(ids(applyFilters(places, { category: 'eat' }, SADDAR))).toEqual(['a', 'b', 'c', 'g']);
  });
  it('budget keeps cheaper, unknown, free and essentials; can hide unknown', () => {
    expect(ids(applyFilters(places, { maxBand: 1 }, SADDAR))).toEqual(['a', 'c', 'e', 'f']);
    expect(ids(applyFilters(places, { maxBand: 1, hideUnknownPrice: true }, SADDAR))).toEqual(['a', 'e', 'f']);
    expect(withinBudget(places[3], { maxBand: 1 })).toBe(false);
  });
  it('open now hides known-closed places and flags unknown hours', () => {
    const r = applyFilters(places, { openNow: true, category: 'eat' }, SADDAR, MONDAY_NOON);
    expect(ids(r)).toEqual(['a', 'c', 'g']);
    expect(r.find((p) => p.id === 'c')!.maybeClosed).toBe(true);
    expect(r.find((p) => p.id === 'a')!.maybeClosed).toBe(false);
  });
  it('filters by area and query together', () => {
    expect(ids(applyFilters(places, { area: 'north nazimabad' }, SADDAR))).toEqual(['g']);
    expect(ids(applyFilters(places, { query: 'grill' }, SADDAR))).toEqual(['b']);
    expect(ids(applyFilters(places, { query: 'nothing matches this' }, SADDAR))).toEqual([]);
  });
  it('attaches correct distances', () => {
    const a = applyFilters(places, {}, SADDAR).find((p) => p.id === 'a')!;
    expect(a.distanceM).toBeGreaterThan(480);
    expect(a.distanceM).toBeLessThan(520);
  });
});

describe('sortPlaces', () => {
  const ranked = applyFilters(places, {}, SADDAR);
  it('sorts by distance', () => {
    expect(sortPlaces(ranked, 'distance').map((p) => p.id)).toEqual(['f', 'a', 'c', 'e', 'd', 'b', 'g']);
  });
  it('sorts by price with free first and unknown last', () => {
    const order = sortPlaces(ranked, 'price').map((p) => p.id);
    expect(order[0]).toBe('e');
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('d'));
    expect(order.slice(-2).sort()).toEqual(['c', 'f']);
  });
  it('puts maybe-closed places after open ones', () => {
    const r = applyFilters(places, { openNow: true, category: 'eat' }, SADDAR, MONDAY_NOON);
    // Far Cafe (g) has no hours either, so both unknowns follow the known-open place, nearest first.
    expect(sortPlaces(r, 'distance').map((p) => p.id)).toEqual(['a', 'c', 'g']);
  });
  it('does not mutate its input', () => {
    const before = ranked.map((p) => p.id);
    sortPlaces(ranked, 'price');
    expect(ranked.map((p) => p.id)).toEqual(before);
  });
  it('rating uses a weighted average', () => {
    expect(weightedRating(makePlace({ ratingAvg: 5, ratingCount: 1 }))).toBeLessThan(weightedRating(makePlace({ ratingAvg: 4.6, ratingCount: 50 })));
    expect(weightedRating(makePlace({}))).toBe(0);
    const rated = applyFilters([makePlace({ id: 'x', ratingAvg: 4.8, ratingCount: 40 }), makePlace({ id: 'y', ratingAvg: 5, ratingCount: 1 }), makePlace({ id: 'z' })], {}, SADDAR);
    expect(sortPlaces(rated, 'rating').map((p) => p.id)).toEqual(['x', 'y', 'z']);
  });
});

describe('dedupePlaces', () => {
  it('drops repeated ids and same-name places within 40 m, keeps namesakes elsewhere', () => {
    const list = [
      makePlace({ id: '1', name: 'KFC', lat: 24.86, lng: 67.03 }),
      makePlace({ id: '1', name: 'KFC', lat: 24.86, lng: 67.03 }),
      makePlace({ id: '2', name: 'kfc', lat: 24.86002, lng: 67.03002 }),
      makePlace({ id: '3', name: 'KFC', lat: 24.9, lng: 67.1 }),
      makePlace({ id: '4', name: 'Pizza', lat: 24.86, lng: 67.03 }),
    ];
    expect(dedupePlaces(list).map((p) => p.id)).toEqual(['1', '3', '4']);
  });
  it('catches duplicates across grid cell borders', () => {
    // Two points 10 m apart on either side of a 0.001° cell boundary.
    const list = [makePlace({ id: 'a', name: 'X', lat: 24.8605, lng: 67.03 }), makePlace({ id: 'b', name: 'X', lat: 24.86059, lng: 67.03 })];
    expect(dedupePlaces(list).map((p) => p.id)).toEqual(['a']);
  });
});

describe('"Within N km" is measured along the roads', () => {
  const ranked = (ids: [string, number][]) => ids.map(([id, km]) => ({ ...makePlace({ id, name: id, ...north(km) }), distanceM: km * 1000, score: 0 }));
  type Info = { kind: string; distanceM: number };

  it('leaves out places whose road is longer than the limit', () => {
    const list = ranked([['near', 1], ['winding', 4.5], ['farther', 4.8]]);
    const road: Record<string, Info> = { near: { kind: 'road', distanceM: 1400 }, winding: { kind: 'road', distanceM: 7200 }, farther: { kind: 'road', distanceM: 7400 } };
    const r = withinByRoad(list, 5000, (p) => road[p.id]);
    expect(r.shown.map((p) => p.id)).toEqual(['near']);
    expect(r.pending).toBe(0);
  });

  it('while measuring, shows only places a winding road would still keep inside the limit', () => {
    const list = ranked([['close', 2], ['edge', 4.5]]);
    const r = withinByRoad(list, 5000, (p) => ({ kind: 'loading', distanceM: p.distanceM }));
    expect(r.shown.map((p) => p.id)).toEqual(['close']);
    expect(r.pending).toBe(1);
  });

  it('keeps places when the routing servers fail (the card then says "straight line")', () => {
    const list = ranked([['edge', 4.5]]);
    const r = withinByRoad(list, 5000, (p) => ({ kind: 'straight', distanceM: p.distanceM }));
    expect(r.shown.map((p) => p.id)).toEqual(['edge']);
  });
});
