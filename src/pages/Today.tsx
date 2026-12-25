import { Pencil, Plus, Repeat as RepeatIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { addDays, buildBriefing, dayKey, dayStats, eventsOn, goalsToCarryOver, isOverdue, parseDay, rankTasks, streak } from '../../shared/insights.ts';
import type { CalendarEvent, Task } from '../../shared/types.ts';
import { EventDialog } from '../components/Events.tsx';
import { ReadOnlyEvent } from '../components/ReadOnlyEvent.tsx';
import { CheckButton, PRIORITY, REPEAT, TaskDialog, TaskList } from '../components/Tasks.tsx';
import { DeleteButton, Empty, Panel } from '../components/ui.tsx';
import { deadline, relativeDay, time } from '../format.ts';
import { useStore } from '../store.tsx';
import { describe } from '../weather.ts';

function Forecast() {
  const { weather } = useStore();
  if (!weather.data?.days.length) return null;
  return (
    <Panel title="Next days">
      <ul className="forecast" aria-label="Next days">
        {weather.data.days.map((d) => {
          const { text, Icon } = describe({ code: d.code, isDay: true });
          return (
            <li key={d.date} title={`${text}, rain ${d.rainChance}%`}>
              <span className="grow">{parseDay(d.date).toLocaleDateString([], { weekday: 'long' })}</span>
              <Icon size={18} strokeWidth={1.8} aria-label={text} />
              <span><strong>{Math.round(d.high)}°</strong> <span className="muted">{Math.round(d.low)}°</span></span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** How long until something, in the words a person would use. */
function until(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}

function Goals() {
  const { goals, now, create, update, toggleGoal, remove } = useStore();
  const [editing, setEditing] = useState<{ id: number; title: string } | null>(null);
  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing?.title.trim()) return setEditing(null);
    if (await update('goals', editing.id, { title: editing.title })) setEditing(null);
  }
  const [title, setTitle] = useState('');
  const today = goals.filter((g) => g.date === dayKey(now));
  const [busy, setBusy] = useState(false);
  const carry = goalsToCarryOver(goals, dayKey(now));
  async function carryOver() {
    setBusy(true);
    for (const g of carry) if (!(await create('goals', { title: g.title, date: dayKey(now) }))) break;
    setBusy(false);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    if (await create('goals', { title, date: dayKey(now) })) setTitle('');
    setBusy(false);
  }
  return (
    <Panel title="Goals">
      {!today.length && <Empty>Name one outcome that would make today a good day.</Empty>}
      <ul className="list">
        {today.map((g) => (
          <li key={g.id} className={`item ${g.done ? 'done' : ''}`}>
            <CheckButton done={g.done} label={`Complete goal ${g.title}`} onToggle={() => toggleGoal(g)} />
            {editing?.id === g.id ? (
              <form className="grow row" onSubmit={rename}>
                <input className="item-edit" aria-label="Goal" autoFocus value={editing.title} maxLength={200}
                  onChange={(e) => setEditing({ id: g.id, title: e.target.value })} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} />
                <button className="btn small">Save</button>
              </form>
            ) : (
              <>
                <div className="grow item-title">{g.title}</div>
                <button type="button" className="icon-btn" aria-label={`Edit goal ${g.title}`} onClick={() => setEditing({ id: g.id, title: g.title })}><Pencil size={16} /></button>
              </>
            )}
            <DeleteButton label={g.title} onDelete={() => void remove('goals', g.id)} />
          </li>
        ))}
      </ul>
      {carry.length > 0 && (
        <button type="button" className="btn carry" disabled={busy} onClick={() => void carryOver()}>
          Carry over {carry.length} unfinished {carry.length === 1 ? 'goal' : 'goals'} from {relativeDay(parseDay(carry[0]!.date), now)}
        </button>
      )}
      <form className="row inline-add" onSubmit={submit}>
        <input aria-label="New goal" placeholder="Add a goal" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        <button className="btn" disabled={busy || !title.trim()}>Add goal</button>
      </form>
    </Panel>
  );
}

type Entry = { key: string; at: number; event?: CalendarEvent; task?: Task };

export function TodayPage() {
  const { now, tasks, goals, notes, events, eventsError, update, toggleTask } = useStore();
  const [moving, setMoving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const brief = buildBriefing(now, tasks, events, notes);
  const stats = dayStats(now, tasks, goals);
  const run = streak(now, tasks, goals);
  // Repeating tasks stay put: moving one would change the time of all its later occurrences.
  const movable = brief.overdue.filter((t) => !t.repeat);
  async function moveOverdue() {
    setMoving(true);
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59).toISOString();
    for (const t of movable) if (!(await update('tasks', t.id, { dueAt: endOfDay }))) break;
    setMoving(false);
  }

  const today = dayKey(now);
  const allDay = brief.meetings.filter((e) => e.allDay);
  // 11:59 PM means "some time that day", so those have no place in the timetable.
  const timed = tasks.filter((t) => t.dueAt && dayKey(new Date(t.dueAt)) === today && !isOverdue(t, now)
    && !(new Date(t.dueAt).getHours() === 23 && new Date(t.dueAt).getMinutes() === 59));
  const entries: Entry[] = [
    ...brief.meetings.filter((e) => !e.allDay).map((e) => ({ key: e.id, at: Date.parse(e.start), event: e })),
    ...timed.map((t) => ({ key: `task${t.id}`, at: Date.parse(t.dueAt!), task: t })),
  ].sort((a, b) => a.at - b.at);
  const split = entries.filter((e) => e.at <= now.getTime()).length;

  const clashes = new Map<string, number>();
  for (const [a, b] of brief.conflicts) {
    clashes.set(a.id, Date.parse(b.start));
    clashes.set(b.id, Date.parse(a.start));
  }

  const ahead = brief.meetings.filter((e) => !e.allDay && Date.parse(e.end) > now.getTime());
  const next = ahead[0];
  const tomorrow = eventsOn(events, addDays(now, 1)).find((e) => !e.allDay && Date.parse(e.start) > now.getTime());
  const status = next
    ? Date.parse(next.start) <= now.getTime()
      ? `Now: ${next.title}, until ${time(next.end)}`
      : `Next: ${next.title} in ${until(Date.parse(next.start) - now.getTime())}`
    : `No more timed events today.${tomorrow ? ` Tomorrow starts with ${tomorrow.title} at ${time(tomorrow.start)}.` : ''}`;

  const shown = new Set([...timed, ...brief.overdue].map((t) => t.id));
  // Tasks due today rank first; the list grows so that none of them is left out.
  const priorities = rankTasks(tasks, now).filter((t) => !shown.has(t.id)).slice(0, Math.max(5, brief.dueToday.length));
  const listed = new Set(brief.reminders.map((r) => r.key));
  const pinned = notes.filter((n) => (n.pinned || n.kind === 'info') && !listed.has(`n${n.id}`)).slice(0, 3);

  const row = ({ key, at, event, task }: Entry) => {
    if (event) {
      const clash = clashes.get(event.id);
      const past = Date.parse(event.end) <= now.getTime();
      return (
        <li key={key} className={past ? 'past' : ''}>
          <button type="button" className="slot" onClick={() => setSelected(event)}>
            <span className="slot-time">{time(new Date(at))}</span>
            {/* As tall as the event is long: an hour is 32px. */}
            <span className={`slot-mark ${clash !== undefined ? 'clash' : ''}`}
              style={{ height: Math.min(48, Math.max(10, (Date.parse(event.end) - Date.parse(event.start)) / 112_500)) }} />
            <span className="slot-body">
              <strong>{event.title}</strong>
              <small>{[`until ${time(event.end)}`, event.location].filter(Boolean).join(', ')}</small>
            </span>
            {clash !== undefined && <span className="slot-warn">Overlaps {time(new Date(clash))}</span>}
          </button>
        </li>
      );
    }
    const t = task!;
    return (
      <li key={key} className={`slot ${t.completedAt ? 'past done' : ''}`}>
        <span className="slot-time">{time(new Date(at))}</span>
        <CheckButton done={!!t.completedAt} label={`Complete ${t.title}`} onToggle={() => void toggleTask(t)} />
        <span className="slot-body">
          <strong className="item-title">{t.title}</strong>
          <small>
            <span className={`priority ${t.priority}`}>{PRIORITY[t.priority]}</span>
            {t.repeat && <> <RepeatIcon size={12} /> {REPEAT[t.repeat]}</>}
          </small>
        </span>
        <button type="button" className="icon-btn" aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)}><Pencil size={16} /></button>
      </li>
    );
  };

  return (
    <div className="today">
      <div className="timetable day">
        {eventsError && <p className="form-error" role="alert">{eventsError}</p>}
        {brief.overdue.length > 0 && (
          <section className="overdue">
            <header className="row between">
              <h2>Overdue</h2>
              {movable.length > 0 && <button type="button" className="btn small" disabled={moving} onClick={() => void moveOverdue()}>Move to today</button>}
            </header>
            <TaskList tasks={brief.overdue} compact empty="" />
          </section>
        )}
        {allDay.map((e) => (
          <button type="button" className="slot" key={e.id} onClick={() => setSelected(e)}>
            <span className="slot-time">All day</span><span className="slot-mark" /><span className="slot-body"><strong>{e.title}</strong></span>
          </button>
        ))}
        <ul aria-label="Today’s timeline">
          {entries.slice(0, split).map(row)}
          <li className="now"><span className="slot-time">{time(now)}</span><span>{status}</span></li>
          {entries.slice(split).map(row)}
        </ul>
        {!entries.length && !allDay.length && <Empty>Nothing has a time today. Events and tasks with a time show up here.</Empty>}
      </div>

      <div className="stack today-side">
        <Panel title="Priorities" action={<button type="button" className="btn small" onClick={() => setAdding(true)}><Plus size={16} /> Add task</button>}>
          <TaskList tasks={priorities} compact empty="Nothing else is open." />
        </Panel>
        <Goals />
        {(brief.reminders.length > 0 || pinned.length > 0) && (
          <Panel title="Keep in mind">
            <ul className="plain">
              {brief.reminders.map((r) => <li key={r.key}>{r.text}</li>)}
              {pinned.map((n) => <li key={n.id} className="clamp">{n.body}</li>)}
            </ul>
          </Panel>
        )}
        {brief.upcoming.length > 0 && (
          <Panel title="Coming up">
            <ul className="plain">{brief.upcoming.slice(0, 6).map((t) => <li key={t.id} className="row between"><span>{t.title}</span><span className="muted">{deadline(t.dueAt!, now)}</span></li>)}</ul>
          </Panel>
        )}
        <Panel title="Done today">
          {stats.planned
            ? <p className="tally"><strong>{stats.completed}</strong> of {stats.planned}</p>
            : <Empty>Add a goal or a task with a deadline to start counting.</Empty>}
          {run > 1 && <p className="muted">{run} days in a row with something done.</p>}
        </Panel>
        <Forecast />
      </div>

      {adding && <TaskDialog onClose={() => setAdding(false)} />}
      {editing && <TaskDialog task={editing} onClose={() => setEditing(null)} />}
      {selected && (selected.feedId === null
        ? <EventDialog event={selected} onClose={() => setSelected(null)} />
        : <ReadOnlyEvent event={selected} onClose={() => setSelected(null)} />)}
    </div>
  );
}
