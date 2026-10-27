import { hedged } from '@/lib/http';
import { splitPressStyle } from '@/components/ui';
import { PlacesService } from '@/services/placesService';

const after = <T,>(ms: number, value: T, fail = false) => (signal: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => (fail ? reject(new Error(String(value))) : resolve(value)), ms);
    signal.addEventListener('abort', () => {
      clearTimeout(id);
      reject(new Error('aborted'));
    });
  });

describe('hedged requests (busy free map servers)', () => {
  it('uses the first source when it answers quickly', async () => {
    const second = jest.fn(after(10, 'second'));
    await expect(hedged([after(10, 'first'), second], 100)).resolves.toBe('first');
    expect(second).not.toHaveBeenCalled();
  });

  it('asks the next source when the first is slow, and takes whichever answers first', async () => {
    await expect(hedged([after(500, 'slow'), after(20, 'backup')], 30)).resolves.toBe('backup');
  });

  it('moves on immediately when a source fails', async () => {
    const t0 = Date.now();
    await expect(hedged([after(5, 'down', true), after(5, 'ok')], 10000)).resolves.toBe('ok');
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('cancels the losers', async () => {
    const signals: AbortSignal[] = [];
    const spy = (ms: number, v: string) => (s: AbortSignal) => {
      signals.push(s);
      return after(ms, v)(s);
    };
    await hedged([spy(300, 'a'), spy(10, 'b')], 20);
    expect(signals[0].aborted).toBe(true);
  });

  it('fails with the last error only when every source fails', async () => {
    await expect(hedged([after(5, 'one', true), after(5, 'two', true)], 50)).rejects.toThrow('two');
    await expect(hedged([], 10)).rejects.toThrow();
  });

  it('stops everything when the caller cancels', async () => {
    const c = new AbortController();
    const p = hedged([after(1000, 'x')], 50, c.signal);
    c.abort();
    await expect(p).rejects.toThrow('Aborted');
  });

  it('the places service survives a stalled main server', async () => {
    const fetchJson = jest.fn((url: string, opts: { signal?: AbortSignal }) =>
      url === 'slow'
        ? new Promise((_, reject) => opts.signal?.addEventListener('abort', () => reject(new Error('aborted'))))
        : Promise.resolve({ elements: [{ type: 'node', id: 1, lat: 24.86, lon: 67.03, tags: { amenity: 'cafe', name: 'Backup Cafe' } }] })
    );
    const svc = new PlacesService({ fetchJson: fetchJson as any, overpassEndpoints: ['slow', 'fast'], photonUrl: 'p', hedgeMs: 20 });
    const r = await svc.nearby({ center: { lat: 24.86, lng: 67.03 }, radiusM: 1000 });
    expect(r.places[0].name).toBe('Backup Cafe');
  });
});

describe('splitPressStyle (layout props must reach the outer pressable)', () => {
  it('moves positioning and flex to the outer layer and fills it', () => {
    const { outer, inner } = splitPressStyle([{ flex: 1, height: 46, borderRadius: 12, backgroundColor: 'red' }, { position: 'absolute', bottom: 24, marginTop: 4 }]);
    expect(outer).toEqual({ flex: 1, position: 'absolute', bottom: 24, marginTop: 4 });
    expect(inner).toEqual({ height: 46, borderRadius: 12, backgroundColor: 'red', flexGrow: 1 });
  });
  it('leaves fixed-size controls alone', () => {
    const { outer, inner } = splitPressStyle({ width: 46, height: 46, borderRadius: 23 });
    expect(outer).toEqual({});
    expect(inner).toEqual({ width: 46, height: 46, borderRadius: 23 });
    expect(splitPressStyle(undefined)).toEqual({ outer: {}, inner: {} });
  });
});
