// Turns "Call mom tomorrow 5pm !high" into a task. Date and repeat words are only read from the
// END of the line, so a title such as "Review the today page" is left alone.
import { addDays, startOfDay } from './insights.ts';
import type { Priority, Repeat } from './types.ts';

export interface QuickTask { title: string; priority: Priority; dueAt: string | null; repeat: Repeat | null }

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const PRIORITIES: Record<string, Priority> = { high: 'high', h: 'high', med: 'medium', medium: 'medium', m: 'medium', low: 'low', l: 'low' };
const REPEATS: [RegExp, Repeat][] = [
  [/(^|\s)(every ?day|daily)$/i, 'daily'],
  [/(^|\s)(every weekday|on weekdays)$/i, 'weekdays'],
  [/(^|\s)(every week|weekly)$/i, 'weekly'],
  [/(^|\s)(every month|monthly)$/i, 'monthly'],
];
// A bare number is never a time: it needs "am"/"pm", minutes, or "at".
const TIME = /(^|\s)(?:(?:at )?(\d{1,2})(?::([0-5]\d))? ?(am|pm)|(?:at )?([01]?\d|2[0-3]):([0-5]\d)|at ([01]?\d|2[0-3]))$/i;
const DAY = new RegExp(
  `(^|\\s)(?:(?:on|by|due) )?(today|tonight|tomorrow|next week|in (\\d{1,3}) (day|week)s?|(next )?(${WEEKDAYS.map((d) => `${d}|${d.slice(0, 3)}`).join('|')}))$`,
  'i',
);

export function parseQuickAdd(input: string, now: Date): QuickTask {
  let priority: Priority = 'medium';
  let text = input.replace(/(^|\s)!(high|medium|med|low|h|m|l)(?=\s|$)/gi, (_all, space: string, p: string) => {
    priority = PRIORITIES[p.toLowerCase()]!;
    return space;
  });
  text = text.replace(/\s+/g, ' ').trim();

  let repeat: Repeat | null = null;
  let day: Date | null = null;
  let time: [number, number] | null = null;
  for (let found = true; found; ) {
    found = false;
    const take = (match: RegExpExecArray): void => {
      text = text.slice(0, match.index).trim();
      found = true;
    };
    const rule: [RegExp, Repeat] | false | undefined = !repeat && REPEATS.find(([re]) => re.test(text));
    if (rule) {
      repeat = rule[1];
      take(rule[0].exec(text)!);
      continue;
    }
    const t: RegExpExecArray | false | null = !time && TIME.exec(text);
    if (t) {
      let hour: number = Number(t[2] ?? t[5] ?? t[7]);
      const half = t[4]?.toLowerCase();
      if (half && (hour < 1 || hour > 12)) break;
      if (half) hour = (hour % 12) + (half === 'pm' ? 12 : 0);
      time = [hour, Number(t[3] ?? t[6] ?? 0)];
      take(t);
      continue;
    }
    const d = !day && DAY.exec(text);
    if (d) {
      const word = d[2]!.toLowerCase();
      const today = startOfDay(now);
      if (word === 'today' || word === 'tonight') day = today;
      else if (word === 'tomorrow') day = addDays(today, 1);
      else if (word === 'next week') day = addDays(today, ((8 - today.getDay()) % 7) || 7);
      else if (d[3]) day = addDays(today, Number(d[3]) * (d[4]!.toLowerCase() === 'week' ? 7 : 1));
      else {
        const wanted = WEEKDAYS.findIndex((w) => w.startsWith(d[6]!.toLowerCase()));
        day = addDays(today, ((wanted - today.getDay() + 7) % 7) || 7);
      }
      if (word === 'tonight' && !time) time = [20, 0];
      take(d);
    }
  }

  // A line made only of date words is a title, not an empty task.
  if (!text) return { title: input.trim(), priority, dueAt: null, repeat: null };

  let dueAt: string | null = null;
  if (day || time || repeat) {
    const due = new Date(day ?? startOfDay(now));
    due.setHours(...(time ?? [23, 59]), 0, 0);
    if (!day && due <= now) due.setDate(due.getDate() + 1);
    if (repeat === 'weekdays') while (due.getDay() === 0 || due.getDay() === 6) due.setDate(due.getDate() + 1);
    dueAt = due.toISOString();
  }
  return { title: text, priority, dueAt, repeat };
}

/** The next deadline of a repeating task: the first step past both the old one and now. */
export function nextDue(dueAt: string | null, repeat: Repeat, now: Date): Date {
  const start = dueAt ? new Date(dueAt) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
  for (let step = 1; ; step++) {
    const next = new Date(start);
    if (repeat === 'monthly') {
      next.setMonth(start.getMonth() + step, 1);
      // Counted from the starting day, so skipping several months at once does not drift.
      next.setDate(Math.min(start.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
    } else next.setDate(start.getDate() + step * (repeat === 'weekly' ? 7 : 1));
    if (repeat === 'weekdays' && (next.getDay() === 0 || next.getDay() === 6)) continue;
    if (next > now) return next;
  }
}
