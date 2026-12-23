export type Priority = 'high' | 'medium' | 'low';
export type NoteKind = 'note' | 'idea' | 'reminder' | 'info';
export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly';
export type Theme = 'system' | 'light' | 'dark';

export interface Location { name: string; latitude: number; longitude: number }
export interface User {
  id: string;
  email: string;
  name: string;
  theme: Theme;
  units: 'celsius' | 'fahrenheit';
  location: Location | null;
}
export interface Task {
  id: number;
  title: string;
  notes: string;
  priority: Priority;
  dueAt: string | null;
  remindAt: string | null;
  remindedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  repeat: Repeat | null;
}
export interface Goal { id: number; date: string; title: string; done: boolean }
export interface Note {
  id: number;
  kind: NoteKind;
  body: string;
  pinned: boolean;
  remindAt: string | null;
  remindedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
/** Timed events use ISO instants; all-day events use YYYY-MM-DD with an exclusive end. */
export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  feedId: number | null;
  calendar: string;
}
export interface Feed {
  id: number;
  name: string;
  host: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}
export interface Weather {
  location: string;
  units: 'celsius' | 'fahrenheit';
  temperature: number;
  feelsLike: number;
  code: number;
  isDay: boolean;
  high: number;
  low: number;
  rainChance: number;
  sunrise: string;
  sunset: string;
  /** Local time (at the chosen place) from which rain is likely later today. */
  rainAt: string | null;
  days: { date: string; code: number; high: number; low: number; rainChance: number }[];
}
