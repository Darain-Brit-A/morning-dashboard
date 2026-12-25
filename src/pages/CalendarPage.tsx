import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { addDays, dayKey, eventsOn, findConflicts, startOfDay } from '../../shared/insights.ts';
import type { CalendarEvent, Feed } from '../../shared/types.ts';
import { api } from '../api.ts';
import { EventDialog } from '../components/Events.tsx';
import { ReadOnlyEvent } from '../components/ReadOnlyEvent.tsx';
import { DeleteButton, Empty, Field, Panel } from '../components/ui.tsx';
import { eventTime, relativeDay, time, when } from '../format.ts';
import { useStore } from '../store.tsx';

function Connections() {
  const { attempt, refreshEvents, eventsVersion, notify } = useStore();
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [formKey, setFormKey] = useState(0);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    api<Feed[]>('/events/feeds').then(setFeeds).catch(() => setFeeds([]));
  }, [version, eventsVersion]);
  const changed = () => { setVersion((v) => v + 1); refreshEvents(); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('Name this calendar.');
    if (!url.trim() === !file) return setError('Paste a calendar address or choose a file, not both.');
    if (file && file.size > 2 * 1024 * 1024) return setError('The file is larger than 2 MB.');
    setError('');
    setBusy(true);
    try {
      await api('/events/feeds', 'POST', file ? { name, ics: await file.text() } : { name, url });
      setName(''); setUrl(''); setFile(null); setFormKey((k) => k + 1);
      notify('Calendar connected');
      changed();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Connected calendars">
      <p className="muted">
        Paste the private iCal address from Google Calendar, Outlook or iCloud, or import an .ics file. Connected events are read-only.
      </p>
      <ul className="list">
        {feeds.map((f) => (
          <li key={f.id} className="item">
            <div className="grow">
              <div className="item-title">{f.name}</div>
              <div className="meta">
                <span>{f.host ?? 'Imported file'}</span>
                {f.lastSyncedAt && <span>Updated {when(f.lastSyncedAt)}</span>}
                {f.lastError && <span className="late">{f.lastError}. Showing the last good copy.</span>}
              </div>
            </div>
            {f.host && (
              <button type="button" className="icon-btn" aria-label={`Sync ${f.name}`}
                onClick={() => void attempt(() => api(`/events/feeds/${f.id}/sync`, 'POST')).then(changed)}><RefreshCw size={16} /></button>
            )}
            <DeleteButton label={f.name} onDelete={() => void attempt(() => api(`/events/feeds/${f.id}`, 'DELETE')).then(changed)} />
          </li>
        ))}
      </ul>
      <form key={formKey} className="stack" onSubmit={submit} noValidate>
        <Field label="Calendar name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
        <Field label="Calendar address"><input type="url" value={url} placeholder="https://… or webcal://…" onChange={(e) => setUrl(e.target.value)} /></Field>
        <Field label="Or an .ics file"><input type="file" accept=".ics,text/calendar" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Connecting…' : 'Connect calendar'}</button>
      </form>
    </Panel>
  );
}

export function CalendarPage() {
  const { now, eventsVersion } = useStore();
  const [selectedKey, setSelectedKey] = useState(dayKey(now));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<CalendarEvent | null>(null);
  const [y, m, d] = selectedKey.split('-').map(Number);
  const selected = new Date(y!, m! - 1, d);
  const weekStart = addDays(selected, -((selected.getDay() + 6) % 7));
  const weekKey = dayKey(weekStart);

  useEffect(() => {
    const [wy, wm, wd] = weekKey.split('-').map(Number);
    const from = new Date(wy!, wm! - 1, wd);
    let stale = false;
    api<CalendarEvent[]>(`/events?from=${from.toISOString()}&to=${addDays(from, 21).toISOString()}`)
      .then((list) => { if (!stale) { setEvents(list); setError(''); } })
      .catch((err: Error) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [weekKey, eventsVersion]);

  const dayEvents = eventsOn(events, selected);
  const conflicts = findConflicts(dayEvents);
  const clashing = new Set(conflicts.flat().map((e) => e.id));
  const upcoming = Array.from({ length: 14 }, (_, i) => addDays(startOfDay(selected), i + 1))
    .map((day) => ({ day, list: eventsOn(events, day) }))
    .filter((g) => g.list.length);
  const move = (days: number) => setSelectedKey(dayKey(addDays(selected, days)));

  const row = (e: CalendarEvent, flag: boolean) => (
    <li key={e.id} className={`agenda ${flag ? 'clash' : ''}`}>
      <button type="button" onClick={() => setOpen(e)}>
        <span className="agenda-time">{e.allDay ? 'All day' : time(e.start)}</span>
        <span className="grow">
          <strong>{e.title}</strong>
          <small>{[e.allDay ? eventTime(e) : `until ${time(e.end)}`, e.location, e.calendar].filter(Boolean).join(', ')}</small>
          {flag && <small className="late">Overlaps another event</small>}
        </span>
      </button>
    </li>
  );

  return (
    <>
      <header className="page-head">
        <button type="button" className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> New event</button>
      </header>
      <div className="week">
        <button type="button" className="icon-btn" aria-label="Previous week" onClick={() => move(-7)}><ChevronLeft size={18} /></button>
        {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((day) => (
          <button type="button" key={dayKey(day)} className="weekday" aria-pressed={dayKey(day) === selectedKey}
            aria-current={dayKey(day) === dayKey(now) ? 'date' : undefined} onClick={() => setSelectedKey(dayKey(day))}>
            <span>{day.toLocaleDateString([], { weekday: 'short' })}</span>
            <strong>{day.getDate()}</strong>
            <i data-on={eventsOn(events, day).length > 0} />
          </button>
        ))}
        <button type="button" className="icon-btn" aria-label="Next week" onClick={() => move(7)}><ChevronRight size={18} /></button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="columns">
        <div className="stack">
          <Panel title={`${relativeDay(selected, now)}’s timeline`}
            action={selectedKey !== dayKey(now) && <button type="button" className="btn small" onClick={() => setSelectedKey(dayKey(now))}>Go to today</button>}>
            {conflicts.length > 0 && <p className="late" role="status">{conflicts.length} time {conflicts.length === 1 ? 'conflict' : 'conflicts'}</p>}
            {dayEvents.length ? <ul className="timeline">{dayEvents.map((e) => row(e, clashing.has(e.id)))}</ul> : <Empty>Nothing scheduled. Enjoy the open time.</Empty>}
          </Panel>
          <Panel title="Upcoming">
            {!upcoming.length && <Empty>No events in the next two weeks.</Empty>}
            {upcoming.map((g) => (
              <div key={dayKey(g.day)}>
                <h3>{relativeDay(g.day, now)}</h3>
                <ul className="timeline">{g.list.map((e) => row(e, false))}</ul>
              </div>
            ))}
          </Panel>
        </div>
        <Connections />
      </div>
      {adding && <EventDialog day={selected} onClose={() => setAdding(false)} />}
      {open && (open.feedId === null
        ? <EventDialog event={open} onClose={() => setOpen(null)} />
        : <ReadOnlyEvent event={open} onClose={() => setOpen(null)} />)}
    </>
  );
}
