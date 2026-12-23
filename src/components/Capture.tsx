import { useState, type FormEvent } from 'react';
import type { NoteKind } from '../../shared/types.ts';
import { fromLocalInput } from '../format.ts';
import { useStore } from '../store.tsx';
import { Field, Segmented } from './ui.tsx';

export type CaptureKind = 'task' | NoteKind;
const KINDS = [['task', 'Task'], ['note', 'Note'], ['idea', 'Idea'], ['reminder', 'Reminder'], ['info', 'Info']] as const;

export function Capture({ initial = 'note', onSaved }: { initial?: CaptureKind; onSaved?: () => void }) {
  const { create, notify } = useStore();
  const [kind, setKind] = useState<CaptureKind>(initial);
  const [body, setBody] = useState('');
  const [remind, setRemind] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const label = KINDS.find(([k]) => k === kind)![1];

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = body.trim();
    if (!value) return setError('Write something first.');
    if (kind === 'reminder' && !remind) return setError('Choose when to be reminded.');
    if (kind === 'task' && value.length > 200) return setError('Task titles are limited to 200 characters.');
    setError('');
    setBusy(true);
    const ok = kind === 'task'
      ? await create('tasks', { title: value })
      : await create('notes', { kind, body: value, remindAt: kind === 'reminder' ? fromLocalInput(remind) : null });
    setBusy(false);
    if (!ok) return;
    setBody('');
    setRemind('');
    notify(`${label} saved`);
    onSaved?.();
  }

  return (
    <form onSubmit={submit} className="stack" noValidate>
      <Segmented label="Kind" value={kind} options={KINDS} onChange={setKind} />
      <textarea data-autofocus rows={3} aria-label="Capture text" placeholder="What’s on your mind?" value={body} maxLength={10_000}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form!.requestSubmit(); }} />
      {kind === 'reminder' && <Field label="Remind me"><input type="datetime-local" value={remind} onChange={(e) => setRemind(e.target.value)} /></Field>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="row between">
        <span className="hint">Ctrl + Enter saves</span>
        <button className="btn primary" disabled={busy}>Save {label.toLowerCase()}</button>
      </div>
    </form>
  );
}
