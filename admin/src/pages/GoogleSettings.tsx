import { useEffect, useState } from 'react';
import { sb } from '../lib';

export interface GoogleState {
  enabled: boolean;
  dailyCap: number;
  usedToday: number;
}

export interface GoogleStore {
  load(): Promise<GoogleState>;
  save(enabled: boolean, dailyCap: number): Promise<void>;
}

const todayInPakistan = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);

export const supabaseGoogle: GoogleStore = {
  async load() {
    const [setting, usage] = await Promise.all([
      sb().from('app_settings').select('value').eq('key', 'google').maybeSingle(),
      sb().from('google_usage').select('calls').eq('day', todayInPakistan()).maybeSingle(),
    ]);
    if (setting.error) throw new Error(setting.error.message);
    const v = (setting.data?.value ?? {}) as { enabled?: boolean; daily_cap?: number };
    return { enabled: v.enabled === true, dailyCap: Number(v.daily_cap) || 0, usedToday: usage.data?.calls ?? 0 };
  },
  async save(enabled, dailyCap) {
    const { error } = await sb().from('app_settings').upsert({ key: 'google', value: { enabled, daily_cap: dailyCap } }, { onConflict: 'key' });
    if (error) throw new Error(error.message);
  },
};

export const MAX_DAILY_CAP = 100000;

/**
 * Google places fill gaps where our own data is thin. Each lookup counts towards today's cap; at the
 * cap the app quietly uses only our own data until midnight (Pakistan time), so Google can't bill
 * beyond what the cap allows.
 */
export function GoogleSettings({ store = supabaseGoogle }: { store?: GoogleStore }) {
  const [state, setState] = useState<GoogleState | null>(null);
  const [capText, setCapText] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    store
      .load()
      .then((s) => {
        if (!alive) return;
        setState(s);
        setEnabled(s.enabled);
        setCapText(String(s.dailyCap));
      })
      .catch((e: Error) => alive && setStatus(`Could not load Google settings (${e.message}). Run the 20261103000000_google_places.sql migration first.`));
    return () => {
      alive = false;
    };
  }, [store]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const cap = Number(capText.replace(/[,\s]/g, ''));
    if (!capText.trim() || !Number.isInteger(cap) || cap < 0 || cap > MAX_DAILY_CAP) {
      setError(`Enter a whole number from 0 to ${MAX_DAILY_CAP.toLocaleString('en-GB')}`);
      return;
    }
    setError('');
    setBusy(true);
    setStatus('');
    try {
      await store.save(enabled, cap);
      setState((s) => (s ? { ...s, enabled, dailyCap: cap } : s));
      setStatus('Saved. Phones use the new setting straight away.');
    } catch (err) {
      setStatus(`Could not save: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ marginTop: 28 }} aria-label="Google places">
      <h2>Google places</h2>
      <p className="muted">
        Where our own data has few places near someone, or a search finds little, the app also asks Google. Each lookup counts towards
        today's limit; when it's reached, the app uses only our own data until midnight. Google's free monthly allowance is about 5,000
        lookups of each kind (roughly 160 a day).
      </p>
      {state ? (
        <form className="card" onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 560 }} aria-label="Google places settings" noValidate>
          <p style={{ margin: 0 }} data-testid="google-usage">
            Used today: <strong>{state.usedToday.toLocaleString('en-GB')}</strong> of {state.dailyCap.toLocaleString('en-GB')}
          </p>
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Use Google places
          </label>
          <label>
            Daily limit (lookups per day)
            <input value={capText} onChange={(e) => setCapText(e.target.value)} inputMode="numeric" />
            {error ? <span className="error">{error}</span> : null}
          </label>
          <div className="row">
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save Google settings'}</button>
          </div>
          {status ? <p role="status" style={{ margin: 0 }}>{status}</p> : null}
        </form>
      ) : (
        <p className="muted">{status || 'Loading…'}</p>
      )}
    </section>
  );
}
