import { addDays, dayKey, parseDay, startOfDay } from '../shared/insights.ts';
import type { CalendarEvent } from '../shared/types.ts';

export const time = (value: string | Date) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const shortDate = (value: Date) => value.toLocaleDateString([], { month: 'short', day: 'numeric' });

export function relativeDay(date: Date, now = new Date()): string {
  const diff = Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return date.toLocaleDateString([], { weekday: 'long' });
  return shortDate(date);
}
export const when = (iso: string, now = new Date()) => `${relativeDay(new Date(iso), now)}, ${time(iso)}`;

/** A deadline. 11:59 PM stands for "some time that day", so only the day is shown. */
export function deadline(iso: string, now = new Date()): string {
  const d = new Date(iso);
  return d.getHours() === 23 && d.getMinutes() === 59 ? relativeDay(d, now) : when(iso, now);
}

/** A day word in the middle of a phrase: "Due today", not "Due Today". */
export const midSentence = (text: string) => text.replace(/^(Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());

export function eventTime(e: CalendarEvent): string {
  if (e.allDay) {
    const last = addDays(parseDay(e.end), -1);
    return dayKey(last) === e.start ? 'All day' : `All day until ${shortDate(last)}`;
  }
  return `${time(e.start)} – ${time(e.end)}`;
}

/** ISO instant <-> value of a datetime-local input. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);
