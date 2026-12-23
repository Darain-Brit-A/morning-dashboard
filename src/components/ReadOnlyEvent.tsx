import type { CalendarEvent } from '../../shared/types.ts';
import { eventTime, relativeDay } from '../format.ts';
import { eventRange } from '../../shared/insights.ts';
import { Modal } from './ui.tsx';

export function ReadOnlyEvent({ event, onClose }: { event: CalendarEvent; onClose: () => void }) {
  return (
    <Modal title={event.title} onClose={onClose}>
      <p>{relativeDay(new Date(eventRange(event)[0]))}, {eventTime(event)}</p>
      {event.location && <p>{event.location}</p>}
      <p className="muted">From {event.calendar}. Edit it in that calendar and it will update here.</p>
    </Modal>
  );
}
