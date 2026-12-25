import type { CalendarEvent } from '../shared/types.ts';

const LIMIT_MS = 5000;

/**
 * A calendar file is written by someone else, and some repeat rules never finish expanding,
 * so it is read in a worker that can be stopped.
 */
export function readCalendar(ics: string, from: Date, to: Date, feed: { id: number; name: string }): Promise<CalendarEvent[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./calendar.worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { clearTimeout(timer); worker.terminate(); };
    worker.onmessage = ({ data }) => {
      if (data === 'ready') {
        timer = setTimeout(() => {
          stop();
          reject(new Error('This calendar takes too long to read. It may have a repeat rule that never ends.'));
        }, LIMIT_MS);
        worker.postMessage({ ics, from, to, feed });
        return;
      }
      stop();
      if (data.error) reject(new Error(data.error));
      else resolve(data.events);
    };
    worker.onerror = () => { stop(); reject(new Error('The calendar could not be read')); };
  });
}
