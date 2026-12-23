import ICAL from 'ical.js';
import type { CalendarEvent } from '../../shared/types.ts';
import { HttpError } from './http.ts';

const MAX_STEPS = 20_000;
const MAX_RESULTS = 2000;

function load(ics: string): ICAL.Component {
  try {
    const root = new ICAL.Component(ICAL.parse(ics));
    if (root.name !== 'vcalendar') throw new Error('not a calendar');
    return root;
  } catch {
    throw new HttpError(422, 'That is not a valid iCalendar (.ics) file');
  }
}

export function assertCalendar(ics: string): void {
  load(ics);
}

const dateOnly = (t: ICAL.Time) => t.toString().slice(0, 10);

/** Expand a calendar (including recurring events and overrides) into the [from, to) window. */
export function expandCalendar(ics: string, from: Date, to: Date, feed: { id: number; name: string }): CalendarEvent[] {
  const root = load(ics);
  ICAL.TimezoneService.reset();
  for (const zone of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(zone);

  const all = root.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  const masters = new Map(all.filter((e) => !e.isRecurrenceException()).map((e) => [e.uid, e]));
  for (const e of all) if (e.isRecurrenceException()) masters.get(e.uid)?.relateException(e);
  // An override whose series is missing from the file still counts as a single event.
  const singles = all.filter((e) => e.isRecurrenceException() && !masters.has(e.uid));

  const out: CalendarEvent[] = [];
  const add = (item: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const allDay = start.isDate;
    let s: string, f: string;
    if (allDay) {
      s = dateOnly(start);
      f = dateOnly(end);
      if (f <= s) {
        const next = start.clone();
        next.adjust(1, 0, 0, 0);
        f = dateOnly(next);
      }
      // All-day dates have no time zone, so keep a day of slack on both sides.
      if (Date.parse(f) + 86_400_000 < from.getTime() || Date.parse(s) - 86_400_000 >= to.getTime()) return;
    } else {
      const sd = start.toJSDate();
      const ed = end.toJSDate();
      if (sd >= to || (ed <= from && sd < from)) return;
      s = sd.toISOString();
      f = ed.toISOString();
    }
    out.push({
      id: `f${feed.id}:${item.uid}:${s}`,
      title: item.summary || 'Untitled event',
      start: s,
      end: f,
      allDay,
      location: item.location ?? '',
      feedId: feed.id,
      calendar: feed.name,
    });
  };

  for (const event of [...masters.values(), ...singles]) {
    if (out.length >= MAX_RESULTS) break;
    if (!event.startDate) continue;
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate);
      continue;
    }
    const iterator = event.iterator();
    for (let i = 0; i < MAX_STEPS && out.length < MAX_RESULTS; i++) {
      const next = iterator.next();
      // A day of slack covers overrides that moved an occurrence earlier.
      if (!next || next.toJSDate().getTime() >= to.getTime() + 31 * 86_400_000) break;
      const details = event.getOccurrenceDetails(next);
      add(details.item, details.startDate, details.endDate);
    }
  }
  return out;
}
