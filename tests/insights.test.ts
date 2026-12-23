import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assignLanes, buildBriefing, completionRate, dayKey, dayStats, dueReminders, eventsOn, findConflicts, goalsToCarryOver, greeting, rankTasks, streak, weekStats,
} from '../shared/insights.ts';
import type { CalendarEvent, Task } from '../shared/types.ts';

const at = (day: number, hour = 9, minute = 0) => new Date(2030, 0, day, hour, minute);
const iso = (day: number, hour = 9, minute = 0) => at(day, hour, minute).toISOString();
const task = (over: Partial<Task>): Task => ({
  id: 1, title: 't', notes: '', priority: 'medium', dueAt: null, remindAt: null, remindedAt: null, completedAt: null, createdAt: iso(1), repeat: null, ...over,
});
const event = (id: string, start: string, end: string, allDay = false): CalendarEvent => ({
  id, title: id, start, end, allDay, location: '', feedId: null, calendar: 'x',
});

describe('greeting', () => {
  it('follows the time of day', () => {
    assert.equal(greeting(at(1, 5)), 'Good morning');
    assert.equal(greeting(at(1, 12)), 'Good afternoon');
    assert.equal(greeting(at(1, 17)), 'Good evening');
    assert.equal(greeting(at(1, 2)), 'Still up');
  });
});

describe('dayStats', () => {
  it('has no score when nothing is planned', () => {
    assert.equal(dayStats(at(5), [task({})], []).score, null);
  });
  it('weights by priority and counts goals', () => {
    const tasks = [
      task({ id: 1, priority: 'high', completedAt: iso(5, 10) }),
      task({ id: 2, priority: 'low', dueAt: iso(5, 18) }),
    ];
    const stats = dayStats(at(5), tasks, [{ id: 1, date: dayKey(at(5)), title: 'g', done: false }]);
    assert.deepEqual([stats.score, stats.completed, stats.planned], [50, 1, 3]);
  });
  it('keeps history: a task finished later was still pending that day', () => {
    const tasks = [task({ dueAt: iso(3), completedAt: iso(5) })];
    assert.equal(dayStats(at(3), tasks, []).score, 0);
    assert.equal(dayStats(at(5), tasks, []).score, 100);
    assert.equal(dayStats(at(6), tasks, []).planned, 0);
  });
  it('ignores tasks that did not exist yet', () => {
    assert.equal(dayStats(at(2), [task({ dueAt: iso(1), createdAt: iso(4) })], []).planned, 0);
  });
  it('returns a week oldest first', () => {
    const week = weekStats(at(10), [], []);
    assert.deepEqual([week.length, week[0]!.date, week[6]!.date], [7, '2030-01-04', '2030-01-10']);
  });
});

describe('streak', () => {
  const done = (day: number) => task({ completedAt: iso(day) });
  it('counts days in a row with something finished, not breaking before today is over', () => {
    assert.equal(streak(at(10), [done(8), done(9), done(10)], []), 3);
    assert.equal(streak(at(10), [done(8), done(9)], []), 2);
    assert.equal(streak(at(10), [done(7)], []), 0);
    assert.equal(streak(at(10), [], [{ id: 1, date: dayKey(at(10)), title: 'g', done: true }]), 1);
  });
});

describe('goalsToCarryOver', () => {
  const goal = (id: number, date: string, title: string, done = false) => ({ id, date, title, done });
  it('offers the last day’s unfinished goals that are not on today’s list', () => {
    const goals = [
      goal(1, '2030-01-01', 'ancient'),
      goal(2, '2030-01-04', 'finished', true),
      goal(3, '2030-01-04', 'open'),
      goal(4, '2030-01-04', 'already moved'),
      goal(5, '2030-01-07', 'already moved'),
    ];
    assert.deepEqual(goalsToCarryOver(goals, '2030-01-07').map((g) => g.title), ['open']);
    assert.deepEqual(goalsToCarryOver([], '2030-01-07'), []);
  });
});

describe('tasks', () => {
  it('ranks overdue, then priority, then deadline', () => {
    const ranked = rankTasks([
      task({ id: 1, priority: 'low', dueAt: iso(1) }),
      task({ id: 2, priority: 'high' }),
      task({ id: 3, priority: 'high', dueAt: iso(20) }),
      task({ id: 4, completedAt: iso(2) }),
    ], at(10));
    assert.deepEqual(ranked.map((t) => t.id), [1, 3, 2]);
  });
  it('puts a deadline today ahead of higher priority work that is not due', () => {
    const ranked = rankTasks([
      task({ id: 1, priority: 'high' }),
      task({ id: 2, priority: 'high', dueAt: iso(20) }),
      task({ id: 3, priority: 'low', dueAt: iso(10, 17) }),
    ], at(10));
    assert.deepEqual(ranked.map((t) => t.id), [3, 2, 1]);
  });
  it('handles an empty completion rate', () => {
    assert.equal(completionRate([]).percent, 0);
    assert.equal(completionRate([task({ completedAt: iso(1) }), task({}), task({})]).percent, 33);
  });
  it('fires each reminder once', () => {
    const items = [{ remindAt: iso(1), remindedAt: null }, { remindAt: iso(1), remindedAt: iso(1) }, { remindAt: iso(9), remindedAt: null }];
    assert.equal(dueReminders(items, at(2)).length, 1);
  });
});

describe('calendar', () => {
  const a = event('a', iso(5, 9), iso(5, 10));
  const b = event('b', iso(5, 9, 30), iso(5, 11));
  const c = event('c', iso(5, 11), iso(5, 12));
  const allDay = event('d', '2030-01-05', '2030-01-06', true);

  it('finds overlaps but not back-to-back or all-day events', () => {
    assert.deepEqual(findConflicts([c, b, a, allDay]).map(([x, y]) => x.id + y.id), ['ab']);
  });
  it('places overlapping events in separate lanes', () => {
    assert.deepEqual(assignLanes([a, b, c]).map((p) => p.lane), [0, 1, 0]);
  });
  it('treats all-day ends as exclusive', () => {
    assert.equal(eventsOn([allDay], at(5)).length, 1);
    assert.equal(eventsOn([allDay], at(6)).length, 0);
  });
  it('shows an overnight event on both days', () => {
    const night = event('n', iso(5, 23), iso(6, 1));
    assert.equal(eventsOn([night], at(5)).length + eventsOn([night], at(6)).length, 2);
  });
  it('keeps today’s reminders in the briefing after they fired', () => {
    const tasks = [
      task({ title: 'fired', remindAt: iso(5, 7), remindedAt: iso(5, 7) }),
      task({ id: 2, title: 'later', remindAt: iso(5, 20) }),
      task({ id: 3, title: 'old', remindAt: iso(3), remindedAt: iso(3) }),
    ];
    assert.deepEqual(buildBriefing(at(5, 8), tasks, [], []).reminders.map((r) => r.text), ['fired']);
  });
  it('summarises the day', () => {
    const brief = buildBriefing(at(5, 8), [task({ title: 'Ship', dueAt: iso(4) }), task({ id: 2, dueAt: iso(7) })], [a, b], []);
    assert.equal(brief.overdue.length, 1);
    assert.equal(brief.upcoming.length, 1);
    assert.match(brief.summary, /2 events.*1 task overdue.*1 time conflict.*“Ship”/);
  });
});
