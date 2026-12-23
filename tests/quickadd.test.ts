import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextDue, parseQuickAdd } from '../shared/quickadd.ts';

// Wednesday 9 January 2030, 10:00 local time.
const now = new Date(2030, 0, 9, 10, 0);
const at = (day: number, hour = 23, minute = 59, month = 0) => new Date(2030, month, day, hour, minute).toISOString();
const parse = (s: string) => parseQuickAdd(s, now);

describe('parseQuickAdd', () => {
  it('reads priority, day and time', () => {
    assert.deepEqual(parse('Call mom tomorrow 5pm !high'), { title: 'Call mom', priority: 'high', dueAt: at(10, 17, 0), repeat: null });
    assert.deepEqual(parse('!low Tidy desk on friday at 14:30'), { title: 'Tidy desk', priority: 'low', dueAt: at(11, 14, 30), repeat: null });
  });
  it('handles relative days and weekday names', () => {
    assert.equal(parse('x today').dueAt, at(9));
    assert.equal(parse('x tonight').dueAt, at(9, 20, 0));
    assert.equal(parse('x in 2 weeks').dueAt, at(23));
    assert.equal(parse('x next week').dueAt, at(14));
    assert.equal(parse('x wed').dueAt, at(16));
  });
  it('moves a passed time to tomorrow', () => {
    assert.equal(parse('Stretch at 8').dueAt, at(10, 8, 0));
    assert.equal(parse('Stretch 11am').dueAt, at(9, 11, 0));
  });
  it('reads repeats, with weekdays skipping weekends', () => {
    assert.deepEqual([parse('Standup 9:15am every weekday').repeat, parse('Standup 9:15am every weekday').title], ['weekdays', 'Standup']);
    assert.equal(parse('Water plants weekly').repeat, 'weekly');
  });
  it('leaves ordinary titles alone', () => {
    for (const title of ['Review the today page', 'Buy 2 lamps', 'Read chapter 5', 'Plan tomorrow’s agenda', 'tomorrow', 'Meet at 25pm']) {
      assert.deepEqual(parse(title), { title, priority: 'medium', dueAt: null, repeat: null }, title);
    }
  });
});

describe('nextDue', () => {
  it('steps past now, not just past the old deadline', () => {
    assert.equal(nextDue(at(1, 9, 0), 'daily', now).toISOString(), at(10, 9, 0));
    assert.equal(nextDue(at(9, 9, 0), 'weekly', now).toISOString(), at(16, 9, 0));
    assert.equal(nextDue(at(11, 9, 0), 'weekdays', now).toISOString(), at(14, 9, 0));
  });
  it('keeps the day of the month where it can', () => {
    const jan31 = at(31, 9, 0);
    assert.equal(nextDue(jan31, 'monthly', new Date(2030, 1, 1)).toISOString(), at(28, 9, 0, 1));
    assert.equal(nextDue(jan31, 'monthly', new Date(2030, 2, 1)).toISOString(), at(31, 9, 0, 2));
  });
});
