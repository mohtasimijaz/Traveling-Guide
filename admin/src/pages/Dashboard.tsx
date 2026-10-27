import { useEffect, useState } from 'react';
import { sb } from '../lib';
import type { Page } from '../App';

export interface DashboardData {
  places: number;
  confirmed_prices: number;
  devices: number;
  users: number;
  searches: number;
  navigations: number;
  pending_prices: number;
  pending_photos: number;
  pending_places: number;
  open_feedback: number;
  top_searches: { query: string; count: number }[];
  top_places: { place_id: string; name: string | null; count: number }[];
  by_day: { day: string; events: number; devices: number }[];
}

export function DashboardView({ data, days, onDays, onOpen }: { data: DashboardData; days: number; onDays: (d: number) => void; onOpen: (p: Page) => void }) {
  const max = Math.max(1, ...data.by_day.map((d) => d.devices));
  const pending = data.pending_prices + data.pending_photos + data.pending_places + data.open_feedback;
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Dashboard</h1>
        <select value={days} onChange={(e) => onDays(Number(e.target.value))} aria-label="Time range">
          <option value={1}>Last 24 hours</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
      </div>
      <div className="grid">
        <Stat label="Active devices" value={data.devices} />
        <Stat label="Signed-in users" value={data.users} />
        <Stat label="Searches" value={data.searches} />
        <Stat label="Navigations" value={data.navigations} />
        <Stat label="Places listed" value={data.places} />
        <Stat label="Confirmed prices" value={data.confirmed_prices} />
      </div>
      {pending > 0 ? (
        <div className="card row" style={{ justifyContent: 'space-between' }}>
          <span>
            <strong>{pending} items need review</strong>
            <span className="muted"> · {data.pending_prices} prices, {data.pending_photos} photos, {data.pending_places} new places, {data.open_feedback} reports</span>
          </span>
          <button className="btn" onClick={() => onOpen('review')}>
            Open review queue
          </button>
        </div>
      ) : null}
      <div className="card">
        <h2>Daily active devices</h2>
        {data.by_day.length ? (
          <div className="bars" style={{ marginBottom: 24 }} role="img" aria-label="Daily active devices chart">
            {data.by_day.map((d) => (
              <div key={d.day} className="bar" style={{ height: `${(d.devices / max) * 100}%` }} title={`${d.day}: ${d.devices} devices, ${d.events} events`}>
                <span>{d.day.slice(5)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No activity yet. Usage appears here once people use the app.</p>
        )}
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        <div className="card">
          <h2>Top searches</h2>
          <ol className="list">
            {data.top_searches.length ? data.top_searches.map((s) => <li key={s.query}><span>{s.query}</span><strong>{s.count}</strong></li>) : <li className="muted">No searches yet</li>}
          </ol>
        </div>
        <div className="card">
          <h2>Most viewed places</h2>
          <ol className="list">
            {data.top_places.length ? data.top_places.map((p) => <li key={p.place_id}><span>{p.name ?? p.place_id}</span><strong>{p.count}</strong></li>) : <li className="muted">No views yet</li>}
          </ol>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat">{value.toLocaleString('en-US')}</div>
    </div>
  );
}

export function Dashboard({ onOpen }: { onOpen: (p: Page) => void }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    sb()
      .rpc('admin_dashboard', { p_days: days })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setError(error.message);
        else setData(data as DashboardData);
      });
    return () => {
      alive = false;
    };
  }, [days]);
  if (error) return <p className="error">Couldn't load the dashboard: {error}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  return <DashboardView data={data} days={days} onDays={setDays} onOpen={onOpen} />;
}
