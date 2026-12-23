import { useState, type FormEvent } from 'react';
import { addDays, dayKey, parseDay } from '../../shared/insights.ts';
import type { CalendarEvent } from '../../shared/types.ts';
import { api } from '../api.ts';
import { toLocalInput } from '../format.ts';
import { useStore } from '../store.tsx';
import { DeleteButton, Field, HALF_TYPED, halfTyped, Modal } from './ui.tsx';

export function EventDialog({ event, day, onClose }: { event?: CalendarEvent; day?: Date; onClose: () => void }) {
  const { attempt, refreshEvents, now } = useStore();
  const base = day ?? now;
  const defaultStart = new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.min(now.getHours() + 1, 23));
  const [title, setTitle] = useState(event?.title ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [start, setStart] = useState(toLocalInput(event && !event.allDay ? event.start : defaultStart.toISOString()));
  const [end, setEnd] = useState(toLocalInput(event && !event.allDay ? event.end : new Date(defaultStart.getTime() + 3_600_000).toISOString()));
  const [first, setFirst] = useState(event?.allDay ? event.start : dayKey(base));
  // Stored all-day ends are exclusive; the form shows the last day.
  const [last, setLast] = useState(event?.allDay ? dayKey(addDays(parseDay(event.end), -1)) : dayKey(base));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = event?.id.slice(1);

  // Moving the start takes the end with it, so the length stays as it was.
  function moveStart(value: string) {
    const shift = Date.parse(value) - Date.parse(start);
    setStart(value);
    if (shift && end) setEnd(toLocalInput(new Date(Date.parse(end) + shift).toISOString()));
  }
  function moveFirst(value: string) {
    if (value && first && last) {
      const length = Math.round((parseDay(last).getTime() - parseDay(first).getTime()) / 86_400_000);
      setLast(dayKey(addDays(parseDay(value), Math.max(0, length))));
    }
    setFirst(value);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError('Give the event a title.');
    if (halfTyped(e.currentTarget as HTMLFormElement)) return setError(HALF_TYPED);
    if (allDay ? !first || !last : !start || !end) return setError('Choose when it starts and ends.');
    if (allDay ? last < first : end <= start) return setError('The end must be after the start.');
    setError('');
    setBusy(true);
    const body = allDay
      ? { title, location, allDay, start: first, end: dayKey(addDays(parseDay(last), 1)) }
      : { title, location, allDay, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
    const ok = await attempt(() => api(event ? `/events/${id}` : '/events', event ? 'PUT' : 'POST', body));
    setBusy(false);
    if (ok) { refreshEvents(); onClose(); }
  }

  return (
    <Modal title={event ? 'Edit event' : 'New event'} onClose={onClose}>
      <form onSubmit={submit} className="stack" noValidate>
        <Field label="Title"><input data-autofocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></Field>
        <label className="row"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day</label>
        {allDay ? (
          <div className="row wrap">
            <Field label="First day"><input type="date" value={first} onChange={(e) => moveFirst(e.target.value)} /></Field>
            <Field label="Last day"><input type="date" value={last} onChange={(e) => setLast(e.target.value)} /></Field>
          </div>
        ) : (
          <div className="row wrap">
            <Field label="Starts"><input type="datetime-local" value={start} onChange={(e) => moveStart(e.target.value)} /></Field>
            <Field label="Ends"><input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>
        )}
        <Field label="Location"><input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} /></Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row between">
          <button className="btn primary" disabled={busy}>{event ? 'Save changes' : 'Add event'}</button>
          {event && (
            <DeleteButton label={event.title} onDelete={() => void attempt(() => api(`/events/${id}`, 'DELETE')).then((ok) => { if (ok) { refreshEvents(); onClose(); } })} />
          )}
        </div>
      </form>
    </Modal>
  );
}
