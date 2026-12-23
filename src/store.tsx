import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays, dayKey, dueReminders, parseDay, startOfDay } from '../shared/insights.ts';
import type { CalendarEvent, Goal, Note, Task, User, Weather } from '../shared/types.ts';
import { api } from './api.ts';

export interface Toast { id: number; text: string; tone: 'info' | 'error' | 'reminder' }
type Resource = 'tasks' | 'goals' | 'notes';
type Item = { tasks: Task; goals: Goal; notes: Note };

function useData(user: User, setUser: (u: User | null) => void) {
  const [data, setData] = useState<{ tasks: Task[]; goals: Goal[]; notes: Note[] }>({ tasks: [], goals: [], notes: [] });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [eventsVersion, setEventsVersion] = useState(0);
  const [eventsError, setEventsError] = useState('');
  const [weather, setWeather] = useState<{ data: Weather | null; error: string; loading: boolean }>({ data: null, error: '', loading: true });
  const [now, setNow] = useState(() => new Date());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToast = useRef(0);
  const today = dayKey(now);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const notify = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = ++nextToast.current;
    // Reminders stay until dismissed; only older passing messages are trimmed.
    setToasts((list) => {
      const passing = list.filter((t) => t.tone !== 'reminder').slice(-2);
      return [...list.filter((t) => t.tone === 'reminder' || passing.includes(t)), { id, text, tone }];
    });
    if (tone !== 'reminder') setTimeout(() => dismiss(id), 5000);
  }, [dismiss]);

  // Bumped around every change, so a reload that overlaps one is not allowed to undo it.
  const changes = useRef(0);
  const load = useCallback(async () => {
    try {
      let seen: number, tasks: Task[], goals: Goal[], notes: Note[];
      do {
        seen = changes.current;
        [tasks, goals, notes] = await Promise.all([api<Task[]>('/tasks'), api<Goal[]>('/goals'), api<Note[]>('/notes')]);
      } while (seen !== changes.current);
      setData({ tasks, goals, notes });
      setStatus('ready');
    } catch {
      setStatus((s) => (s === 'ready' ? s : 'error'));
    }
  }, []);

  useEffect(() => {
    // load() only sets state after its requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // Pick up changes made on another device when the window is focused again.
    const onFocus = () => { void load(); setEventsVersion((v) => v + 1); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  useEffect(() => {
    const updated = () => setEventsVersion((v) => v + 1);
    window.addEventListener('calendars-updated', updated);
    return () => window.removeEventListener('calendars-updated', updated);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const from = startOfDay(parseDay(today));
    let stale = false;
    api<CalendarEvent[]>(`/events?from=${from.toISOString()}&to=${addDays(from, 15).toISOString()}`)
      .then((list) => { if (!stale) { setEvents(list); setEventsError(''); } })
      .catch((err: Error) => { if (!stale) setEventsError(err.message); });
    return () => { stale = true; };
  }, [today, eventsVersion]);

  const locationKey = JSON.stringify([user.location, user.units]);
  const quarter = Math.floor(now.getTime() / 900_000);
  useEffect(() => {
    let stale = false;
    api<Weather | null>('/weather')
      .then((w) => { if (!stale) setWeather({ data: w, error: '', loading: false }); })
      .catch((err: Error) => { if (!stale) setWeather({ data: null, error: err.message, loading: false }); });
    return () => { stale = true; };
  }, [locationKey, quarter]);

  /** Runs a request and reports failures as a toast. Resolves to false if it failed. */
  const attempt = useCallback(async (work: () => Promise<unknown>) => {
    try {
      await work();
      return true;
    } catch (err) {
      notify((err as Error).message, 'error');
      return false;
    }
  }, [notify]);

  const actions = useMemo(() => {
    const patch = <K extends Resource>(key: K, change: (list: Item[K][]) => Item[K][]) => {
      changes.current++;
      setData((d) => ({ ...d, [key]: change(d[key] as Item[K][]) }));
    };
    return {
      create: <K extends Resource>(key: K, body: object) =>
        attempt(async () => {
          changes.current++;
          const item = await api<Item[K]>(`/${key}`, 'POST', body);
          patch(key, (list) => (key === 'goals' ? [...list, item] : [item, ...list]));
        }),
      update: <K extends Resource>(key: K, id: number, body: object) =>
        attempt(async () => {
          changes.current++;
          const item = await api<Item[K]>(`/${key}/${id}`, 'PATCH', body);
          patch(key, (list) => list.map((x) => (x.id === id ? item : x)));
        }),
      remove: (key: Resource, id: number) =>
        attempt(async () => {
          changes.current++;
          await api(`/${key}/${id}`, 'DELETE');
          patch(key, (list) => list.filter((x) => x.id !== id));
        }),
    };
  }, [attempt]);

  // Reminders fire while the app is open. Each one is acknowledged on the server so it fires once.
  const firing = useRef(new Set<string>());
  useEffect(() => {
    const fire = (key: 'tasks' | 'notes', id: number, remindAt: string, text: string) => {
      const tag = `${key}:${id}:${remindAt}`;
      if (firing.current.has(tag)) return;
      firing.current.add(tag);
      notify(`Reminder: ${text}`, 'reminder');
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { new Notification('Reminder', { body: text, tag }); } catch { /* unsupported on this device */ }
      }
      void actions.update(key, id, { reminded: true });
    };
    for (const t of dueReminders(data.tasks.filter((x) => !x.completedAt), now)) fire('tasks', t.id, t.remindAt!, t.title);
    for (const n of dueReminders(data.notes, now)) fire('notes', n.id, n.remindAt!, n.body);
  }, [data.tasks, data.notes, now, actions, notify]);

  return {
    user, setUser, ...data, ...actions, status, reload: load, events, eventsError, eventsVersion,
    refreshEvents: () => setEventsVersion((v) => v + 1),
    weather, now, toasts, notify, dismiss, attempt,
  };
}

const Context = createContext<ReturnType<typeof useData> | null>(null);

export function DataProvider({ user, setUser, children }: { user: User; setUser: (u: User | null) => void; children: ReactNode }) {
  return <Context.Provider value={useData(user, setUser)}>{children}</Context.Provider>;
}

export function useStore() {
  return useContext(Context)!;
}
