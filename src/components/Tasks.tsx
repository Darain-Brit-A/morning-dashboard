import { Bell, Check, Pencil, Repeat as RepeatIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { isOverdue } from '../../shared/insights.ts';
import type { Priority, Repeat, Task } from '../../shared/types.ts';
import { fromLocalInput, toLocalInput, when } from '../format.ts';
import { useStore } from '../store.tsx';
import { DeleteButton, Empty, Field, Modal } from './ui.tsx';

export const PRIORITY = { high: 'High', medium: 'Medium', low: 'Low' } as const;
export const REPEAT = { daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week', monthly: 'Every month' } as const;

export function CheckButton({ done, label, onToggle }: { done: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={label} className="check" onClick={onToggle}>
      <Check size={14} strokeWidth={3} />
    </button>
  );
}

export function TaskList({ tasks, empty, compact = false }: { tasks: Task[]; empty: string; compact?: boolean }) {
  const { update, remove, reload, now } = useStore();
  async function toggle(t: Task) {
    // Finishing a repeating task adds the next one, which has to be fetched.
    if ((await update('tasks', t.id, { completed: !t.completedAt })) && t.repeat && !t.completedAt) await reload();
  }
  const [editing, setEditing] = useState<Task | null>(null);
  if (!tasks.length) return <Empty>{empty}</Empty>;
  return (
    <>
      <ul className="list">
        {tasks.map((t) => (
          <li key={t.id} className={`item ${t.completedAt ? 'done' : ''}`}>
            <CheckButton done={!!t.completedAt} label={`Complete ${t.title}`} onToggle={() => void toggle(t)} />
            <div className="grow">
              <div className="item-title">{t.title}</div>
              <div className="meta">
                <span className={`priority ${t.priority}`}>{PRIORITY[t.priority]}</span>
                {t.dueAt && (
                  <span className={isOverdue(t, now) ? 'late' : ''}>{isOverdue(t, now) ? 'Overdue: ' : 'Due '}{when(t.dueAt, now)}</span>
                )}
                {t.repeat && <span><RepeatIcon size={12} /> {REPEAT[t.repeat]}</span>}
                {t.remindAt && !t.remindedAt && !t.completedAt && <span><Bell size={12} /> {when(t.remindAt, now)}</span>}
              </div>
              {!compact && t.notes && <p className="item-notes">{t.notes}</p>}
            </div>
            <button type="button" className="icon-btn" aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)}><Pencil size={16} /></button>
            {!compact && <DeleteButton label={t.title} onDelete={() => void remove('tasks', t.id)} />}
          </li>
        ))}
      </ul>
      {editing && <TaskDialog task={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

export function TaskDialog({ task, onClose }: { task?: Task; onClose: () => void }) {
  const { create, update } = useStore();
  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium');
  const [due, setDue] = useState(toLocalInput(task?.dueAt ?? null));
  const [remind, setRemind] = useState(toLocalInput(task?.remindAt ?? null));
  const [repeat, setRepeat] = useState<Repeat | ''>(task?.repeat ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError('Give the task a title.');
    setBusy(true);
    const body = { title, notes, priority, dueAt: fromLocalInput(due), remindAt: fromLocalInput(remind), repeat: repeat || null };
    const ok = task ? await update('tasks', task.id, body) : await create('tasks', body);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal title={task ? 'Edit task' : 'New task'} onClose={onClose}>
      <form onSubmit={submit} className="stack" noValidate>
        <Field label="Title">
          <input data-autofocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-invalid={!!error} />
        </Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Field label="Details"><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></Field>
        <Field label="Priority">
          <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
        </Field>
        <div className="row wrap">
          <Field label="Deadline"><input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Remind me"><input type="datetime-local" value={remind} onChange={(e) => setRemind(e.target.value)} /></Field>
        </div>
        <Field label="Repeat">
          <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat | '')}>
            <option value="">Does not repeat</option>
            {Object.entries(REPEAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <button className="btn primary" disabled={busy}>{task ? 'Save changes' : 'Add task'}</button>
      </form>
    </Modal>
  );
}
