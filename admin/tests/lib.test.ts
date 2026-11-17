import { describe, expect, it } from 'vitest';
import { describeActivity, formatWhen, parsePriceRange, toCsv, validateEvent, type ActivityRow } from '../src/lib';

const activity = (over: Partial<ActivityRow>): ActivityRow => ({ id: 1, type: 'search', device_id: 'dev1', user_id: null, query: null, place_id: null, payload: null, lat: null, lng: null, created_at: '2026-10-27T16:41:00Z', ...over });

describe('describeActivity', () => {
  it('reads like a sentence', () => {
    expect(describeActivity(activity({ query: 'biryani' }))).toBe('Searched · "biryani"');
    expect(describeActivity(activity({ type: 'navigate', place_id: 'p1' }), { p1: 'Kolachi' })).toBe('Navigated · Kolachi');
    expect(describeActivity(activity({ type: 'view_place', place_id: 'p9' }))).toBe('Viewed place · p9');
    expect(describeActivity(activity({ type: 'filter', payload: { band: 2 } }))).toBe('Changed filter · budget 2');
    expect(describeActivity(activity({ type: 'filter', payload: { band: null } }))).toBe('Changed filter · any budget');
    expect(describeActivity(activity({ type: 'category', payload: { category: 'stay' } }))).toBe('Picked category · stay');
    expect(describeActivity(activity({ type: 'mystery' }))).toBe('mystery');
  });
});

describe('formatWhen', () => {
  it('shows Karachi time regardless of the computer timezone', () => {
    expect(formatWhen('2026-10-27T16:41:00Z')).toMatch(/27 Oct.*9:41\s?pm/i);
    expect(formatWhen('nope')).toBe('');
  });
});

describe('toCsv', () => {
  it('quotes, escapes and neutralises spreadsheet formulas typed into searches', () => {
    const csv = toCsv([{ q: '=HYPERLINK("http://evil")', n: 3, o: { a: 1 }, e: null }, { q: 'say "hi", ok', n: -1 }], ['q', 'n', 'o', 'e']);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('"q","n","o","e"');
    expect(lines[1]).toBe(`"'=HYPERLINK(""http://evil"")","3","{""a"":1}",""`);
    expect(lines[2]).toBe(`"say ""hi"", ok","'-1","",""`);
  });
});

describe('validateEvent', () => {
  const ok = { title: 'Food Fest', venue: 'Clifton', starts_at: '2026-11-07T18:00' };
  it('accepts a minimal valid event', () => expect(validateEvent(ok)).toEqual({}));
  it.each([
    [{ title: 'x' }, 'title'],
    [{ venue: '  ' }, 'venue'],
    [{ starts_at: '' }, 'starts_at'],
    [{ starts_at: 'garbage' }, 'starts_at'],
    [{ ends_at: '2026-11-06T18:00' }, 'ends_at'],
    [{ lat: '24.8' }, 'lat'],
    [{ lat: '25.2', lng: '55.27' }, 'lat'], // Dubai: outside Pakistan
  ])('rejects %p (field %s)', (over, field) => expect(Object.keys(validateEvent({ ...ok, ...over }))).toContain(field));
  it('accepts Karachi coordinates', () => expect(validateEvent({ ...ok, lat: '24.86', lng: '67.03' })).toEqual({}));
  it('accepts Islamabad and Rawalpindi coordinates', () => {
    expect(validateEvent({ ...ok, lat: '33.69', lng: '73.07' })).toEqual({});
    expect(validateEvent({ ...ok, lat: '33.6132', lng: '73.0562' })).toEqual({});
    expect(validateEvent({ ...ok, lat: 'abc', lng: '73.05' }).lat).toBeTruthy();
  });
});

describe('parsePriceRange', () => {
  it.each([
    ['', '', { min: null, max: null }],
    ['800', '1,000', { min: 800, max: 1000 }],
    ['Rs 500', '', { min: 500, max: 500 }],
  ])('%p–%p', (a, b, out) => expect(parsePriceRange(a, b)).toEqual(out));
  it.each([
    ['abc', '100'],
    ['12.5', '20'],
    ['1000', '800'],
    ['-5', '10'],
  ])('rejects %p–%p', (a, b) => expect(parsePriceRange(a, b).error).toBeTruthy());
});
