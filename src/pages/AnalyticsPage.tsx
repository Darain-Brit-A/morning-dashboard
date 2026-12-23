import { useState } from 'react';
import { completionRate, parseDay, weekStats, type DayStats } from '../../shared/insights.ts';
import { Columns, ScoreRing } from '../components/Charts.tsx';
import { Panel, Segmented } from '../components/ui.tsx';
import { relativeDay } from '../format.ts';
import { useStore } from '../store.tsx';

const RANGES = [['7', '7 days'], ['30', '30 days']] as const;

const average = (list: DayStats[]) => {
  const scored = list.filter((d) => d.score !== null);
  return scored.length ? Math.round(scored.reduce((sum, d) => sum + d.score!, 0) / scored.length) : null;
};

export function AnalyticsPage() {
  const { tasks, goals, now } = useStore();
  const [range, setRange] = useState<'7' | '30'>('7');
  const days = Number(range);
  const both = weekStats(now, tasks, goals, days * 2);
  const stats = both.slice(days);
  const today = stats[stats.length - 1]!;
  const avg = average(stats);
  const before = average(both.slice(0, days));
  const done = stats.reduce((n, d) => n + d.completed, 0);
  const rate = completionRate(tasks);
  const maxItems = Math.max(4, ...stats.map((d) => d.planned));
  const axis = Math.ceil(maxItems / 4) * 4;
  const byPriority = (['high', 'medium', 'low'] as const).map((p) => ({ p, ...completionRate(tasks.filter((t) => t.priority === p)) }));

  return (
    <>
      <header className="page-head">
        <h1>Analytics</h1>
        <Segmented label="Range" value={range} options={RANGES} onChange={setRange} />
      </header>
      <div className="figures">
        <div className="figure">
          <ScoreRing score={today.score} />
          <span>Today’s score</span>
        </div>
        <div className="figure">
          <strong>{avg ?? '–'}</strong>
          <span>Average score</span>
          <small className="muted">
            {avg === null || before === null ? 'No earlier period to compare' : `${avg >= before ? 'Up' : 'Down'} ${Math.abs(avg - before)} from the ${days} days before`}
          </small>
        </div>
        <div className="figure">
          <strong>{done}</strong>
          <span>Items completed</span>
          <small className="muted">In the last {days} days</small>
        </div>
      </div>

      <Panel title="Productivity score">
        <Columns title="Productivity score by day" stats={stats} max={100} value={(d) => d.score}
          format={(d) => (d.score === null ? 'Nothing planned' : `Score ${d.score}`)} />
      </Panel>
      <Panel title="Done and planned">
        <p className="legend"><span><i className="swatch" /> Completed</span><span><i className="swatch ghost" /> Planned</span></p>
        <Columns title="Items completed and planned by day" stats={stats} max={axis} value={(d) => d.completed} ghost={(d) => d.planned}
          format={(d) => `${d.completed} of ${d.planned} done`} />
      </Panel>

      <div className="columns even">
        <Panel title="Tasks by priority">
          <p><strong>{rate.completed}</strong> completed, <strong>{rate.pending}</strong> pending</p>
          {byPriority.map(({ p, completed, pending, percent }) => (
            <div key={p} className="progress-block">
              <div className="row between">
                <span className={`priority ${p}`}>{p[0]!.toUpperCase() + p.slice(1)}</span>
                <span className="muted">{completed} of {completed + pending}</span>
              </div>
              <progress value={percent} max={100} aria-label={`${p} priority completion`} />
            </div>
          ))}
        </Panel>
        <Panel title="Day by day">
          <div className="table-scroll">
            <table>
              <thead><tr><th>Day</th><th>Score</th><th>Done</th><th>Planned</th></tr></thead>
              <tbody>
                {[...stats].reverse().map((d) => (
                  <tr key={d.date}><td>{relativeDay(parseDay(d.date), now)}</td><td>{d.score ?? '–'}</td><td>{d.completed}</td><td>{d.planned}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
      <p className="hint">Scores are calculated from your tasks and goals. Deleting a task also removes it from past days.</p>
    </>
  );
}
