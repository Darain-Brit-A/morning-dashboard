import { AlertTriangle, Bell, CalendarClock, CalendarDays, Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Moon, Pencil, Plus, Snowflake, Sun } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { addDays, buildBriefing, dayKey, dayStats, eventsOn, goalsToCarryOver, greeting, parseDay, rankTasks, streak } from '../../shared/insights.ts';
import type { CalendarEvent, Weather } from '../../shared/types.ts';
import { ScoreRing } from '../components/Charts.tsx';
import { Capture } from '../components/Capture.tsx';
import { DayRibbon } from '../components/DayRibbon.tsx';
import { EventDialog } from '../components/Events.tsx';
import { ReadOnlyEvent } from '../components/ReadOnlyEvent.tsx';
import { CheckButton, TaskDialog, TaskList } from '../components/Tasks.tsx';
import { DeleteButton, Empty, Panel } from '../components/ui.tsx';
import { deadline, eventTime, relativeDay, time } from '../format.ts';
import { useStore } from '../store.tsx';

function describe({ code, isDay }: Weather) {
  if (code === 0) return { text: 'Clear', Icon: isDay ? Sun : Moon };
  if (code <= 2) return { text: 'Partly cloudy', Icon: CloudSun };
  if (code === 3) return { text: 'Overcast', Icon: Cloud };
  if (code <= 48) return { text: 'Fog', Icon: CloudFog };
  if (code <= 67 || (code >= 80 && code <= 82)) return { text: 'Rain', Icon: CloudRain };
  if (code <= 86) return { text: 'Snow', Icon: Snowflake };
  return { text: 'Thunderstorm', Icon: CloudLightning };
}

function WeatherSummary() {
  const { weather, user } = useStore();
  if (weather.loading) return <div className="weather muted">Loading weather…</div>;
  if (weather.error && !weather.data) return <div className="weather muted">{weather.error}</div>;
  if (!weather.data || !user.location) {
    return <p className="weather muted"><span><a href="#/settings">Set your location</a> to see the weather.</span></p>;
  }
  const w = weather.data;
  const { text, Icon } = describe(w);
  const rain = w.rainAt && `Rain likely from ${time(w.rainAt)}`;
  const unit = w.units === 'celsius' ? 'C' : 'F';
  return (
    <div className="weather">
      <Icon size={34} strokeWidth={1.6} />
      <div>
        <div className="temp">{Math.round(w.temperature)}°{unit}</div>
        <div className="muted">{text}, feels {Math.round(w.feelsLike)}°</div>
        {rain && <div className="rain">{rain}</div>}
      </div>
      <div className="muted weather-more">
        <div>{w.location.split(',')[0]}</div>
        <div>{Math.round(w.high)}° / {Math.round(w.low)}°, rain {w.rainChance}%</div>
      </div>
    </div>
  );
}

function Forecast() {
  const { weather } = useStore();
  if (!weather.data?.days.length) return null;
  return (
    <ul className="forecast" aria-label="Next days">
      {weather.data.days.map((d) => {
        const { text, Icon } = describe({ ...weather.data!, code: d.code, isDay: true });
        return (
          <li key={d.date} title={`${text}, rain ${d.rainChance}%`}>
            <span className="muted">{parseDay(d.date).toLocaleDateString([], { weekday: 'short' })}</span>
            <Icon size={18} strokeWidth={1.6} aria-label={text} />
            <span><strong>{Math.round(d.high)}°</strong> <span className="muted">{Math.round(d.low)}°</span></span>
          </li>
        );
      })}
    </ul>
  );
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
    <Panel title="Today’s goals">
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

export function TodayPage() {
  const { user, now, tasks, goals, notes, events, eventsError, weather, update } = useStore();
  const [moving, setMoving] = useState(false);
  const [adding, setAdding] = useState(false);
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
  const priorities = rankTasks(tasks, now).slice(0, 5);
  const listed = new Set(brief.reminders.map((r) => r.key));
  const pinned = notes.filter((n) => (n.pinned || n.kind === 'info') && !listed.has(`n${n.id}`)).slice(0, 3);
  const allDay = brief.meetings.filter((e) => e.allDay);
  const ahead = brief.meetings.filter((e) => !e.allDay && Date.parse(e.end) > now.getTime());
  const next = ahead[0];
  const tomorrow = eventsOn(events, addDays(now, 1)).find((e) => !e.allDay && Date.parse(e.start) > now.getTime());

  return (
    <>
      <header className="hero">
        <div>
          <h1>{greeting(now)}, {user.name.split(' ')[0]}</h1>
          <p className="muted">{now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}, {time(now)}</p>
          <p className="summary" data-testid="summary">{brief.summary}</p>
        </div>
        <WeatherSummary />
      </header>

      <Forecast />

      <section className="day" aria-label="Today’s schedule">
        <div className="row between wrap">
          <p>
            {next
              ? <>{Date.parse(next.start) <= now.getTime() ? 'Now' : 'Next'}: <strong>{next.title}</strong> <span className="muted">{eventTime(next)}</span></>
              : <span className="muted">No more timed events today.{tomorrow && ` Tomorrow starts with ${tomorrow.title} at ${time(tomorrow.start)}.`}</span>}
          </p>
          <div className="row wrap">
            {allDay.map((e) => <button type="button" className="chip" key={e.id} onClick={() => setSelected(e)}>All day: {e.title}</button>)}
          </div>
        </div>
        {eventsError && <p className="form-error" role="alert">{eventsError}</p>}
        <DayRibbon events={events} now={now} weather={weather.data} onSelect={setSelected} />
      </section>

      {/* The briefing comes first so that on a phone it is read before anything else. */}
      <div className="columns today">
        <div className="stack today-brief">
          <Panel title="Daily briefing">
            {!brief.overdue.length && !brief.upcoming.length && !brief.dueToday.length && !brief.conflicts.length && !brief.reminders.length && !pinned.length && !ahead.length && (
              <Empty>You’re clear. Nothing is overdue or due this week.</Empty>
            )}
            {brief.conflicts.length > 0 && (
              <div className="brief alert">
                <h3><AlertTriangle size={15} /> Time conflicts</h3>
                <ul>{brief.conflicts.map(([a, b]) => <li key={a.id + b.id}>{a.title} overlaps {b.title} at {time(b.start)}</li>)}</ul>
              </div>
            )}
            {brief.overdue.length > 0 && (
              <div className="brief alert">
                <h3><AlertTriangle size={15} /> Overdue</h3>
                <ul>{brief.overdue.map((t) => <li key={t.id}>{t.title} <span className="muted">was due {deadline(t.dueAt!, now)}</span></li>)}</ul>
                {movable.length > 0 && <button type="button" className="btn small" disabled={moving} onClick={() => void moveOverdue()}>Move to today</button>}
              </div>
            )}
            {ahead.length > 0 && (
              <div className="brief">
                <h3><CalendarDays size={15} /> Still to come today</h3>
                <ul>{ahead.map((e) => <li key={e.id}><span className="muted">{time(e.start)}</span> {e.title}</li>)}</ul>
              </div>
            )}
            {brief.reminders.length > 0 && (
              <div className="brief">
                <h3><Bell size={15} /> Reminders</h3>
                <ul>{brief.reminders.map((r) => <li key={r.key}>{r.text}</li>)}</ul>
              </div>
            )}
            {brief.dueToday.length + brief.upcoming.length > 0 && (
              <div className="brief">
                <h3><CalendarClock size={15} /> Coming deadlines</h3>
                <ul>{[...brief.dueToday, ...brief.upcoming].slice(0, 6).map((t) => <li key={t.id}>{t.title} <span className="muted">{deadline(t.dueAt!, now)}</span></li>)}</ul>
              </div>
            )}
            {pinned.length > 0 && (
              <div className="brief">
                <h3><Bell size={15} /> Keep in mind</h3>
                <ul>{pinned.map((n) => <li key={n.id} className="clamp">{n.body}</li>)}</ul>
              </div>
            )}
          </Panel>
        </div>

        <div className="stack today-main">
          <Panel title="Priorities" action={<button type="button" className="btn" onClick={() => setAdding(true)}><Plus size={16} /> Add task</button>}>
            <TaskList tasks={priorities} compact empty="Nothing open. Add a task to plan your day." />
          </Panel>
          <Goals />
          <Panel title="Quick capture"><Capture /></Panel>
        </div>

        <div className="stack today-score">
          <Panel title="Productivity today">
            <div className="row score">
              <ScoreRing score={stats.score} />
              <p className="muted">
                {stats.planned ? <><strong>{stats.completed} of {stats.planned}</strong> planned items done. High priority counts for more.</> : 'Add a goal or a task with a deadline to get a score.'}
                {run > 1 && <><br /><strong>{run} days</strong> in a row with something done.</>}
              </p>
            </div>
          </Panel>
        </div>
      </div>

      {adding && <TaskDialog onClose={() => setAdding(false)} />}
      {selected && (selected.feedId === null
        ? <EventDialog event={selected} onClose={() => setSelected(null)} />
        : <ReadOnlyEvent event={selected} onClose={() => setSelected(null)} />)}
    </>
  );
}

