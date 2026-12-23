import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { expandCalendar } from '../shared/ics.ts';
import { checkFeedUrl, isPublicAddress } from '../supabase/functions/app/net.ts';

const calendar = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n');
const vevent = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const feed = { id: 1, name: 'Work' };
const window = [new Date('2030-01-07T00:00:00Z'), new Date('2030-01-14T00:00:00Z')] as const;

describe('expandCalendar', () => {
  it('expands recurrences, honouring exceptions and overrides', () => {
    const ics = calendar(
      vevent('UID:a', 'SUMMARY:Standup', 'DTSTART:20300101T090000Z', 'DTEND:20300101T091500Z', 'RRULE:FREQ=DAILY', 'EXDATE:20300108T090000Z'),
      vevent('UID:a', 'SUMMARY:Standup moved', 'RECURRENCE-ID:20300109T090000Z', 'DTSTART:20300109T140000Z', 'DTEND:20300109T141500Z'),
    );
    const events = expandCalendar(ics, ...window, feed);
    assert.equal(events.length, 6);
    assert.ok(!events.some((e) => e.start.startsWith('2030-01-08')));
    assert.equal(events.find((e) => e.title === 'Standup moved')?.start, '2030-01-09T14:00:00.000Z');
  });
  it('converts zoned times using the embedded time zone', () => {
    const zone = ['BEGIN:VTIMEZONE', 'TZID:Test/Plus2', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0200', 'END:STANDARD', 'END:VTIMEZONE'].join('\r\n');
    const ics = calendar(zone, vevent('UID:z', 'DTSTART;TZID=Test/Plus2:20300108T120000', 'DTEND;TZID=Test/Plus2:20300108T130000'));
    assert.equal(expandCalendar(ics, ...window, feed)[0]?.start, '2030-01-08T10:00:00.000Z');
  });
  it('keeps all-day events as dates and drops cancelled ones', () => {
    const ics = calendar(
      vevent('UID:d', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20300110'),
      vevent('UID:c', 'STATUS:CANCELLED', 'DTSTART:20300110T100000Z'),
    );
    const events = expandCalendar(ics, ...window, feed);
    assert.equal(events.length, 1);
    assert.deepEqual([events[0]!.start, events[0]!.end, events[0]!.allDay], ['2030-01-10', '2030-01-11', true]);
  });
  it('rejects text that is not a calendar', () => {
    assert.throws(() => expandCalendar('<html>', ...window, feed), /not a valid/);
  });
});

describe('feed address safety', () => {
  it('blocks private and reserved addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '169.254.169.254', '172.20.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::']) {
      assert.equal(isPublicAddress(ip), false, ip);
    }
    assert.equal(isPublicAddress('93.184.215.14'), true);
    assert.equal(isPublicAddress('2606:4700::1111'), true);
  });
  it('accepts https and webcal only', () => {
    assert.equal(checkFeedUrl('webcal://example.com/a.ics').protocol, 'https:');
    for (const bad of ['http://example.com/a.ics', 'file:///etc/passwd', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://2130706433/', 'https://u:p@example.com/', 'nonsense']) {
      assert.throws(() => checkFeedUrl(bad), Error, bad);
    }
  });
});
