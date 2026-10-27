/**
 * Parser for the common subset of the OpenStreetMap `opening_hours` format, e.g.
 * "24/7", "Mo-Su 12:00-24:00", "Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off",
 * "Mo-Su 11:00-15:00,18:00-02:00". Anything outside that subset returns null so the
 * app says "hours not known" instead of showing wrong hours.
 */

/** Minutes from midnight. An interval may end after 1440 when it runs past midnight. */
export type Interval = [number, number];
/** Index 0 = Monday … 6 = Sunday. */
export type WeekSchedule = Interval[][];

const DAY_KEYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function dayIndex(token: string): number {
  return DAY_KEYS.indexOf(token.slice(0, 2).toLowerCase());
}

function parseDays(spec: string): number[] | null {
  const days = new Set<number>();
  for (const part of spec.split(',')) {
    const [a, b] = part.split('-').map((s) => s.trim());
    const start = dayIndex(a);
    if (start < 0 || !/^[a-z]{2,3}$/i.test(a)) return null;
    if (b === undefined) {
      days.add(start);
      continue;
    }
    const end = dayIndex(b);
    if (end < 0 || !/^[a-z]{2,3}$/i.test(b)) return null;
    // Ranges may wrap, e.g. Fr-Mo.
    for (let i = start; ; i = (i + 1) % 7) {
      days.add(i);
      if (i === end) break;
    }
  }
  return [...days];
}

function parseTime(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) return null;
  return h * 60 + min;
}

function parseTimes(spec: string): Interval[] | null {
  const out: Interval[] = [];
  for (const part of spec.split(',')) {
    const [a, b] = part.split('-');
    if (b === undefined) return null;
    const start = parseTime(a);
    let end = parseTime(b);
    if (start === null || end === null || start >= 1440) return null;
    if (end <= start) end += 1440;
    out.push([start, end]);
  }
  return out;
}

const RULE_RE = /^(?:([a-z]{2,3}(?:\s*-\s*[a-z]{2,3})?(?:\s*,\s*[a-z]{2,3}(?:\s*-\s*[a-z]{2,3})?)*)\s+)?(.+)$/i;

export function parseOpeningHours(raw: string | undefined | null): WeekSchedule | null {
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > 300) return null;
  const week: WeekSchedule = Array.from({ length: 7 }, () => []);
  if (/^24\/7$/.test(value)) {
    return week.map(() => [[0, 1440]] as Interval[]);
  }
  let parsedAny = false;
  for (const ruleRaw of value.split(';')) {
    const rule = ruleRaw.trim();
    if (!rule) continue;
    // Public/school holiday rules can't be evaluated without a holiday calendar; skip them.
    if (/^(PH|SH)\b/i.test(rule)) continue;
    const m = RULE_RE.exec(rule);
    if (!m) return null;
    const daySpec = m[1]?.replace(/\s+/g, '');
    const rest = m[2].trim().toLowerCase();
    const days = daySpec ? parseDays(daySpec) : [0, 1, 2, 3, 4, 5, 6];
    if (!days) return null;
    let intervals: Interval[];
    if (rest === 'off' || rest === 'closed') intervals = [];
    else if (rest === '24/7' || rest === '00:00-24:00') intervals = [[0, 1440]];
    else {
      const t = parseTimes(rest.replace(/\s+/g, ''));
      if (!t) return null;
      intervals = t;
    }
    // A later rule replaces earlier ones for the days it names (OSM semantics).
    for (const d of days) week[d] = intervals.map((i) => [...i] as Interval);
    parsedAny = true;
  }
  return parsedAny ? week : null;
}

/** Monday-based day index for a JS date. */
const weekday = (d: Date) => (d.getDay() + 6) % 7;
const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function isOpenAt(week: WeekSchedule, at: Date): boolean {
  const day = weekday(at);
  const t = minutesOf(at);
  if (week[day].some(([s, e]) => t >= s && t < e)) return true;
  const prev = (day + 6) % 7;
  return week[prev].some(([, e]) => e > 1440 && t + 1440 < e);
}

export function is24x7(week: WeekSchedule): boolean {
  return week.every((d) => d.length === 1 && d[0][0] === 0 && d[0][1] >= 1440);
}

/** "1:00 am", "12:30 pm", "midnight". */
export function formatClock(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  if (m === 0) return 'midnight';
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'}`;
}

export type HoursState = 'open' | 'closing_soon' | 'closed' | 'always_open';

export interface HoursStatus {
  state: HoursState;
  label: string;
}

/** Live status line for a place, or null when the hours can't be read. */
export function hoursStatus(raw: string | undefined | null, now: Date = new Date()): HoursStatus | null {
  const week = parseOpeningHours(raw);
  if (!week) return null;
  if (is24x7(week)) return { state: 'always_open', label: 'Open 24 hours' };
  const day = weekday(now);
  const t = minutesOf(now);

  // Find the interval we are in (today, or one carried over from yesterday).
  let closesIn: number | null = null;
  let closesAt: number | null = null;
  for (const [s, e] of week[day]) {
    if (t >= s && t < e) {
      closesIn = e - t;
      closesAt = e;
    }
  }
  if (closesIn === null) {
    for (const [, e] of week[(day + 6) % 7]) {
      if (e > 1440 && t + 1440 < e) {
        closesIn = e - 1440 - t;
        closesAt = e - 1440;
      }
    }
  }
  if (closesIn !== null && closesAt !== null) {
    // "…-24:00" followed by tomorrow's "00:00-…" is one continuous opening, not a midnight close.
    if (closesAt === 1440) {
      const next = week[(day + 1) % 7].find(([s]) => s === 0);
      if (next) {
        closesIn += next[1];
        closesAt = next[1];
      }
    }
    if (closesIn <= 60) return { state: 'closing_soon', label: `Closes in ${closesIn} min` };
    return { state: 'open', label: closesAt % 1440 === 0 ? 'Open till midnight' : `Open till ${formatClock(closesAt)}` };
  }

  for (let offset = 0; offset < 8; offset++) {
    const d = (day + offset) % 7;
    const starts = week[d].map(([s]) => s).filter((s) => offset > 0 || s > t).sort((a, b) => a - b);
    if (starts.length) {
      const when = offset === 0 ? formatClock(starts[0]) : offset === 1 ? `tomorrow ${formatClock(starts[0])}` : `${DAY_NAMES[d]} ${formatClock(starts[0])}`;
      return { state: 'closed', label: `Closed · opens ${when}` };
    }
  }
  return { state: 'closed', label: 'Closed' };
}

/** Readable weekly table, one row per day: [["Mon", "12:00 pm – 1:00 am"], …]. */
export function weeklyTable(raw: string | undefined | null): [string, string][] | null {
  const week = parseOpeningHours(raw);
  if (!week) return null;
  return week.map((intervals, i) => [
    DAY_NAMES[i],
    intervals.length === 0
      ? 'Closed'
      : intervals.map(([s, e]) => (s === 0 && e >= 1440 ? 'Open 24 hours' : `${formatClock(s)} – ${formatClock(e)}`)).join(', '),
  ]);
}
