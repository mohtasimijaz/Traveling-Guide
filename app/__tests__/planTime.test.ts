import { endsNextDay, fitEnd, fromIsoDay, initialStart, isoDay, nowMinutes, planDate, relativeDay, resolveEnd, setHalf, setHour12, setMinute, shortDate, stepTime } from '@/lib/planTime';

const at = (h: number, m: number, s = 0) => new Date(2026, 10, 24, h, m, s);
const PRESETS = [15, 18, 20, 21, 22, 23].map((h) => h * 60);

describe('plan times', () => {
  it('"now" is rounded up to the next 5 minutes, never into the past', () => {
    expect(nowMinutes(at(12, 40))).toBe(12 * 60 + 40);
    expect(nowMinutes(at(12, 40, 1))).toBe(12 * 60 + 45);
    expect(nowMinutes(at(12, 41))).toBe(12 * 60 + 45);
    expect(nowMinutes(at(23, 58))).toBe(23 * 60 + 55);
  });

  it('an early-morning finish after an evening start is the next day; other times are the same day', () => {
    expect(resolveEnd(18 * 60, 60)).toBe(25 * 60);
    expect(resolveEnd(18 * 60, 0)).toBe(24 * 60);
    expect(resolveEnd(18 * 60, 22 * 60)).toBe(22 * 60);
    expect(resolveEnd(18 * 60, 15 * 60)).toBe(15 * 60); // too early, and not "next day": caught by the 3-hour check
    expect(endsNextDay(20 * 60, 2 * 60)).toBe(true);
    expect(endsNextDay(10 * 60, 21 * 60)).toBe(false);
  });

  it('moves the finish later only when the day would be under 3 hours', () => {
    expect(fitEnd(10 * 60, 21 * 60, PRESETS)).toBe(21 * 60);
    expect(fitEnd(19 * 60, 21 * 60, PRESETS)).toBe(22 * 60);
    expect(fitEnd(21 * 60 + 30, 21 * 60, PRESETS)).toBe(60 + 30); // 1:30 am, next day
    expect(resolveEnd(21 * 60 + 30, fitEnd(21 * 60 + 30, 21 * 60, PRESETS)) - (21 * 60 + 30)).toBeGreaterThanOrEqual(180);
  });

  it('opens on "now" during the day, and on tomorrow morning late at night', () => {
    expect(initialStart(8 * 60)).toEqual({ day: 'today', start: 600 });
    expect(initialStart(13 * 60)).toEqual({ day: 'today', start: 'now' });
    expect(initialStart(21 * 60)).toEqual({ day: 'tomorrow', start: 600 });
  });

  it('saves and reads the plan day, across a month end', () => {
    const now = new Date(2026, 10, 30, 22, 0);
    expect(isoDay(planDate('today', now))).toBe('2026-11-30');
    expect(isoDay(planDate('tomorrow', now))).toBe('2026-12-01');
    expect(fromIsoDay('2026-12-01')!.getDate()).toBe(1);
    expect(fromIsoDay(undefined)).toBeNull();
    expect(fromIsoDay('garbage')).toBeNull();
    expect(relativeDay('2026-12-01', now)).toBe('tomorrow');
    expect(relativeDay('2026-11-30', now)).toBe('today');
    expect(relativeDay('2026-11-01', now)).toBeNull();
    expect(shortDate(new Date(2026, 11, 1))).toBe('Tue 1 Dec');
  });

  it('the picker steps hours and single minutes around the clock, and switches am/pm', () => {
    expect(stepTime(23 * 60 + 30, 'hour', 1)).toBe(30);
    expect(stepTime(30, 'hour', -1)).toBe(23 * 60 + 30);
    expect(stepTime(10 * 60 + 33, 'minute', 1)).toBe(10 * 60 + 34);
    expect(stepTime(10 * 60 + 27, 'minute', -1)).toBe(10 * 60 + 26);
    expect(stepTime(10 * 60 + 59, 'minute', 1)).toBe(10 * 60);
    expect(stepTime(10 * 60, 'minute', -1)).toBe(10 * 60 + 59);
    expect(stepTime(10 * 60 + 42, 'minute', 1, 5)).toBe(10 * 60 + 45); // 5-minute steps still work where wanted
    expect(setHalf(9 * 60, 'pm')).toBe(21 * 60);
    expect(setHalf(21 * 60, 'am')).toBe(9 * 60);
    expect(setHalf(21 * 60, 'pm')).toBe(21 * 60);
  });

  it('typed hours and minutes set the time, keeping am/pm', () => {
    expect(setHour12(10 * 60 + 15, 12)).toBe(15); // 12:15 am
    expect(setHour12(14 * 60 + 15, 12)).toBe(12 * 60 + 15); // 12:15 pm
    expect(setHour12(14 * 60 + 15, 1)).toBe(13 * 60 + 15); // 1:15 pm
    expect(setHour12(9 * 60, 99)).toBe(0); // out of range is held to 12 (12:00 am here)
    expect(setMinute(12 * 60 + 15, 34)).toBe(12 * 60 + 34);
    expect(setMinute(12 * 60 + 15, 0)).toBe(12 * 60);
    expect(setMinute(12 * 60 + 15, 75)).toBe(12 * 60 + 59);
  });
});
