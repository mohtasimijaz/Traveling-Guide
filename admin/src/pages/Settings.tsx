import { useEffect, useState } from 'react';
import { DEFAULT_PLANNER_SETTINGS, parsePlannerSettings, plannerSettingsToRow, type PlannerSettings } from '../../../app/src/lib/fares';
import { formatWhen, sb } from '../lib';
import { GoogleSettings, type GoogleStore } from './GoogleSettings';

export interface SettingsStore {
  load(): Promise<{ value: unknown; updated_at: string | null } | null>;
  save(value: Record<string, number>): Promise<void>;
}

export const supabaseSettings: SettingsStore = {
  async load() {
    const { data, error } = await sb().from('app_settings').select('value, updated_at').eq('key', 'planner').maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  },
  async save(value) {
    const { error } = await sb().from('app_settings').upsert({ key: 'planner', value }, { onConflict: 'key' });
    if (error) throw new Error(error.message);
  },
};

/** The fields shown, with the same limits the app accepts (anything else falls back to defaults there). */
const FIELDS: { key: keyof PlannerSettings; label: string; hint: string; min: number; max: number }[] = [
  { key: 'petrolPerLitre', label: 'Petrol (Rs per litre)', hint: 'Used for "My car" and "My bike" fuel cost', min: 50, max: 2000 },
  { key: 'rickshawBase', label: 'Rickshaw: starting fare', hint: 'Rs per ride', min: 0, max: 2000 },
  { key: 'rickshawPerKm', label: 'Rickshaw: per km', hint: 'Rs per km on the road', min: 1, max: 500 },
  { key: 'rideCarBase', label: 'Ride app (car): starting fare', hint: 'Careem / Yango / inDrive mini', min: 0, max: 3000 },
  { key: 'rideCarPerKm', label: 'Ride app (car): per km', hint: 'Rs per km on the road', min: 1, max: 800 },
  { key: 'rideBikeBase', label: 'Bike ride: starting fare', hint: 'Rs per ride, one passenger', min: 0, max: 1000 },
  { key: 'rideBikePerKm', label: 'Bike ride: per km', hint: 'Rs per km on the road', min: 1, max: 300 },
  { key: 'busFare', label: 'Bus / metro ticket', hint: 'Rs per person per trip', min: 0, max: 1000 },
  { key: 'parking', label: 'Parking per stop (car)', hint: 'Bikes are counted at 40% of this', min: 0, max: 2000 },
];

/** Planner prices the admin keeps up to date; the app picks them up next time it opens the planner. */
export function Settings({ store = supabaseSettings, googleStore }: { store?: SettingsStore; googleStore?: GoogleStore }) {
  const [values, setValues] = useState<Record<keyof PlannerSettings, string> | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof PlannerSettings, string>>>({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const toText = (s: PlannerSettings) => Object.fromEntries(FIELDS.map((f) => [f.key, String(s[f.key])])) as Record<keyof PlannerSettings, string>;
    store
      .load()
      .then((row) => {
        if (!alive) return;
        setValues(toText(parsePlannerSettings(row?.value)));
        setUpdatedAt(row?.updated_at ?? null);
      })
      .catch((e: Error) => {
        if (!alive) return;
        setValues(toText(DEFAULT_PLANNER_SETTINGS));
        setStatus(`Could not load saved settings (${e.message}). Showing defaults.`);
      });
    return () => {
      alive = false;
    };
  }, [store]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!values) return;
    const errs: typeof errors = {};
    const out = { ...DEFAULT_PLANNER_SETTINGS };
    for (const f of FIELDS) {
      const n = Number(values[f.key].replace(/[,\s]/g, ''));
      if (!values[f.key].trim() || !Number.isFinite(n) || n < f.min || n > f.max) errs[f.key] = `Enter a number from ${f.min} to ${f.max}`;
      else out[f.key] = n;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setStatus('');
    try {
      await store.save(plannerSettingsToRow(out));
      setUpdatedAt(new Date().toISOString());
      setStatus('Saved. The app uses these prices from the next plan.');
    } catch (err) {
      setStatus(`Could not save: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1>Settings</h1>
      <h2>Planner prices</h2>
      <p className="muted">
        The day planner uses these to estimate fares and fuel. Check them when petrol prices change (usually on the 1st and 16th of each month).
        {updatedAt ? ` Last saved ${formatWhen(updatedAt)}.` : ''}
      </p>
      {!values ? (
        <p className="muted">Loading…</p>
      ) : (
        <form className="card" onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 560 }} aria-label="Planner prices" noValidate>
          {FIELDS.map((f) => (
            <label key={f.key}>
              {f.label}
              <input
                value={values[f.key]}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                inputMode="decimal"
                aria-describedby={`${f.key}-hint`}
              />
              <span id={`${f.key}-hint`} className="muted" style={{ fontWeight: 400, fontSize: 13 }}>{f.hint}</span>
              {errors[f.key] ? <span className="error">{errors[f.key]}</span> : null}
            </label>
          ))}
          <div className="row">
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save prices'}</button>
          </div>
          {status ? <p role="status" style={{ margin: 0 }}>{status}</p> : null}
        </form>
      )}
      <GoogleSettings store={googleStore} />
    </>
  );
}
