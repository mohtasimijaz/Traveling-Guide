/**
 * Activity tracking for the admin dashboard. Events queue on the device, survive restarts,
 * and upload in batches. Nothing is recorded until the user has given consent.
 */

export type TrackEventType =
  | 'app_open'
  | 'search'
  | 'view_place'
  | 'navigate'
  | 'call'
  | 'save_place'
  | 'filter'
  | 'category'
  | 'report_price'
  | 'rate'
  | 'add_photo'
  | 'submit_place'
  | 'view_event'
  | 'plan_day';

export interface TrackEvent {
  type: TrackEventType;
  at: string;
  deviceId: string;
  userId?: string | null;
  query?: string;
  placeId?: string;
  payload?: Record<string, unknown>;
  lat?: number;
  lng?: number;
}

export interface TrackData {
  query?: string;
  placeId?: string;
  payload?: Record<string, unknown>;
  lat?: number;
  lng?: number;
}

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export type TrackerSink = (events: TrackEvent[]) => Promise<void>;

export interface TrackerOptions {
  sink: TrackerSink;
  storage?: KeyValueStorage;
  maxQueue?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  now?: () => number;
}

const STORAGE_KEY = 'kg.tracking.queue.v1';
const MAX_PAYLOAD_CHARS = 2000;

/** ~110 m precision: enough to see which area people search from, without exact homes. */
export const roundCoord = (n: number) => Math.round(n * 1000) / 1000;

export function sanitizeEvent(type: TrackEventType, data: TrackData, ctx: { deviceId: string; userId?: string | null }, at: Date): TrackEvent {
  const ev: TrackEvent = { type, at: at.toISOString(), deviceId: ctx.deviceId, userId: ctx.userId ?? null };
  if (data.query) ev.query = data.query.trim().slice(0, 120);
  if (data.placeId) ev.placeId = data.placeId.slice(0, 80);
  if (data.payload) {
    try {
      const s = JSON.stringify(data.payload);
      if (s.length <= MAX_PAYLOAD_CHARS) ev.payload = JSON.parse(s);
    } catch {
      // Unserialisable payloads (cycles, BigInt) are dropped rather than crashing the app.
    }
  }
  if (typeof data.lat === 'number' && typeof data.lng === 'number' && Number.isFinite(data.lat) && Number.isFinite(data.lng)) {
    ev.lat = roundCoord(data.lat);
    ev.lng = roundCoord(data.lng);
  }
  return ev;
}

export class Tracker {
  private queue: TrackEvent[] = [];
  private flushing: Promise<void> | null = null;
  private failures = 0;
  private nextAttemptAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private ctx: { deviceId: string; userId?: string | null; enabled: boolean } = { deviceId: 'unknown', enabled: false };
  private readonly maxQueue: number;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly now: () => number;

  constructor(private readonly opts: TrackerOptions) {
    this.maxQueue = opts.maxQueue ?? 500;
    this.batchSize = opts.batchSize ?? 25;
    this.flushIntervalMs = opts.flushIntervalMs ?? 15000;
    this.now = opts.now ?? Date.now;
  }

  get size() {
    return this.queue.length;
  }

  setContext(ctx: Partial<{ deviceId: string; userId: string | null; enabled: boolean }>) {
    this.ctx = { ...this.ctx, ...ctx };
    if (ctx.enabled === false) {
      this.queue = [];
      this.schedulePersist();
    }
  }

  async restore(): Promise<void> {
    if (!this.opts.storage) return;
    try {
      const raw = await this.opts.storage.getItem(STORAGE_KEY);
      const saved = raw ? (JSON.parse(raw) as TrackEvent[]) : [];
      if (Array.isArray(saved)) this.queue = [...saved.filter((e) => e && typeof e.type === 'string'), ...this.queue].slice(-this.maxQueue);
    } catch {
      // A corrupt queue is discarded; tracking must never block the app.
    }
  }

  track(type: TrackEventType, data: TrackData = {}) {
    if (!this.ctx.enabled) return;
    this.queue.push(sanitizeEvent(type, data, this.ctx, new Date(this.now())));
    if (this.queue.length > this.maxQueue) this.queue.splice(0, this.queue.length - this.maxQueue);
    this.schedulePersist();
    if (this.queue.length >= this.batchSize) void this.flush();
  }

  /** Uploads queued events. Concurrent calls share one upload. Failures back off up to a minute. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.queue.length || this.now() < this.nextAttemptAt) return Promise.resolve();
    this.flushing = (async () => {
      try {
        while (this.queue.length) {
          const batch = this.queue.slice(0, this.batchSize);
          await this.opts.sink(batch);
          // Only remove what was sent; new events may have arrived meanwhile.
          this.queue.splice(0, batch.length);
          this.failures = 0;
        }
      } catch {
        this.failures++;
        this.nextAttemptAt = this.now() + Math.min(60000, 1000 * 2 ** this.failures);
      } finally {
        this.flushing = null;
        this.schedulePersist();
      }
    })();
    return this.flushing;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.flush(), this.flushIntervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
  }

  private schedulePersist() {
    if (!this.opts.storage || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.opts.storage!.setItem(STORAGE_KEY, JSON.stringify(this.queue)).catch(() => {});
    }, 500);
  }
}
