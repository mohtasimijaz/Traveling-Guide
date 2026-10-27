import { backoffMs, fetchJson, HttpError } from '@/lib/http';
import { roundCoord, sanitizeEvent, Tracker, type KeyValueStorage, type TrackEvent } from '@/lib/tracking';

const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null } }) as unknown as Response;

describe('fetchJson', () => {
  const noSleep = jest.fn(async () => {});
  beforeEach(() => noSleep.mockClear());

  it('returns JSON on success', async () => {
    const f = jest.fn(async () => res(200, { ok: 1 }));
    await expect(fetchJson('u', { fetchImpl: f as any, sleep: noSleep })).resolves.toEqual({ ok: 1 });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('retries 429 and 5xx, honouring Retry-After', async () => {
    const f = jest.fn().mockResolvedValueOnce(res(429, {}, { 'retry-after': '3' })).mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(200, [1]));
    await expect(fetchJson('u', { fetchImpl: f, sleep: noSleep, retries: 2 })).resolves.toEqual([1]);
    expect(noSleep).toHaveBeenNthCalledWith(1, 3000);
    expect(noSleep).toHaveBeenNthCalledWith(2, 1000);
  });
  it('does not retry client errors', async () => {
    const f = jest.fn(async () => res(404));
    await expect(fetchJson('u', { fetchImpl: f as any, sleep: noSleep })).rejects.toBeInstanceOf(HttpError);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('retries network errors then gives up with the last error', async () => {
    const f = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(fetchJson('u', { fetchImpl: f as any, sleep: noSleep, retries: 2 })).rejects.toThrow('Network request failed');
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('times out hung requests', async () => {
    const f = jest.fn((_u: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))));
    await expect(fetchJson('u', { fetchImpl: f as any, sleep: noSleep, timeoutMs: 20, retries: 0 })).rejects.toThrow('aborted');
  });
  it('stops immediately when the caller cancels', async () => {
    const controller = new AbortController();
    controller.abort();
    const f = jest.fn();
    await expect(fetchJson('u', { fetchImpl: f, signal: controller.signal })).rejects.toThrow('Aborted');
    expect(f).not.toHaveBeenCalled();
  });
  it('caps backoff', () => {
    expect(backoffMs(0)).toBe(500);
    expect(backoffMs(10)).toBe(8000);
    expect(backoffMs(0, '999')).toBe(10000);
    expect(backoffMs(1, 'soon')).toBe(1000);
  });
});

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}

describe('sanitizeEvent', () => {
  const ctx = { deviceId: 'dev1', userId: null };
  it('rounds location to ~100 m and trims long text', () => {
    const e = sanitizeEvent('search', { query: `  ${'x'.repeat(300)}  `, lat: 24.860712, lng: 67.029287 }, ctx, new Date(0));
    expect(e.query).toHaveLength(120);
    expect(e.lat).toBe(24.861);
    expect(e.lng).toBe(67.029);
    expect(roundCoord(-0.0004)).toBe(-0);
  });
  it('drops oversized or unserialisable payloads instead of crashing', () => {
    const cyclic: any = {};
    cyclic.self = cyclic;
    expect(sanitizeEvent('search', { payload: cyclic }, ctx, new Date(0)).payload).toBeUndefined();
    expect(sanitizeEvent('search', { payload: { big: 'x'.repeat(5000) } }, ctx, new Date(0)).payload).toBeUndefined();
    expect(sanitizeEvent('search', { payload: { ok: 1 } }, ctx, new Date(0)).payload).toEqual({ ok: 1 });
    expect(sanitizeEvent('search', { lat: NaN, lng: 1 }, ctx, new Date(0)).lat).toBeUndefined();
  });
});

describe('Tracker', () => {
  it('records nothing without consent', async () => {
    const sink = jest.fn(async () => {});
    const t = new Tracker({ sink });
    t.setContext({ deviceId: 'd' });
    t.track('search', { query: 'x' });
    expect(t.size).toBe(0);
  });

  it('batches uploads and empties the queue on success', async () => {
    const sent: TrackEvent[][] = [];
    const t = new Tracker({ sink: async (b) => void sent.push(b), batchSize: 10 });
    t.setContext({ deviceId: 'd', enabled: true });
    for (let i = 0; i < 25; i++) t.track('view_place', { placeId: `p${i}` });
    await t.flush();
    expect(t.size).toBe(0);
    expect(sent.flat()).toHaveLength(25);
    expect(sent.every((b) => b.length <= 10)).toBe(true);
    expect(sent.flat()[0]).toMatchObject({ type: 'view_place', deviceId: 'd', placeId: 'p0' });
  });

  it('keeps events and backs off when the upload fails', async () => {
    let now = 1000;
    const sink = jest.fn<Promise<void>, []>(async () => {
      throw new Error('offline');
    });
    const t = new Tracker({ sink, now: () => now, batchSize: 100 });
    t.setContext({ deviceId: 'd', enabled: true });
    t.track('search');
    await t.flush();
    expect(t.size).toBe(1);
    await t.flush(); // still inside the backoff window
    expect(sink).toHaveBeenCalledTimes(1);
    now += 61000;
    sink.mockImplementation(async () => {});
    await t.flush();
    expect(t.size).toBe(0);
  });

  it('shares one upload between concurrent flushes', async () => {
    let release!: () => void;
    const sink = jest.fn(() => new Promise<void>((r) => (release = r)));
    const t = new Tracker({ sink, batchSize: 100 });
    t.setContext({ deviceId: 'd', enabled: true });
    t.track('search');
    const a = t.flush();
    const b = t.flush();
    release();
    await Promise.all([a, b]);
    expect(sink).toHaveBeenCalledTimes(1);
  });

  it('does not lose events tracked during an upload', async () => {
    const sent: string[] = [];
    const t = new Tracker({
      sink: async (b) => {
        await new Promise((r) => setTimeout(r, 5));
        sent.push(...b.map((e) => e.type));
      },
      batchSize: 100,
    });
    t.setContext({ deviceId: 'd', enabled: true });
    t.track('search');
    const p = t.flush();
    t.track('navigate'); // arrives while the first upload is in flight
    await p;
    expect(t.size).toBe(0);
    expect(sent).toEqual(['search', 'navigate']);
  });

  it('caps the queue so a long offline period cannot exhaust memory', () => {
    const t = new Tracker({ sink: async () => { throw new Error('x'); }, maxQueue: 50, batchSize: 1000 });
    t.setContext({ deviceId: 'd', enabled: true });
    for (let i = 0; i < 500; i++) t.track('view_place', { placeId: String(i) });
    expect(t.size).toBe(50);
  });

  it('persists and restores the queue, ignoring corrupt data', async () => {
    jest.useFakeTimers();
    const storage = memoryStorage();
    const t = new Tracker({ sink: async () => { throw new Error('offline'); }, storage, batchSize: 100 });
    t.setContext({ deviceId: 'd', enabled: true });
    t.track('search', { query: 'nihari' });
    jest.advanceTimersByTime(600);
    jest.useRealTimers();
    await Promise.resolve();
    const restored = new Tracker({ sink: async () => {}, storage });
    await restored.restore();
    expect(restored.size).toBe(1);
    storage.data.set('kg.tracking.queue.v1', '{not json');
    const broken = new Tracker({ sink: async () => {}, storage });
    await expect(broken.restore()).resolves.toBeUndefined();
    expect(broken.size).toBe(0);
  });

  it('clears the queue when consent is withdrawn', () => {
    const t = new Tracker({ sink: async () => {}, batchSize: 100 });
    t.setContext({ deviceId: 'd', enabled: true });
    t.track('search');
    t.setContext({ enabled: false });
    expect(t.size).toBe(0);
  });
});
