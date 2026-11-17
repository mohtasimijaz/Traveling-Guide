import { lazy, Suspense, useEffect, useState } from 'react';
// The editor pulls in the map library (~1 MB), so it loads only when opened.
const PlaceForm = lazy(() => import('../components/PlaceForm').then((m) => ({ default: m.PlaceForm })));
import { sb } from '../lib';
import { cityLabel, cityOptions, type CityId, type DbPlace } from '../placeLib';

type CityFilter = '' | CityId | 'review';

const STATUS_PILL: Record<string, string> = { confirmed: 'ok', estimated: 'warn', unknown: 'grey' };

/** Search, add and edit places. Admin price edits are locked against user reports. */
export function Places() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<DbPlace[]>([]);
  const [editing, setEditing] = useState<DbPlace | 'new' | null>(null);
  const [nonce, setNonce] = useState(0);
  const [toast, setToast] = useState('');
  const [city, setCity] = useState<CityFilter>('');

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  /** Confirms a border place's city and locks it so the next import keeps it. */
  const setPlaceCity = async (p: DbPlace, c: CityId) => {
    const { error } = await sb().from('places').update({ city: c, city_locked: true, city_review: false }).eq('id', p.id);
    if (error) return flash(`Could not save: ${error.message}`);
    flash(`${p.name} is now in ${cityLabel(c)}`);
    setNonce((n) => n + 1);
  };

  useEffect(() => {
    let alive = true;
    const id = setTimeout(async () => {
      let query = sb().from('places').select('*').order('updated_at', { ascending: false }).limit(50);
      if (city === 'review') query = query.eq('city_review', true);
      else if (city) query = query.eq('city', city);
      if (q.trim()) query = query.ilike('name', `%${q.trim().replace(/[%_]/g, '\\$&')}%`).order('name');
      const { data } = await query;
      if (alive) setRows((data ?? []) as DbPlace[]);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q, nonce, city]);

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Places</h1>
        <button className="btn" onClick={() => setEditing('new')}>Add place</button>
      </div>
      <div className="row">
        <input placeholder="Search by name… (empty shows recently changed)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search places" style={{ flex: 1 }} />
        <select value={city} onChange={(e) => setCity(e.target.value as CityFilter)} aria-label="City" style={{ maxWidth: 220 }}>
          <option value="">All cities</option>
          {cityOptions().map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
          <option value="review">Check city (border places)</option>
        </select>
      </div>
      {city === 'review' ? (
        <p className="muted">These places sit near the Islamabad–Rawalpindi border and their address, name and the official boundary disagree. Pick the right city; it stays fixed in future imports.</p>
      ) : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>Area</th><th>City</th><th>Price</th><th>Hours</th><th>Rating</th><th /></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} style={p.is_hidden ? { opacity: 0.5 } : undefined}>
                <td>
                  {p.photo_url ? <span title="Has a photo">📷 </span> : null}
                  {p.name}
                  {p.is_hidden ? ' (hidden)' : ''}
                  {p.source === 'admin' ? <span className="pill grey" style={{ marginLeft: 6 }}>added by admin</span> : null}
                </td>
                <td>{p.category} · {p.kind.replace(/_/g, ' ')}</td>
                <td>{p.area ?? '—'}</td>
                <td>
                  {p.city ? cityLabel(p.city) : '—'}
                  {p.city_review ? <span className="pill warn" style={{ marginLeft: 6 }}>check</span> : null}
                  {p.city_review ? (
                    <div className="row" style={{ marginTop: 4, gap: 4 }}>
                      <button className="btn outline small" onClick={() => void setPlaceCity(p, 'islamabad')}>Islamabad</button>
                      <button className="btn outline small" onClick={() => void setPlaceCity(p, 'rawalpindi')}>Rawalpindi</button>
                    </div>
                  ) : null}
                </td>
                <td>
                  <span className={`pill ${STATUS_PILL[p.price_status] ?? 'grey'}`}>{p.price_status}{p.price_locked ? ' · locked' : ''}</span>{' '}
                  {p.free ? 'Free' : p.price_min != null ? `Rs ${p.price_min}–${p.price_max}` : p.price_band ? `band ${p.price_band}` : ''}
                </td>
                <td style={{ maxWidth: 180 }}>{p.opening_hours ?? <span className="muted">—</span>}</td>
                <td>{p.rating_count ? `★ ${p.rating_avg} (${p.rating_count})` : '—'}</td>
                <td><button className="btn outline small" onClick={() => setEditing(p)}>Edit</button></td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={8} className="muted">No places found.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {editing ? (
        <Suspense fallback={<div className="overlay"><div className="card sheet muted">Loading editor…</div></div>}>
        <PlaceForm
          place={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            flash(editing === 'new' ? 'Place added. It shows in the app now.' : 'Changes saved');
            setNonce((n) => n + 1);
          }}
        />
        </Suspense>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </>
  );
}
