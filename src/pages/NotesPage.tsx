import { Pencil, Pin } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Note, NoteKind } from '../../shared/types.ts';
import { Capture } from '../components/Capture.tsx';
import { DeleteButton, Empty, Field, HALF_TYPED, halfTyped, Modal, Panel, Segmented } from '../components/ui.tsx';
import { fromLocalInput, toLocalInput, when } from '../format.ts';
import { useStore } from '../store.tsx';

const KIND = { note: 'Note', idea: 'Idea', reminder: 'Reminder', info: 'Info' } as const;
const FILTERS = [['all', 'All'], ['note', 'Notes'], ['idea', 'Ideas'], ['reminder', 'Reminders'], ['info', 'Info']] as const;

function NoteDialog({ note, onClose }: { note: Note; onClose: () => void }) {
  const { update } = useStore();
  const [body, setBody] = useState(note.body);
  const [kind, setKind] = useState<NoteKind>(note.kind);
  const [remind, setRemind] = useState(toLocalInput(note.remindAt));
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return setError('A note can’t be empty.');
    if (halfTyped(e.currentTarget as HTMLFormElement)) return setError(HALF_TYPED);
    if (await update('notes', note.id, { body, kind, remindAt: fromLocalInput(remind) })) onClose();
  }
  return (
    <Modal title="Edit note" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Text"><textarea data-autofocus rows={6} value={body} maxLength={10_000} onChange={(e) => setBody(e.target.value)} /></Field>
        <Field label="Kind">
          <select value={kind} onChange={(e) => setKind(e.target.value as NoteKind)}>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Remind me"><input type="datetime-local" value={remind} onChange={(e) => setRemind(e.target.value)} /></Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn primary">Save changes</button>
      </form>
    </Modal>
  );
}

export function NotesPage() {
  const { notes, update, remove } = useStore();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Note | null>(null);
  const needle = query.trim().toLowerCase();
  const visible = notes
    .filter((n) => (filter === 'all' || n.kind === filter) && n.body.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

  return (
    <>
      <header className="page-head"><h1>Notes</h1></header>
      <Panel title="Quick capture"><Capture initial="note" /></Panel>
      <div className="toolbar">
        <Segmented label="Show" value={filter} options={FILTERS} onChange={setFilter} />
        <input type="search" aria-label="Search notes" placeholder="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {!visible.length && <Empty>{notes.length ? 'No notes match.' : 'Nothing saved yet. Capture a thought above.'}</Empty>}
      <ul className="notes">
        {visible.map((n) => (
          <li key={n.id} className={`note ${n.kind}`}>
            <p>{n.body}</p>
            <div className="meta">
              <span>{KIND[n.kind]}</span>
              <span>{n.remindAt ? `Reminder ${when(n.remindAt)}` : when(n.updatedAt)}</span>
            </div>
            <div className="row note-actions">
              <button type="button" className="icon-btn" aria-label={n.pinned ? 'Unpin note' : 'Pin note'} aria-pressed={n.pinned}
                onClick={() => void update('notes', n.id, { pinned: !n.pinned })}><Pin size={16} fill={n.pinned ? 'currentColor' : 'none'} /></button>
              <button type="button" className="icon-btn" aria-label="Edit note" onClick={() => setEditing(n)}><Pencil size={16} /></button>
              <DeleteButton label="note" onDelete={() => void remove('notes', n.id)} />
            </div>
          </li>
        ))}
      </ul>
      {editing && <NoteDialog note={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
