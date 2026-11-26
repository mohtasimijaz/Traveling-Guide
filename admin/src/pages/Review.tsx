import { useCallback, useEffect, useState } from 'react';
import { formatWhen, sb } from '../lib';
import { cityFor } from '../../../app/src/lib/regions';

interface PriceReport { id: number; place_id: string; amount: number; created_at: string; places: { name: string; category: string } | null }
interface Photo { id: number; place_id: string; storage_path: string; created_at: string; places: { name: string } | null }
interface Submission { id: number; name: string; category: string; lat: number; lng: number; notes: string | null; created_at: string }
interface Feedback { id: number; place_id: string; kind: string; message: string | null; created_at: string; places: { name: string } | null }

/** Everything users sent in that needs a human decision. */
export function Review({ onChange }: { onChange: () => void }) {
  const [prices, setPrices] = useState<PriceReport[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [subs, setSubs] = useState<Submission[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const db = sb();
    const [p, ph, s, f] = await Promise.all([
      db.from('price_reports').select('id,place_id,amount,created_at,places(name,category)').eq('status', 'pending').order('created_at').limit(100),
      db.from('photos').select('id,place_id,storage_path,created_at,places(name)').eq('status', 'pending').order('created_at').limit(50),
      db.from('place_submissions').select('*').eq('status', 'pending').order('created_at').limit(100),
      db.from('place_feedback').select('id,place_id,kind,message,created_at,places(name)').eq('status', 'open').order('created_at').limit(100),
    ]);
    const firstError = [p, ph, s, f].find((r) => r.error)?.error;
    if (firstError) setError(firstError.message);
    setPrices((p.data ?? []) as any);
    setPhotos((ph.data ?? []) as any);
    setSubs((s.data ?? []) as any);
    setFeedback((f.data ?? []) as any);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>, message: string) => {
    const { error } = await fn();
    if (error) {
      setToast(`Failed: ${error.message}`);
    } else {
      setToast(message);
      onChange();
      await load();
    }
    setTimeout(() => setToast(''), 2500);
  };

  const photoUrl = (path: string) => sb().storage.from('place-photos').getPublicUrl(path).data.publicUrl;

  const approveSubmission = (s: Submission) =>
    act(async () => {
      const { city, review } = cityFor({ lat: s.lat, lng: s.lng });
      const ins = await sb().from('places').insert({ id: `user:${s.id}`, name: s.name, category: s.category, kind: 'place', lat: s.lat, lng: s.lng, city, city_review: review, tips: s.notes, source: 'user', price_status: 'unknown' });
      if (ins.error) return ins;
      return sb().from('place_submissions').update({ status: 'approved' }).eq('id', s.id);
    }, `${s.name} added to the app`);

  const total = prices.length + photos.length + subs.length + feedback.length;

  return (
    <>
      <h1>Review queue</h1>
      {error ? <p className="error">{error}</p> : null}
      {total === 0 ? <div className="card muted">All caught up. Nothing waiting for review.</div> : null}

      {prices.length ? (
        <section className="card">
          <h2>Price reports ({prices.length})</h2>
          <p className="muted">Prices confirm automatically once 3 people agree. Approve reports you trust, reject obvious spam.</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Place</th><th>Reported</th><th>When</th><th /></tr></thead>
              <tbody>
                {prices.map((r) => (
                  <tr key={r.id}>
                    <td>{r.places?.name ?? r.place_id}</td>
                    <td>Rs {r.amount.toLocaleString('en-US')} {r.places?.category === 'stay' ? '/ night' : '/ person'}</td>
                    <td>{formatWhen(r.created_at)}</td>
                    <td className="row">
                      <button className="btn small" onClick={() => act(() => sb().from('price_reports').update({ status: 'approved' }).eq('id', r.id), 'Price approved')}>Approve</button>
                      <button className="btn danger small" onClick={() => act(() => sb().from('price_reports').update({ status: 'rejected' }).eq('id', r.id), 'Price rejected')}>Reject</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {photos.length ? (
        <section className="card">
          <h2>Photos ({photos.length})</h2>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
            {photos.map((p) => (
              <div key={p.id} className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <img className="photo" style={{ width: '100%' }} src={photoUrl(p.storage_path)} alt={`Upload for ${p.places?.name ?? p.place_id}`} loading="lazy" />
                <strong>{p.places?.name ?? p.place_id}</strong>
                <div className="row">
                  <button className="btn small" onClick={() => act(() => sb().from('photos').update({ status: 'approved' }).eq('id', p.id), 'Photo approved')}>Approve</button>
                  <button
                    className="btn outline small"
                    onClick={() =>
                      act(async () => {
                        const a = await sb().from('photos').update({ status: 'approved' }).eq('id', p.id);
                        if (a.error) return a;
                        return sb().from('places').update({ photo_url: photoUrl(p.storage_path), photo_credit: 'Travelling Guide community' }).eq('id', p.place_id);
                      }, 'Set as main photo')
                    }
                  >
                    Main photo
                  </button>
                  <button
                    className="btn danger small"
                    onClick={() =>
                      act(async () => {
                        const r = await sb().from('photos').update({ status: 'rejected' }).eq('id', p.id);
                        if (r.error) return r;
                        // The bucket is public, so a rejected picture must also leave storage, or its link keeps working.
                        const { error } = await sb().storage.from('place-photos').remove([p.storage_path]);
                        return { error };
                      }, 'Photo rejected and deleted')
                    }
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {subs.length ? (
        <section className="card">
          <h2>New places ({subs.length})</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Type</th><th>Location</th><th>Notes</th><th /></tr></thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.category}</td>
                    <td><a href={`https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=18/${s.lat}/${s.lng}`} target="_blank" rel="noreferrer">View on map</a></td>
                    <td>{s.notes ?? <span className="muted">—</span>}</td>
                    <td className="row">
                      <button className="btn small" onClick={() => approveSubmission(s)}>Add to app</button>
                      <button className="btn danger small" onClick={() => act(() => sb().from('place_submissions').update({ status: 'rejected' }).eq('id', s.id), 'Rejected')}>Reject</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {feedback.length ? (
        <section className="card">
          <h2>Problem reports ({feedback.length})</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Place</th><th>Problem</th><th>Message</th><th /></tr></thead>
              <tbody>
                {feedback.map((f) => (
                  <tr key={f.id}>
                    <td>{f.places?.name ?? f.place_id}</td>
                    <td><span className="pill warn">{f.kind}</span></td>
                    <td>{f.message ?? <span className="muted">—</span>}</td>
                    <td className="row">
                      {f.kind === 'closed' ? (
                        <button className="btn small" onClick={() => act(async () => {
                          const h = await sb().from('places').update({ is_hidden: true }).eq('id', f.place_id);
                          if (h.error) return h;
                          return sb().from('place_feedback').update({ status: 'resolved' }).eq('id', f.id);
                        }, 'Place hidden')}>Hide place</button>
                      ) : null}
                      <button className="btn outline small" onClick={() => act(() => sb().from('place_feedback').update({ status: 'resolved' }).eq('id', f.id), 'Marked resolved')}>Resolved</button>
                      <button className="btn danger small" onClick={() => act(() => sb().from('place_feedback').update({ status: 'dismissed' }).eq('id', f.id), 'Dismissed')}>Dismiss</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </>
  );
}
