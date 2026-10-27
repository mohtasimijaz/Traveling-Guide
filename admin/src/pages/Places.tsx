import { lazy, Suspense, useEffect, useState } from 'react';
// The editor pulls in the map library (~1 MB), so it loads only when opened.
const PlaceForm = lazy(() => import('../components/PlaceForm').then((m) => ({ default: m.PlaceForm })));
import { sb } from '../lib';
import type { DbPlace } from '../placeLib';

const STATUS_PILL: Record<string, string> = { confirmed: 'ok', estimated: 'warn', unknown: 'grey' };

/** Search, add and edit places. Admin price edits are locked against user reports. */
export function Places() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<DbPlace[]>([]);
  const [editing, setEditing] = useState<DbPlace | 'new' | null>(null);
  const [nonce, setNonce] = useState(0);
  const [toast, setToast] = useState('');

  useEffect(() => {
    let alive = true;
    const id = setTimeout(async () => {
      let query = sb().from('places').select('*').order('updated_at', { ascending: false }).limit(50);
      if (q.trim()) query = query.ilike('name', `%${q.trim().replace(/[%_]/g, '\\$&')}%`).order('name');
      const { data } = await query;
      if (alive) setRows((data ?? []) as DbPlace[]);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q, nonce]);

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Places</h1>
        <button className="btn" onClick={() => setEditing('new')}>Add place</button>
      </div>
      <input placeholder="Search by name… (empty shows recently changed)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search places" />
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>Area</th><th>Price</th><th>Hours</th><th>Rating</th><th /></tr></thead>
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
                  <span className={`pill ${STATUS_PILL[p.price_status] ?? 'grey'}`}>{p.price_status}{p.price_locked ? ' · locked' : ''}</span>{' '}
                  {p.free ? 'Free' : p.price_min != null ? `Rs ${p.price_min}–${p.price_max}` : p.price_band ? `band ${p.price_band}` : ''}
                </td>
                <td style={{ maxWidth: 180 }}>{p.opening_hours ?? <span className="muted">—</span>}</td>
                <td>{p.rating_count ? `★ ${p.rating_avg} (${p.rating_count})` : '—'}</td>
                <td><button className="btn outline small" onClick={() => setEditing(p)}>Edit</button></td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={7} className="muted">No places found.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {editing ? (
        <Suspense fallback={<div className="overlay"><div className="card sheet muted">Loading editor…</div></div>}>
        <PlaceForm
          place={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setToast(editing === 'new' ? 'Place added. It shows in the app now.' : 'Changes saved');
            setTimeout(() => setToast(''), 2500);
            setNonce((n) => n + 1);
          }}
        />
        </Suspense>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </>
  );
}
