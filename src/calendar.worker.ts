import { expandCalendar } from '../shared/ics.ts';

self.onmessage = ({ data }: MessageEvent<{ ics: string; from: Date; to: Date; feed: { id: number; name: string } }>) => {
  try {
    self.postMessage({ events: expandCalendar(data.ics, data.from, data.to, data.feed) });
  } catch (err) {
    self.postMessage({ error: (err as Error).message });
  }
};
// The sender starts its time limit only once this file has loaded.
self.postMessage('ready');
