export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface FetchJsonOptions {
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Extra attempts after the first one, for network errors, 429 and 5xx. */
  retries?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

export function backoffMs(attempt: number, retryAfterHeader?: string | null): number {
  const retryAfter = retryAfterHeader ? parseInt(retryAfterHeader, 10) : NaN;
  if (Number.isFinite(retryAfter) && retryAfter >= 0) return Math.min(retryAfter * 1000, 10000);
  return Math.min(500 * 2 ** attempt, 8000);
}

/**
 * Runs `tasks` as hedged requests: the first starts now; each next one starts when the previous
 * fails or after `hedgeMs` without an answer. The first success wins and the rest are cancelled.
 * Used for the free OpenStreetMap servers, which are sometimes slow for tens of seconds.
 */
export function hedged<T>(tasks: ((signal: AbortSignal) => Promise<T>)[], hedgeMs: number, outer?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (!tasks.length) return reject(new Error('No sources to try'));
    const controllers: AbortController[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    let started = 0;
    let failed = 0;
    let settled = false;
    let lastError: unknown;
    const finish = () => {
      settled = true;
      timers.forEach(clearTimeout);
      controllers.forEach((c) => c.abort());
      outer?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      finish();
      reject(new Error('Aborted'));
    };
    outer?.addEventListener('abort', onAbort);
    const startNext = () => {
      if (settled || started >= tasks.length) return;
      const controller = new AbortController();
      controllers.push(controller);
      const task = tasks[started++];
      if (started < tasks.length) timers.push(setTimeout(startNext, hedgeMs));
      task(controller.signal).then(
        (value) => {
          if (settled) return;
          finish();
          resolve(value);
        },
        (e) => {
          if (settled) return;
          lastError = e;
          failed++;
          if (failed >= tasks.length) {
            finish();
            reject(lastError instanceof Error ? lastError : new Error('All sources failed'));
          } else {
            // Start the next source now instead of waiting for its timer.
            timers.forEach(clearTimeout);
            timers.length = 0;
            startNext();
          }
        }
      );
    };
    if (outer?.aborted) return onAbort();
    startNext();
  });
}

/** fetch + JSON with a timeout, retries with backoff, and caller cancellation. */
export async function fetchJson<T = unknown>(url: string, opts: FetchJsonOptions = {}): Promise<T> {
  const { method = 'GET', body, headers, timeoutMs = 15000, retries = 2, signal, fetchImpl = fetch, sleep = defaultSleep } = opts;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw new Error('Aborted');
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let retryAfter: string | null = null;
    try {
      const res = await fetchImpl(url, { method, body, headers, signal: controller.signal });
      if (res.ok) return (await res.json()) as T;
      lastError = new HttpError(res.status, `Request failed with status ${res.status}`);
      if (!RETRYABLE.has(res.status)) throw lastError;
      retryAfter = res.headers?.get?.('retry-after') ?? null;
    } catch (e) {
      if (e instanceof HttpError && !RETRYABLE.has(e.status)) throw e;
      if (signal?.aborted) throw new Error('Aborted');
      lastError = e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
    if (attempt < retries) await sleep(backoffMs(attempt, retryAfter));
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}
