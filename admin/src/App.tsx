import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { parseCatalog } from '../../app/src/lib/catalogRows';
import { setCatalog } from '../../app/src/lib/regions';
import { configured, sb, supabase } from './lib';
import { Dashboard } from './pages/Dashboard';
import { Activity } from './pages/Activity';
import { Review } from './pages/Review';
import { Places } from './pages/Places';
import { Events } from './pages/Events';
import { Login } from './pages/Login';
import { Settings } from './pages/Settings';

export type Page = 'dashboard' | 'activity' | 'review' | 'places' | 'events' | 'settings';

const PAGES: { id: Page; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'activity', label: 'User activity' },
  { id: 'review', label: 'Review queue' },
  { id: 'places', label: 'Places' },
  { id: 'events', label: 'Events' },
  { id: 'settings', label: 'Settings' },
];

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [page, setPage] = useState<Page>(() => (PAGES.some((p) => `#${p.id}` === location.hash) ? (location.hash.slice(1) as Page) : 'dashboard'));
  const [pending, setPending] = useState(0);
  const [, setCatalogLoaded] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    sb()
      .rpc('is_admin')
      .then(({ data }) => alive && setIsAdmin(data === true));
    return () => {
      alive = false;
    };
  }, [session]);

  // The cities list, so city filters, pickers and labels include cities added since this site was built.
  useEffect(() => {
    if (!isAdmin) return;
    Promise.all([sb().from('regions').select('*'), sb().from('cities').select('*')]).then(([regions, cities]) => {
      if (regions.error || cities.error) return;
      setCatalog(parseCatalog(regions.data, cities.data));
      setCatalogLoaded(true);
    });
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    sb()
      .rpc('admin_dashboard', { p_days: 7 })
      .then(({ data }) => {
        if (data) setPending((data.pending_prices ?? 0) + (data.pending_photos ?? 0) + (data.pending_places ?? 0) + (data.open_feedback ?? 0));
      });
  }, [isAdmin, page]);

  const go = (p: Page) => {
    setPage(p);
    history.replaceState(null, '', `#${p}`);
  };

  if (!configured) {
    return (
      <div className="center">
        <div className="card login">
          <h1>Almost there</h1>
          <p className="muted">Copy <code>admin/.env.example</code> to <code>admin/.env</code>, add your Supabase URL and anon key, then restart <code>npm run dev</code>.</p>
        </div>
      </div>
    );
  }
  if (!session) return <Login />;
  if (isAdmin === null) return <div className="center muted">Checking access…</div>;
  if (!isAdmin) {
    return (
      <div className="center">
        <div className="card login">
          <h1>No admin access</h1>
          <p className="muted">
            {session.user.email} is signed in but isn't an admin. In the Supabase SQL editor run:
            <br />
            <code>update profiles set is_admin = true where id = '{session.user.id}';</code>
          </p>
          <button className="btn outline" onClick={() => sb().auth.signOut()}>
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="layout">
      <nav className="side" aria-label="Admin sections">
        <div className="brand">
          <span className="logo">T</span>Travelling Guide Admin
        </div>
        {PAGES.map((p) => (
          <button key={p.id} className={`nav ${page === p.id ? 'on' : ''}`} onClick={() => go(p.id)} aria-current={page === p.id ? 'page' : undefined}>
            {p.label}
            {p.id === 'review' && pending > 0 ? <span className="badge">{pending}</span> : null}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <button className="nav" onClick={() => sb().auth.signOut()}>
          Sign out
        </button>
      </nav>
      <main className="main">
        {page === 'dashboard' && <Dashboard onOpen={go} />}
        {page === 'activity' && <Activity />}
        {page === 'review' && <Review onChange={() => setPending((n) => Math.max(0, n - 1))} />}
        {page === 'places' && <Places />}
        {page === 'events' && <Events />}
        {page === 'settings' && <Settings />}
      </main>
    </div>
  );
}
