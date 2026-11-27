// Times for "Plan my day": start now or at any time, finish at any time (even after midnight).

export const DAY_MIN = 24 * 60;
/** A day out may end after midnight, up to this time the next morning. */
export const LATEST_NEXT_DAY_END = 4 * 60;
/** The shortest day the planner will plan. */
export const MIN_DAY_MIN = 3 * 60;

export type PlanDay = 'today' | 'tomorrow';

/** Minutes after midnight, rounded up to the next `step` minutes ("now" never starts in the past). */
export function nowMinutes(now: Date, step = 5): number {
  const m = now.getHours() * 60 + now.getMinutes() + (now.getSeconds() > 0 ? 1 : 0);
  return Math.min(DAY_MIN - step, Math.ceil(m / step) * step);
}

/**
 * Where a finish time lands on the day's timeline. An early-morning finish at or before the start
 * (1:00 am after a 6:00 pm start) is the next day; any other time is the same day.
 */
export function resolveEnd(startMin: number, endClock: number): number {
  return endClock <= startMin && endClock <= LATEST_NEXT_DAY_END ? endClock + DAY_MIN : endClock;
}

/** True when the finish lands on the next day. */
export const endsNextDay = (startMin: number, endClock: number) => resolveEnd(startMin, endClock) >= DAY_MIN;

/**
 * Keeps the finish time if the day is still long enough; otherwise the first of `presets` (clock
 * minutes) that is, else 4 hours after the start (which may be after midnight).
 */
export function fitEnd(startMin: number, endClock: number, presets: readonly number[]): number {
  if (resolveEnd(startMin, endClock) - startMin >= MIN_DAY_MIN) return endClock;
  const preset = presets.find((m) => resolveEnd(startMin, m) - startMin >= MIN_DAY_MIN);
  if (preset !== undefined) return preset;
  return (startMin + 4 * 60) % DAY_MIN;
}

/** The calendar day of the plan, at midnight local time. */
export function planDate(day: PlanDay, now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (day === 'tomorrow') d.setDate(d.getDate() + 1);
  return d;
}

/** "2026-11-24" in local time, for saving with a plan. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The date saved with a plan, or null if it is missing or unreadable (older saved plans). */
export function fromIsoDay(s: string | undefined): Date | null {
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Starting choices when the planner opens: now during the day, tomorrow morning late at night. */
export function initialStart(nowMin: number): { day: PlanDay; start: 'now' | number } {
  if (nowMin >= 20 * 60) return { day: 'tomorrow', start: 10 * 60 };
  if (nowMin >= 9 * 60 + 30) return { day: 'today', start: 'now' };
  return { day: 'today', start: 10 * 60 };
}

/** One step of the time picker's hour or minute buttons, wrapping around the clock. */
export function stepTime(clock: number, part: 'hour' | 'minute', dir: 1 | -1, minuteStep = 1): number {
  const h = Math.floor(clock / 60);
  const m = clock % 60;
  if (part === 'hour') return ((((h + dir) % 24) + 24) % 24) * 60 + m;
  const next = (Math.round(m / minuteStep) * minuteStep + dir * minuteStep + 60) % 60;
  return h * 60 + next;
}

/** Sets the hour as typed on a 12-hour clock (1–12), keeping am/pm and the minutes. */
export function setHour12(clock: number, hour12: number): number {
  const h = Math.min(12, Math.max(1, Math.round(hour12))) % 12;
  const pm = clock >= 12 * 60;
  return (h + (pm ? 12 : 0)) * 60 + (clock % 60);
}

/** Sets the minutes as typed (0–59), keeping the hour. */
export function setMinute(clock: number, minute: number): number {
  return Math.floor(clock / 60) * 60 + Math.min(59, Math.max(0, Math.round(minute)));
}

/** Switches a clock time between am and pm. */
export function setHalf(clock: number, half: 'am' | 'pm'): number {
  const isPm = clock >= 12 * 60;
  if (half === 'pm' && !isPm) return clock + 12 * 60;
  if (half === 'am' && isPm) return clock - 12 * 60;
  return clock;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Tue 24 Nov": a plan shared on WhatsApp is read on other days, so it carries its date. */
export function shortDate(d: Date): string {
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** Whether a plan's saved day is today or tomorrow (null for any other day, or none saved). */
export function relativeDay(iso: string | undefined, now: Date): PlanDay | null {
  if (!iso) return null;
  if (iso === isoDay(planDate('today', now))) return 'today';
  if (iso === isoDay(planDate('tomorrow', now))) return 'tomorrow';
  return null;
}
