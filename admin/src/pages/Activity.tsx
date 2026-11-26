import { useEffect, useState } from 'react';
import { describeActivity, downloadText, EVENT_LABELS, formatWhen, sb, toCsv, type ActivityRow } from '../lib';

const PAGE_SIZE = 100;

/** Every tracked action, newest first, filterable by type, person or device. */
export function Activity() {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [type, setType] = useState('');
  const [who, setWho] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      let q = sb().from('activity_events').select('*').order('created_at', { ascending: false }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (type) q = q.eq('type', type);
      const w = who.trim();
      if (w) q = /^[0-9a-f-]{36}$/i.test(w) ? q.eq('user_id', w) : q.eq('device_id', w);
      const { data, error } = await q;
      if (!alive) return;
      setLoading(false);
      if (error) return setError(error.message);
      const list = (data ?? []) as ActivityRow[];
      setRows(list);
      const placeIds = [...new Set(list.map((r) => r.place_id).filter(Boolean))] as string[];
      if (placeIds.length) {
        const { data: places } = await sb().from('places').select('id,name').in('id', placeIds);
        if (alive) setNames(Object.fromEntries((places ?? []).map((p: { id: string; name: string }) => [p.id, p.name])));
      }
      const userIds = [...new Set(list.map((r) => r.user_id).filter(Boolean))] as string[];
      if (userIds.length) {
        // Emails come from an admin-only database function; public profiles only hold a display name.
        const { data: found, error: lookupError } = await sb().rpc('admin_user_emails', { p_ids: userIds });
        if (!lookupError) {
          if (alive) setEmails(Object.fromEntries(((found ?? []) as { id: string; email: string }[]).map((u) => [u.id, u.email])));
        } else {
          // Database not updated yet (20261126000000_security_hardening.sql): fall back to display names.
          const { data: profiles } = await sb().from('profiles').select('id,display_name').in('id', userIds);
          if (alive) setEmails(Object.fromEntries((profiles ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name])));
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [type, who, page]);

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>User activity</h1>
        <button className="btn outline" onClick={() => downloadText('karachi-guide-activity.csv', toCsv(rows as any, ['created_at', 'type', 'device_id', 'user_id', 'query', 'place_id', 'lat', 'lng']))} disabled={!rows.length}>
          Export CSV
        </button>
      </div>
      <div className="row">
        <select value={type} onChange={(e) => { setType(e.target.value); setPage(0); }} aria-label="Action type">
          <option value="">All actions</option>
          {Object.entries(EVENT_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <input placeholder="User id or device id" value={who} onChange={(e) => { setWho(e.target.value); setPage(0); }} style={{ flex: '1 1 260px' }} aria-label="Filter by user or device" />
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>When (PKT)</th>
              <th>Who</th>
              <th>What</th>
              <th>Area</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{formatWhen(r.created_at)}</td>
                <td>
                  <button className="btn outline small" onClick={() => setWho(r.user_id ?? r.device_id)} title="Show only this person">
                    {r.user_id ? emails[r.user_id] ?? 'User' : r.device_id.slice(0, 12)}
                  </button>
                </td>
                <td>{describeActivity(r, names)}</td>
                <td>
                  {r.lat != null && r.lng != null ? (
                    <a href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=15/${r.lat}/${r.lng}`} target="_blank" rel="noreferrer">
                      {r.lat.toFixed(3)}, {r.lng.toFixed(3)}
                    </a>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && !loading ? (
              <tr>
                <td colSpan={4} className="muted">No activity matches.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="btn outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
        <span className="muted">Page {page + 1}</span>
        <button className="btn outline" disabled={rows.length < PAGE_SIZE} onClick={() => setPage(page + 1)}>Older</button>
      </div>
    </>
  );
}
