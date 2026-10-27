import { formatClock, hoursStatus, isOpenAt, parseOpeningHours, weeklyTable } from '@/lib/openingHours';

// 2026-10-26 is a Monday. Local time is used throughout, as on the phone.
const at = (day: number, h: number, m = 0) => new Date(2026, 9, 26 + day, h, m);
const MON = 0, TUE = 1, FRI = 4, SAT = 5, SUN = 6;

describe('parseOpeningHours', () => {
  it('parses 24/7', () => {
    const w = parseOpeningHours('24/7')!;
    expect(w.every((d) => d[0][0] === 0 && d[0][1] === 1440)).toBe(true);
  });
  it('parses day ranges and lists', () => {
    const w = parseOpeningHours('Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off')!;
    expect(w[MON]).toEqual([[540, 1020]]);
    expect(w[FRI]).toEqual([[540, 1020]]);
    expect(w[SAT]).toEqual([[600, 840]]);
    expect(w[SUN]).toEqual([]);
    expect(parseOpeningHours('Mo,We,Fr 10:00-18:00')![TUE]).toEqual([]);
  });
  it('supports wrap-around day ranges and overnight times', () => {
    const w = parseOpeningHours('Fr-Mo 18:00-02:00')!;
    expect(w[FRI]).toEqual([[1080, 1560]]);
    expect(w[MON]).toEqual([[1080, 1560]]);
    expect(w[TUE]).toEqual([]);
  });
  it('treats a rule without days as every day', () => {
    expect(parseOpeningHours('12:00-23:00')!.every((d) => d[0][0] === 720)).toBe(true);
  });
  it('lets later rules override earlier days', () => {
    const w = parseOpeningHours('Mo-Su 10:00-22:00; Fr 15:00-23:00')!;
    expect(w[FRI]).toEqual([[900, 1380]]);
    expect(w[SAT]).toEqual([[600, 1320]]);
  });
  it('accepts split shifts, spaces and three-letter days', () => {
    expect(parseOpeningHours('Mo-Su 11:00-15:00, 18:00-23:30')![MON]).toEqual([
      [660, 900],
      [1080, 1410],
    ]);
    expect(parseOpeningHours('Mon-Sun 09:00-21:00')![SUN]).toEqual([[540, 1260]]);
  });
  it('skips holiday rules it cannot evaluate', () => {
    expect(parseOpeningHours('Mo-Su 10:00-20:00; PH off')![MON]).toEqual([[600, 1200]]);
  });
  it.each([null, undefined, '', 'sunrise-sunset', 'Mo-Fr 9am-5pm', 'Xy 10:00-12:00', '25:00-26:00', 'Mo-Fr', 'by appointment', 'Mo 10:00-12:00;;; Zz off', 'x'.repeat(400)])(
    'returns null for %p instead of guessing',
    (raw) => expect(parseOpeningHours(raw as any)).toBeNull()
  );
});

describe('isOpenAt', () => {
  const w = parseOpeningHours('Mo-Su 18:00-02:00')!;
  it('handles times after midnight using the previous day', () => {
    expect(isOpenAt(w, at(TUE, 1, 30))).toBe(true);
    expect(isOpenAt(w, at(TUE, 2, 0))).toBe(false);
    expect(isOpenAt(w, at(TUE, 17, 59))).toBe(false);
    expect(isOpenAt(w, at(TUE, 18, 0))).toBe(true);
  });
});

describe('hoursStatus', () => {
  it('reports open, closing soon and closed with the next opening', () => {
    expect(hoursStatus('Mo-Su 12:00-24:00', at(MON, 14))).toEqual({ state: 'open', label: 'Open till midnight' });
    expect(hoursStatus('Mo-Su 12:00-01:00', at(MON, 14))).toEqual({ state: 'open', label: 'Open till 1:00 am' });
    expect(hoursStatus('Mo-Su 12:00-23:00', at(MON, 22, 20))).toEqual({ state: 'closing_soon', label: 'Closes in 40 min' });
    expect(hoursStatus('Mo-Su 12:00-23:00', at(MON, 10))).toEqual({ state: 'closed', label: 'Closed · opens 12:00 pm' });
    expect(hoursStatus('Mo-Su 12:00-23:00', at(MON, 23, 30))).toEqual({ state: 'closed', label: 'Closed · opens tomorrow 12:00 pm' });
    expect(hoursStatus('Mo-Fr 09:00-17:00', at(SAT, 10))).toEqual({ state: 'closed', label: 'Closed · opens Mon 9:00 am' });
    expect(hoursStatus('24/7', at(SUN, 3))).toEqual({ state: 'always_open', label: 'Open 24 hours' });
  });
  it('treats "until midnight then from midnight" as one opening', () => {
    expect(hoursStatus('Mo 10:00-24:00; Tu 00:00-03:00', at(MON, 23, 30))).toEqual({ state: 'open', label: 'Open till 3:00 am' });
  });
  it('says closed for days marked off', () => {
    expect(hoursStatus('Mo-Sa 10:00-20:00; Su off', at(SUN, 12))).toEqual({ state: 'closed', label: 'Closed · opens tomorrow 10:00 am' });
    expect(hoursStatus('Mo-Su off', at(SUN, 12))).toEqual({ state: 'closed', label: 'Closed' });
  });
  it('returns null when hours are unknown', () => {
    expect(hoursStatus(undefined)).toBeNull();
    expect(hoursStatus('ask the owner')).toBeNull();
  });
});

describe('formatClock and weeklyTable', () => {
  it.each([
    [0, 'midnight'],
    [1440, 'midnight'],
    [60, '1:00 am'],
    [720, '12:00 pm'],
    [750, '12:30 pm'],
    [1500, '1:00 am'],
  ])('formatClock(%d) = %s', (m, s) => expect(formatClock(m)).toBe(s));

  it('builds a readable week', () => {
    const t = weeklyTable('Mo-Sa 10:00-22:00; Su off')!;
    expect(t[0]).toEqual(['Mon', '10:00 am – 10:00 pm']);
    expect(t[6]).toEqual(['Sun', 'Closed']);
    expect(weeklyTable('24/7')![3]).toEqual(['Thu', 'Open 24 hours']);
    expect(weeklyTable('nonsense')).toBeNull();
  });
});
