import { Plus } from 'lucide-react';
import { useState } from 'react';
import { addDays, completionRate, isOverdue, rankTasks, startOfDay } from '../../shared/insights.ts';
import { TaskDialog, TaskList } from '../components/Tasks.tsx';
import { Segmented } from '../components/ui.tsx';
import { useStore } from '../store.tsx';

const VIEWS = [['open', 'Open'], ['today', 'Due today'], ['overdue', 'Overdue'], ['done', 'Completed']] as const;

export function TasksPage() {
  const { tasks, now } = useStore();
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('open');
  const [priority, setPriority] = useState('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const rate = completionRate(tasks);
  const endToday = addDays(startOfDay(now), 1).getTime();

  const source = view === 'done'
    ? tasks.filter((t) => t.completedAt).sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))
    : rankTasks(tasks, now).filter((t) => {
        if (view === 'overdue') return isOverdue(t, now);
        if (view === 'today') return !!t.dueAt && Date.parse(t.dueAt) >= startOfDay(now).getTime() && Date.parse(t.dueAt) < endToday;
        return true;
      });
  const needle = query.trim().toLowerCase();
  const visible = source.filter((t) =>
    (priority === 'all' || t.priority === priority) && `${t.title} ${t.notes}`.toLowerCase().includes(needle));

  return (
    <>
      <header className="page-head">
        <h1>Tasks</h1>
        <button type="button" className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> New task</button>
      </header>
      <div className="progress-block">
        <div className="row between">
          <span><strong>{rate.percent}%</strong> complete</span>
          <span className="muted">{rate.completed} done, {rate.pending} to go</span>
        </div>
        <progress value={rate.percent} max={100} aria-label="Task completion" />
      </div>
      <div className="toolbar">
        <Segmented label="Show" value={view} options={VIEWS} onChange={setView} />
        <select aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="all">All priorities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
        </select>
        <input type="search" aria-label="Search tasks" placeholder="Search tasks" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <section className="panel">
        <TaskList tasks={visible} empty={tasks.length ? 'No tasks match this view.' : 'No tasks yet. Add your first one.'} />
      </section>
      {adding && <TaskDialog onClose={() => setAdding(false)} />}
    </>
  );
}
