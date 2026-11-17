import { useCallback, useEffect, useState } from 'react';
import { formatWhen, sb, validateEvent, type EventDraft } from '../lib';

interface EventRow {
  id: string;
  title: string;
  venue: string;
  starts_at: string;
  ends_at: string | null;
  description: string | null;
  price_text: string | null;
  lat: number | null;
  lng: number | null;
  is_published: boolean;
}

const EMPTY: EventDraft = { title: '', venue: '', starts_at: '', ends_at: '', description: '', price_text: '', lat: '', lng: '' };

/** datetime-local value (no timezone) treated as Pakistan time. */
const toIso = (local: string) => (local ? new Date(`${local}:00+05:00`).toISOString() : null);
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5 * 3600000).toISOString().slice(0, 16) : '');

export function EventForm({ initial, onSave, onCancel }: { initial: EventDraft; onSave: (d: EventDraft) => Promise<string | null>; onCancel: () => void }) {
  const [d, setD] = useState<EventDraft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const set = (k: keyof EventDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateEvent(d);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const err = await onSave(d);
    if (err) setServerError(err);
  };
  return (
    <form className="card" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Event form">
      <label>Title<input value={d.title} onChange={set('title')} maxLength={120} /></label>
      {errors.title ? <span className="error">{errors.title}</span> : null}
      <label>Venue<input value={d.venue} onChange={set('venue')} /></label>
      {errors.venue ? <span className="error">{errors.venue}</span> : null}
      <div className="row">
        <label style={{ flex: 1 }}>Starts (Pakistan time)<input type="datetime-local" value={d.starts_at} onChange={set('starts_at')} /></label>
        <label style={{ flex: 1 }}>Ends (optional)<input type="datetime-local" value={d.ends_at} onChange={set('ends_at')} /></label>
      </div>
      {errors.starts_at ? <span className="error">{errors.starts_at}</span> : null}
      {errors.ends_at ? <span className="error">{errors.ends_at}</span> : null}
      <div className="row">
        <label style={{ flex: 1 }}>Latitude (optional)<input value={d.lat} onChange={set('lat')} placeholder="24.8607" /></label>
        <label style={{ flex: 1 }}>Longitude (optional)<input value={d.lng} onChange={set('lng')} placeholder="67.0292" /></label>
      </div>
      {errors.lat ? <span className="error">{errors.lat}</span> : null}
      <label>Price (optional)<input value={d.price_text} onChange={set('price_text')} placeholder="Free, or Rs 1,500" /></label>
      <label>Description (optional)<textarea rows={3} value={d.description} onChange={set('description')} maxLength={1000} /></label>
      {serverError ? <span className="error">{serverError}</span> : null}
      <div className="row">
        <button className="btn">Save</button>
        <button type="button" className="btn outline" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function Events() {
  const [rows, setRows] = useState<EventRow[]>([]);
  const [editing, setEditing] = useState<EventRow | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data } = await sb().from('events').select('*').order('starts_at', { ascending: false }).limit(200);
    setRows((data ?? []) as EventRow[]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (d: EventDraft): Promise<string | null> => {
    const row = {
      title: d.title.trim(),
      venue: d.venue.trim(),
      starts_at: toIso(d.starts_at),
      ends_at: toIso(d.ends_at ?? ''),
      description: d.description?.trim() || null,
      price_text: d.price_text?.trim() || null,
      lat: d.lat?.trim() ? Number(d.lat) : null,
      lng: d.lng?.trim() ? Number(d.lng) : null,
    };
    const { error } = editing && editing !== 'new' ? await sb().from('events').update(row).eq('id', editing.id) : await sb().from('events').insert({ ...row, is_published: false });
    if (error) return error.message;
    setEditing(null);
    await load();
    return null;
  };

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Events</h1>
        <button className="btn" onClick={() => setEditing('new')}>Add event</button>
      </div>
      {editing ? (
        <EventForm
          initial={editing === 'new' ? EMPTY : { title: editing.title, venue: editing.venue, starts_at: toLocal(editing.starts_at), ends_at: toLocal(editing.ends_at), description: editing.description ?? '', price_text: editing.price_text ?? '', lat: editing.lat?.toString() ?? '', lng: editing.lng?.toString() ?? '' }}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Event</th><th>When</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td><strong>{e.title}</strong><br /><span className="muted">{e.venue}</span></td>
                <td>{formatWhen(e.starts_at)}</td>
                <td><span className={`pill ${e.is_published ? 'ok' : 'grey'}`}>{e.is_published ? 'Published' : 'Draft'}</span></td>
                <td className="row">
                  <button className="btn small" onClick={async () => { await sb().from('events').update({ is_published: !e.is_published }).eq('id', e.id); await load(); }}>
                    {e.is_published ? 'Unpublish' : 'Publish'}
                  </button>
                  <button className="btn outline small" onClick={() => setEditing(e)}>Edit</button>
                  <button className="btn danger small" onClick={async () => { if (confirm(`Delete "${e.title}"?`)) { await sb().from('events').delete().eq('id', e.id); await load(); } }}>Delete</button>
                </td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={4} className="muted">No events yet. Add food festivals, concerts and melas here.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
