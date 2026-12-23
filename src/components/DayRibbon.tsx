import { useEffect, useRef } from 'react';
import { assignLanes, eventRange, eventsOn, findConflicts, startOfDay } from '../../shared/insights.ts';
import type { CalendarEvent, Weather } from '../../shared/types.ts';
import { eventTime, time } from '../format.ts';

const HOUR = 3_600_000;
/** Short events get at least this much room so their title can be read. */
const MIN_LABEL_HOURS = 2.4;

/** The day as a strip of sky: events sit on it and the sun marks the current time. */
export function DayRibbon({ events, now, weather, onSelect }: {
  events: CalendarEvent[]; now: Date; weather: Weather | null; onSelect: (e: CalendarEvent) => void;
}) {
  const midnight = startOfDay(now).getTime();
  const today = eventsOn(events, now);
  const hourOf = (ms: number) => Math.min(24, Math.max(0, (ms - midnight) / HOUR));
  // Lanes are assigned on the space a label occupies, which can be longer than the event.
  const placed = assignLanes(today.map((e) => {
    if (e.allDay) return e;
    const [s, f] = eventRange(e);
    return { ...e, end: new Date(Math.max(f, s + MIN_LABEL_HOURS * HOUR)).toISOString() };
  })).map(({ event, lane }) => ({ event: today.find((e) => e.id === event.id)!, lane }));
  const first = Math.floor(Math.min(6, ...placed.map((p) => hourOf(eventRange(p.event)[0]))));
  const last = Math.ceil(Math.max(22, ...placed.map((p) => {
    const [s, f] = eventRange(p.event);
    return Math.max(hourOf(f), (s - midnight) / HOUR + MIN_LABEL_HOURS);
  })));
  const x = (hour: number) => Math.min(100, Math.max(0, ((hour - first) / (last - first)) * 100));
  // Sunrise and sunset come back as local wall-clock times for the chosen place.
  const clock = (iso: string | undefined, fallback: number) =>
    iso ? Number(iso.slice(11, 13)) + Number(iso.slice(14, 16)) / 60 : fallback;
  const rise = x(clock(weather?.sunrise, 6.5));
  const set = x(clock(weather?.sunset, 18.5));
  const clashing = new Set(findConflicts(today).flat().map((e) => e.id));
  const lanes = Math.max(0, ...placed.map((p) => p.lane + 1));
  const current = hourOf(now.getTime());
  const sky = `linear-gradient(90deg, var(--night) 0%, var(--dawn) ${rise}%, var(--noon) ${(rise + set) / 2}%, var(--dusk) ${set}%, var(--night) 100%)`;
  const ticks = [];
  for (let h = Math.ceil(first / 3) * 3; h <= last; h += 3) ticks.push(h);

  // On narrow screens the strip scrolls, so start with the current time in view.
  const scroller = useRef<HTMLDivElement>(null);
  const position = x(current);
  useEffect(() => {
    const el = scroller.current!;
    el.scrollLeft = (position / 100) * el.scrollWidth - el.clientWidth / 3;
  }, [position]);

  return (
    <div className="ribbon-scroll" ref={scroller}>
      <div className="ribbon">
        <div className="sky" style={{ backgroundImage: sky }}>
          {current > first && <div className="elapsed" style={{ width: `${position}%` }} />}
          {/* Only real times are labelled: without a place there is no sunrise to report. */}
          {weather && <span className="solar" style={{ left: `${rise}%` }}>Sunrise {time(weather.sunrise)}</span>}
          {weather && <span className="solar" style={{ left: `${set}%` }}>Sunset {time(weather.sunset)}</span>}
          {current >= first && current <= last && (
            <div className="sun" style={{ left: `${x(current)}%` }}>
              <span>{time(now)}</span>
            </div>
          )}
        </div>
        <ul className="ribbon-events" style={{ height: lanes * 52 }} aria-label="Today’s timeline">
          {placed.map(({ event, lane }) => {
            const [s, f] = eventRange(event);
            const left = x(hourOf(s));
            const duration = x(hourOf(f)) - left;
            const width = Math.max(duration, x(first + MIN_LABEL_HOURS));
            const filled = `${(duration / width) * 100}%`;
            return (
              <li key={event.id} style={{ left: `${left}%`, width: `${width}%`, top: lane * 52 }}>
                <button type="button" className={`block ${clashing.has(event.id) ? 'clash' : ''} ${f <= now.getTime() ? 'past' : ''}`}
                  style={{ backgroundImage: `linear-gradient(90deg, var(--accent-soft) ${filled}, var(--sunken) ${filled})` }}
                  onClick={() => onSelect(event)} title={`${event.title}, ${eventTime(event)}`}>
                  <strong>{event.title}</strong>
                  <small>{clashing.has(event.id) ? 'Conflict · ' : ''}{time(event.start)}</small>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="ticks" aria-hidden>
          {ticks.map((h) => (
            <span key={h} style={{ left: `${x(h)}%` }}>{new Date(2000, 0, 1, h % 24).toLocaleTimeString([], { hour: 'numeric' })}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
