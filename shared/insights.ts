import type { CalendarEvent, Goal, Note, Task } from './types.ts';

// All day boundaries are in the runtime's local time zone (the browser's, in the app).
const WEIGHT = { high: 3, medium: 2, low: 1 } as const;
const GOAL_WEIGHT = 2;
const DAY_MS = 86_400_000;

export function dayKey(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d);
}
export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function greeting(date: Date): string {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 17) return 'Good afternoon';
  if (h >= 17 && h < 22) return 'Good evening';
  return 'Still up';
}

export interface DayStats {
  date: string;
  /** 0 to 100, or null when nothing was planned that day */
  score: number | null;
  completed: number;
  planned: number;
}

/**
 * A day's plan is every task completed that day, plus every task that had already
 * been created, was due by the end of that day, and was still open when it ended,
 * plus that day's goals. The score is the priority-weighted share that got done.
 */
export function dayStats(day: Date, tasks: Task[], goals: Goal[]): DayStats {
  const start = startOfDay(day).getTime();
  const end = addDays(startOfDay(day), 1).getTime();
  const key = dayKey(day);
  let done = 0, total = 0, completed = 0, planned = 0;
  const add = (weight: number, isDone: boolean) => {
    planned++;
    total += weight;
    if (isDone) { completed++; done += weight; }
  };
  for (const t of tasks) {
    const completedAt = t.completedAt ? Date.parse(t.completedAt) : null;
    if (completedAt !== null && completedAt >= start && completedAt < end) add(WEIGHT[t.priority], true);
    else if (
      t.dueAt && Date.parse(t.dueAt) < end && Date.parse(t.createdAt) < end &&
      (completedAt === null || completedAt >= end)
    ) add(WEIGHT[t.priority], false);
  }
  for (const g of goals) if (g.date === key) add(GOAL_WEIGHT, g.done);
  return { date: key, score: total ? Math.round((done / total) * 100) : null, completed, planned };
}

/** Unfinished goals from the most recent earlier day that had any, minus ones already on today's list. */
export function goalsToCarryOver(goals: Goal[], today: string): Goal[] {
  const previous = goals.reduce((latest, g) => (g.date < today && g.date > latest ? g.date : latest), '');
  const have = new Set(goals.filter((g) => g.date === today).map((g) => g.title));
  return goals.filter((g) => g.date === previous && !g.done && !have.has(g.title));
}

/** Days in a row, up to today, with at least one task or goal finished. An unfinished today does not break it. */
export function streak(today: Date, tasks: Task[], goals: Goal[]): number {
  const active = new Set([
    ...tasks.filter((t) => t.completedAt).map((t) => dayKey(new Date(t.completedAt!))),
    ...goals.filter((g) => g.done).map((g) => g.date),
  ]);
  let day = startOfDay(today);
  if (!active.has(dayKey(day))) day = addDays(day, -1);
  let count = 0;
  for (; active.has(dayKey(day)); day = addDays(day, -1)) count++;
  return count;
}

export function weekStats(today: Date, tasks: Task[], goals: Goal[], days = 7): DayStats[] {
  return Array.from({ length: days }, (_, i) => dayStats(addDays(today, i - days + 1), tasks, goals));
}

export function completionRate(tasks: Task[]): { completed: number; pending: number; percent: number } {
  const completed = tasks.filter((t) => t.completedAt).length;
  return {
    completed,
    pending: tasks.length - completed,
    percent: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
  };
}

export function isOverdue(task: Task, now: Date): boolean {
  return !task.completedAt && !!task.dueAt && Date.parse(task.dueAt) < now.getTime();
}

/**
 * Open tasks, most urgent first: overdue, then due today, then priority, then earliest deadline.
 * Today's deadlines come before priority, so an undated "high" task cannot hide them.
 */
export function rankTasks(tasks: Task[], now: Date): Task[] {
  const due = (t: Task) => (t.dueAt ? Date.parse(t.dueAt) : Infinity);
  const endToday = addDays(startOfDay(now), 1).getTime();
  return tasks
    .filter((t) => !t.completedAt)
    .sort((a, b) =>
      Number(isOverdue(b, now)) - Number(isOverdue(a, now)) ||
      Number(due(b) < endToday) - Number(due(a) < endToday) ||
      WEIGHT[b.priority] - WEIGHT[a.priority] ||
      (due(a) === due(b) ? a.id - b.id : due(a) - due(b)),
    );
}

export function eventRange(e: CalendarEvent): [number, number] {
  return e.allDay
    ? [parseDay(e.start).getTime(), parseDay(e.end).getTime()]
    : [Date.parse(e.start), Date.parse(e.end)];
}

export function eventsOn(events: CalendarEvent[], day: Date): CalendarEvent[] {
  const start = startOfDay(day).getTime();
  const end = addDays(startOfDay(day), 1).getTime();
  return events
    .filter((e) => {
      const [s, f] = eventRange(e);
      return s < end && (f > start || s >= start);
    })
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || eventRange(a)[0] - eventRange(b)[0]);
}

/** Pairs of timed events that overlap. Back-to-back events do not conflict. */
export function findConflicts(events: CalendarEvent[]): [CalendarEvent, CalendarEvent][] {
  const timed = events.filter((e) => !e.allDay).sort((a, b) => eventRange(a)[0] - eventRange(b)[0]);
  const pairs: [CalendarEvent, CalendarEvent][] = [];
  timed.forEach((a, i) => {
    const [, aEnd] = eventRange(a);
    for (const b of timed.slice(i + 1)) {
      if (eventRange(b)[0] >= aEnd) break;
      pairs.push([a, b]);
    }
  });
  return pairs;
}

/** Greedy lane assignment so overlapping events sit side by side on a timeline. */
export function assignLanes(events: CalendarEvent[]): { event: CalendarEvent; lane: number }[] {
  const laneEnds: number[] = [];
  return events
    .filter((e) => !e.allDay)
    .sort((a, b) => eventRange(a)[0] - eventRange(b)[0])
    .map((event) => {
      const [s, f] = eventRange(event);
      let lane = laneEnds.findIndex((end) => end <= s);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = f;
      return { event, lane };
    });
}

export function dueReminders<T extends Pick<Task, 'remindAt' | 'remindedAt'>>(items: T[], now: Date): T[] {
  return items.filter((i) => i.remindAt && !i.remindedAt && Date.parse(i.remindAt) <= now.getTime());
}

export interface Briefing {
  summary: string;
  overdue: Task[];
  dueToday: Task[];
  upcoming: Task[];
  meetings: CalendarEvent[];
  conflicts: [CalendarEvent, CalendarEvent][];
  reminders: { key: string; text: string }[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildBriefing(now: Date, tasks: Task[], events: CalendarEvent[], notes: Note[]): Briefing {
  const open = rankTasks(tasks, now);
  const endToday = addDays(startOfDay(now), 1).getTime();
  const overdue = open.filter((t) => isOverdue(t, now));
  const dueIn = (from: number, to: number) =>
    open
      .filter((t) => t.dueAt && !isOverdue(t, now) && Date.parse(t.dueAt) >= from && Date.parse(t.dueAt) < to)
      .sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  const dueToday = dueIn(0, endToday);
  const upcoming = dueIn(endToday, now.getTime() + 7 * DAY_MS);
  const meetings = eventsOn(events, now);
  const conflicts = findConflicts(meetings);
  // Everything that came due today stays listed, whether or not its pop-up has already fired.
  const today = startOfDay(now).getTime();
  const cameDue = (at: string | null) => !!at && Date.parse(at) >= today && Date.parse(at) <= now.getTime();
  const reminders = [
    ...tasks.filter((t) => !t.completedAt && cameDue(t.remindAt)).map((t) => ({ key: `t${t.id}`, text: t.title })),
    ...notes.filter((n) => cameDue(n.remindAt)).map((n) => ({ key: `n${n.id}`, text: n.body })),
  ];

  const parts = [
    meetings.length ? plural(meetings.length, 'event') : 'No events',
    dueToday.length ? `${plural(dueToday.length, 'task')} due today` : `no ${overdue.length ? 'other ' : ''}tasks due today`,
  ];
  let summary = `${parts.join(' and ')}.`;
  if (overdue.length) summary += ` ${plural(overdue.length, 'task')} overdue.`;
  if (conflicts.length) summary += ` ${plural(conflicts.length, 'time conflict')} to sort out.`;
  if (open[0]) summary += ` Start with “${open[0].title}”.`;

  return { summary, overdue, dueToday, upcoming, meetings, conflicts, reminders };
}
