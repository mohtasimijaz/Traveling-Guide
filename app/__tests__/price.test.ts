import {
  bandFromAmount,
  bandLabel,
  estimatePrice,
  formatRs,
  groupDigits,
  priceLabel,
  shortPriceLabel,
  summarizeReports,
  validateReportedAmount,
} from '@/lib/price';

describe('bands', () => {
  it.each([
    [0, 1],
    [999, 1],
    [1000, 2],
    [2499, 2],
    [2500, 3],
    [4999, 3],
    [5000, 4],
    [1_000_000, 4],
  ])('food Rs %d is band %d', (amount, band) => expect(bandFromAmount(amount, 'eat')).toBe(band));

  it.each([
    [5999, 1],
    [6000, 2],
    [14999, 2],
    [15000, 3],
    [30000, 4],
  ])('stay Rs %d per night is band %d', (amount, band) => expect(bandFromAmount(amount, 'stay')).toBe(band));

  it('labels bands in rupees', () => {
    expect(bandLabel(1)).toBe('Under Rs 1,000');
    expect(bandLabel(2)).toBe('Rs 1,000–2,500');
    expect(bandLabel(4)).toBe('Rs 5,000+');
    expect(bandLabel(1, 'stay')).toBe('Under Rs 6,000');
  });
});

describe('number formatting', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [1000, '1,000'],
    [1234567, '1,234,567'],
    [-2500, '-2,500'],
    [999.6, '1,000'],
  ])('groupDigits(%d) = %s', (n, s) => expect(groupDigits(n)).toBe(s));
  it('formats rupees', () => expect(formatRs(1500)).toBe('Rs 1,500'));
});

describe('labels', () => {
  const base = { category: 'eat' as const };
  it('prefers a confirmed range, then band, then nothing', () => {
    expect(priceLabel({ ...base, priceMin: 800, priceMax: 1000, priceBand: 1 })).toBe('Rs 800–1,000');
    expect(priceLabel({ ...base, priceMin: 900, priceMax: 900 })).toBe('Rs 900');
    expect(priceLabel({ ...base, priceBand: 2 })).toBe('Rs 1,000–2,500');
    expect(priceLabel({ ...base })).toBeNull();
    expect(priceLabel({ ...base, free: true })).toBe('Free entry');
    expect(priceLabel({ category: 'stay', priceBand: 2 })).toBe('Rs 6,000–15,000 / night');
  });
  it('speaks Urdu', () => {
    expect(bandLabel(1, 'eat', 'ur')).toBe('Rs 1,000 سے کم');
    expect(priceLabel({ category: 'stay', priceBand: 2 }, 'ur')).toBe('Rs 6,000–15,000 / رات');
    expect(priceLabel({ ...base, free: true }, 'ur')).toBe('داخلہ مفت');
    expect(priceLabel({ ...base, priceMin: 800, priceMax: 1000 }, 'ur')).toBe('Rs 800–1,000');
  });
  it('makes short pin labels', () => {
    expect(shortPriceLabel({ ...base, priceMin: 800, priceMax: 1000 })).toBe('Rs 900');
    expect(shortPriceLabel({ ...base, priceBand: 1 })).toBe('Under 1k');
    expect(shortPriceLabel({ ...base, priceBand: 2 })).toBe('1k–2.5k');
    expect(shortPriceLabel({ ...base, priceBand: 4 })).toBe('5k+');
    expect(shortPriceLabel({ category: 'stay', priceBand: 3 })).toBe('15k–30k');
    expect(shortPriceLabel({ ...base, free: true })).toBe('Free');
    expect(shortPriceLabel({ ...base })).toBeNull();
  });
});

describe('estimatePrice', () => {
  const eat = (over: Partial<Parameters<typeof estimatePrice>[0]>) => estimatePrice({ category: 'eat', kind: 'restaurant', ...over });

  it('uses known chain prices for every branch', () => {
    expect(eat({ name: 'Student Biryani Saddar' }).priceBand).toBe(1);
    expect(eat({ brand: 'KFC', name: 'Some Branch' }).priceBand).toBe(2);
    expect(eat({ name: 'Kolachi' }).priceBand).toBe(4);
    expect(eat({ name: "McDonald's Clifton", area: 'Clifton' }).priceBand).toBe(2); // chains ignore area
  });
  it('reads the place type, cuisine and name', () => {
    expect(eat({ kind: 'fast_food', name: 'Bun Kabab Stall' }).priceBand).toBe(1);
    expect(eat({ kind: 'cafe', name: 'Coffee Corner' }).priceBand).toBe(2);
    expect(eat({ cuisine: 'pakistani', name: 'Lala' }).priceBand).toBe(1);
    expect(eat({ cuisine: 'italian;pizza', name: 'Trattoria' }).priceBand).toBe(3);
    expect(eat({ name: 'Al-Habib Chai Dhaba' }).priceBand).toBe(1);
    expect(eat({ name: 'Rooftop Lounge' }).priceBand).toBe(3);
    expect(eat({ name: 'Family Restaurant' }).priceBand).toBe(2);
  });
  it('raises the estimate in pricier areas, capped at band 4', () => {
    expect(eat({ name: 'Family Restaurant', area: 'DHA Phase 6' }).priceBand).toBe(3);
    expect(eat({ cuisine: 'sushi', name: 'Sushi Bar', area: 'Clifton' }).priceBand).toBe(4);
    expect(eat({ cuisine: 'steak_house', name: 'Steak', area: 'Boat Basin' }).priceBand).toBe(4);
  });
  it('handles stays, sights and essentials', () => {
    expect(estimatePrice({ category: 'stay', kind: 'hostel' }).priceBand).toBe(1);
    expect(estimatePrice({ category: 'stay', kind: 'hotel', tags: { stars: '5' } }).priceBand).toBe(4);
    expect(estimatePrice({ category: 'stay', kind: 'hotel', tags: { stars: '4' } }).priceBand).toBe(3);
    expect(estimatePrice({ category: 'stay', kind: 'hotel' }).priceBand).toBe(2);
    expect(estimatePrice({ category: 'visit', kind: 'beach' })).toEqual({ priceStatus: 'estimated', free: true });
    expect(estimatePrice({ category: 'visit', kind: 'museum' })).toEqual({ priceStatus: 'estimated', priceBand: 1 });
    expect(estimatePrice({ category: 'visit', kind: 'historic', tags: { fee: 'no' } }).free).toBe(true);
    expect(estimatePrice({ category: 'visit', kind: 'historic' })).toEqual({ priceStatus: 'unknown' });
    expect(estimatePrice({ category: 'need', kind: 'atm' })).toEqual({ priceStatus: 'unknown' });
  });
  it('always labels estimates as estimated, never confirmed', () => {
    for (const kind of ['restaurant', 'fast_food', 'cafe', 'food_court']) expect(eat({ kind }).priceStatus).toBe('estimated');
  });
});

describe('summarizeReports (3 agreeing users confirm)', () => {
  it('needs three agreeing reports', () => {
    expect(summarizeReports([]).confirmed).toBe(false);
    expect(summarizeReports([900, 1000]).confirmed).toBe(false);
    expect(summarizeReports([900, 1000, 1100])).toEqual({ count: 3, median: 1000, agreeing: 3, min: 950, max: 1050, confirmed: true });
  });
  it('ignores outliers and junk', () => {
    expect(summarizeReports([900, 20000, 100]).confirmed).toBe(false);
    const s = summarizeReports([900, 950, 1000, 50000, NaN, -5, 0]);
    expect(s.count).toBe(4);
    expect(s.agreeing).toBe(3);
    expect(s.confirmed).toBe(true);
  });
  it('produces ranges rounded to Rs 50 inside the reported amounts', () => {
    const s = summarizeReports([1210, 1290, 1330, 1400]);
    expect(s.min! % 50).toBe(0);
    expect(s.max! % 50).toBe(0);
    expect(s.min!).toBeGreaterThanOrEqual(1200);
    expect(s.max!).toBeLessThanOrEqual(1400);
  });
});

describe('validateReportedAmount', () => {
  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['abc', 'invalid'],
    ['12.5', 'invalid'],
    ['-100', 'invalid'],
    ['20', 'too_low'],
    ['9999999', 'too_high'],
  ])('rejects %p as %s', (raw, error) => expect(validateReportedAmount(raw).error).toBe(error));

  it.each([
    ['1200', 1200],
    ['1,200', 1200],
    ['Rs 1200', 1200],
    ['rs.850', 850],
    [' 500 ', 500],
  ])('accepts %p as %d', (raw, amount) => expect(validateReportedAmount(raw)).toEqual({ amount }));
});
