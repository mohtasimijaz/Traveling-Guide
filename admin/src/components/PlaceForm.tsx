import { useState } from 'react';
import { sb } from '../lib';
import {
  buildPlaceRow,
  CATEGORY_LABELS,
  changedFields,
  cityOptions,
  DAY_NAMES,
  draftFromPlace,
  emptyDraft,
  KINDS,
  parseCoordinates,
  regionStarts,
  resizeImage,
  type Category,
  type CityId,
  type DbPlace,
  type PlaceDraft,
  type PlaceRowOut,
} from '../placeLib';
import { MapPicker } from './MapPicker';

export interface PlaceSaver {
  create(row: PlaceRowOut): Promise<string>;
  update(id: string, fields: Partial<PlaceRowOut>): Promise<void>;
  uploadPhoto(placeId: string, file: File, makeMain: boolean): Promise<void>;
}

/** Talks to Supabase. Admin uploads go to the admin's own folder (storage policy) and are approved at once. */
export const supabaseSaver: PlaceSaver = {
  async create(row) {
    const id = `admin:${crypto.randomUUID()}`;
    const { error } = await sb().from('places').insert({ id, ...row, source: 'admin' });
    if (error) throw new Error(error.message);
    return id;
  },
  async update(id, fields) {
    if (!Object.keys(fields).length) return;
    const { error } = await sb().from('places').update(fields).eq('id', id);
    if (error) throw new Error(error.message);
  },
  async uploadPhoto(placeId, file, makeMain) {
    if (!/^image\//.test(file.type)) throw new Error('Choose an image file');
    const db = sb();
    const { data: auth } = await db.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) throw new Error('Your session expired. Sign in again.');
    const blob = await resizeImage(file);
    const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const up = await db.storage.from('place-photos').upload(path, blob, { contentType: 'image/jpeg' });
    if (up.error) throw new Error(up.error.message);
    // Inserts must start as pending (database rule); admins then approve their own upload.
    const ins = await db.from('photos').insert({ place_id: placeId, storage_path: path }).select('id').single();
    if (ins.error) throw new Error(ins.error.message);
    const appr = await db.from('photos').update({ status: 'approved' }).eq('id', ins.data.id);
    if (appr.error) throw new Error(appr.error.message);
    if (makeMain) {
      const url = db.storage.from('place-photos').getPublicUrl(path).data.publicUrl;
      const main = await db.from('places').update({ photo_url: url, photo_credit: 'Travelling Guide' }).eq('id', placeId);
      if (main.error) throw new Error(main.error.message);
    }
  },
};

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label>
      {label}
      {children}
      {error ? <span className="error">{error}</span> : null}
    </label>
  );
}

export function PlaceForm({ place, onClose, onSaved, saver = supabaseSaver }: { place: DbPlace | null; onClose: () => void; onSaved: () => void; saver?: PlaceSaver }) {
  const [d, setD] = useState<PlaceDraft>(() => (place ? draftFromPlace(place) : emptyDraft()));
  const [coordText, setCoordText] = useState(place ? `${place.lat.toFixed(6)}, ${place.lng.toFixed(6)}` : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [makeMain, setMakeMain] = useState(!place?.photo_url);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  // Which city the map opens on for a new place.
  const regions = regionStarts();
  const [mapRegion, setMapRegion] = useState(regions[0].id);

  const set = <K extends keyof PlaceDraft>(k: K, v: PlaceDraft[K]) => setD((cur) => ({ ...cur, [k]: v }));
  const setDay = (i: number, patch: Partial<PlaceDraft['week'][number]>) => setD((cur) => ({ ...cur, week: cur.week.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const { row, errors: errs } = buildPlaceRow(d);
    setErrors(errs);
    if (!row) return;
    setBusy(true);
    setServerError('');
    try {
      const id = place ? place.id : await saver.create(row);
      if (place) await saver.update(place.id, changedFields(place, row));
      if (photo) await saver.uploadPhoto(id, photo, makeMain);
      onSaved();
      onClose();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={onClose}>
      <form className="card sheet" onClick={(e) => e.stopPropagation()} onSubmit={save} aria-label={place ? `Edit ${place.name}` : 'Add a place'} noValidate>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>{place ? `Edit ${place.name}` : 'Add a place'}</h2>
          <button type="button" className="btn outline small" onClick={onClose}>Close</button>
        </div>

        <Field label="Name" error={errors.name}>
          <input value={d.name} onChange={(e) => set('name', e.target.value)} maxLength={120} autoFocus={!place} />
        </Field>

        <div className="row">
          <Field label="Category">
            <select
              value={d.category}
              onChange={(e) => {
                const c = e.target.value as Category;
                setD((cur) => ({ ...cur, category: c, kind: KINDS[c][0][0] }));
              }}
            >
              {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
                <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
              ))}
            </select>
          </Field>
          <Field label="Type" error={errors.kind}>
            <select value={d.kind} onChange={(e) => set('kind', e.target.value)}>
              {KINDS[d.category].map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </Field>
        </div>

        <fieldset className="group">
          <legend>Location</legend>
          {!place && d.lat == null ? (
            <Field label="Open the map on">
              <select value={mapRegion} onChange={(e) => setMapRegion(e.target.value)}>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </Field>
          ) : null}
          <MapPicker
            center={(regions.find((r) => r.id === mapRegion) ?? regions[0]).center}
            value={d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null}
            onChange={(p) => {
              setD((cur) => ({ ...cur, lat: p.lat, lng: p.lng }));
              setCoordText(`${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`);
            }}
          />
          <Field label="Or paste coordinates / a Google Maps link" error={errors.location}>
            <input
              value={coordText}
              placeholder="24.8607, 67.0292"
              onChange={(e) => {
                setCoordText(e.target.value);
                const p = parseCoordinates(e.target.value);
                if (p) setD((cur) => ({ ...cur, lat: p.lat, lng: p.lng }));
              }}
            />
          </Field>
          <div className="row">
            <Field label="Address (optional)"><input value={d.address} onChange={(e) => set('address', e.target.value)} placeholder="12 Burns Road, Saddar" /></Field>
            <Field label="Area (optional)"><input value={d.area} onChange={(e) => set('area', e.target.value)} placeholder="Saddar" /></Field>
            <Field label="City">
              <select value={d.city} onChange={(e) => set('city', e.target.value as '' | CityId)} aria-label="City">
                <option value="">Automatic (official boundary)</option>
                {cityOptions().map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            </Field>
          </div>
          {place?.city_review && !d.city ? <p className="muted" style={{ margin: 0 }}>This place is near a city border. Pick its city to confirm it.</p> : null}
        </fieldset>

        <div className="row">
          <Field label="Phone (optional)" error={errors.phone}><input value={d.phone} onChange={(e) => set('phone', e.target.value)} placeholder="021 3456 7890" inputMode="tel" /></Field>
          <Field label="Website (optional)" error={errors.website}><input value={d.website} onChange={(e) => set('website', e.target.value)} placeholder="example.com" /></Field>
        </div>

        <fieldset className="group">
          <legend>Opening hours</legend>
          <div className="row">
            {(['unknown', 'week', 'raw'] as const).map((m) => (
              <label key={m} style={{ flexDirection: 'row', alignItems: 'center', fontWeight: 600 }}>
                <input type="radio" name="hoursMode" checked={d.hoursMode === m} onChange={() => set('hoursMode', m)} />
                {m === 'unknown' ? 'Not known' : m === 'week' ? 'Weekly' : 'Advanced (text)'}
              </label>
            ))}
          </div>
          {d.hoursMode === 'week' ? (
            <div className="hours">
              {d.week.map((day, i) => (
                <div key={DAY_NAMES[i]} className="row hours-row">
                  <span style={{ width: 96, fontWeight: 600 }}>{DAY_NAMES[i]}</span>
                  <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <input type="checkbox" checked={day.closed} onChange={(e) => setDay(i, { closed: e.target.checked })} /> Closed
                  </label>
                  {!day.closed ? (
                    <>
                      <input type="time" value={day.open === '24:00' ? '00:00' : day.open} onChange={(e) => setDay(i, { open: e.target.value })} aria-label={`${DAY_NAMES[i]} opens`} />
                      <span>to</span>
                      <input type="time" value={day.close === '24:00' ? '00:00' : day.close} onChange={(e) => setDay(i, { close: e.target.value === '00:00' ? '24:00' : e.target.value })} aria-label={`${DAY_NAMES[i]} closes`} />
                    </>
                  ) : null}
                  {i === 0 ? (
                    <button type="button" className="btn outline small" onClick={() => setD((cur) => ({ ...cur, week: cur.week.map(() => ({ ...cur.week[0] })) }))}>
                      Copy to all days
                    </button>
                  ) : null}
                </div>
              ))}
              <span className="muted" style={{ fontSize: 13 }}>Closing at 12:00 am means open until midnight. A closing time earlier than opening means open past midnight.</span>
            </div>
          ) : null}
          {d.hoursMode === 'raw' ? (
            <input value={d.hoursRaw} onChange={(e) => set('hoursRaw', e.target.value)} placeholder="Mo-Sa 11:00-15:00,18:00-23:30; Su off" aria-label="Opening hours text" />
          ) : null}
          {errors.hours ? <span className="error">{errors.hours}</span> : null}
        </fieldset>

        <fieldset className="group">
          <legend>Price</legend>
          <div className="row">
            <Field label={d.category === 'stay' ? 'Min Rs per night' : 'Min Rs per person'}><input value={d.priceMin} onChange={(e) => set('priceMin', e.target.value)} inputMode="numeric" /></Field>
            <Field label="Max Rs"><input value={d.priceMax} onChange={(e) => set('priceMax', e.target.value)} inputMode="numeric" /></Field>
            <Field label="Budget band">
              <select value={d.priceBand} onChange={(e) => set('priceBand', e.target.value)}>
                <option value="">—</option>
                <option value="1">1 (cheapest)</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4 (priciest)</option>
              </select>
            </Field>
          </div>
          <label style={{ flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={d.free} onChange={(e) => set('free', e.target.checked)} /> Free entry
          </label>
          {errors.price ? <span className="error">{errors.price}</span> : null}
          <span className="muted" style={{ fontSize: 13 }}>A price you set shows as confirmed and is locked against user reports.</span>
        </fieldset>

        <Field label="Good to know (shown on the place page)" error={errors.tips}>
          <textarea rows={3} value={d.tips} onChange={(e) => set('tips', e.target.value)} maxLength={500} placeholder="Busiest after Isha. Family seating upstairs." />
        </Field>

        <fieldset className="group">
          <legend>Photo</legend>
          {place?.photo_url ? <img className="photo" src={place.photo_url} alt={`Current photo of ${place.name}`} /> : null}
          <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} aria-label="Upload a photo" />
          {photo ? (
            <label style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={makeMain} onChange={(e) => setMakeMain(e.target.checked)} /> Use as the main photo
            </label>
          ) : null}
          <span className="muted" style={{ fontSize: 13 }}>Resized to about 200 KB before upload. Admin photos appear straight away.</span>
        </fieldset>

        <label style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={d.hidden} onChange={(e) => set('hidden', e.target.checked)} /> Hide from the app (closed or wrong)
        </label>

        {Object.keys(errors).length ? <div className="error" role="alert">Please fix the highlighted fields.</div> : null}
        {serverError ? <div className="error" role="alert">{serverError}</div> : null}
        <div className="row">
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : place ? 'Save changes' : 'Add place'}</button>
          <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
