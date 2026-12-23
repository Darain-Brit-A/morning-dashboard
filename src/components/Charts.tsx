import { useState } from 'react';
import { parseDay, type DayStats } from '../../shared/insights.ts';

const weekday = (key: string) => parseDay(key).toLocaleDateString([], { weekday: 'short' });
const dayLabel = (key: string) => parseDay(key).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });

export function ScoreRing({ score }: { score: number | null }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 120 120" className="ring" role="img" aria-label={score === null ? 'No score yet' : `Productivity score ${score} out of 100`}>
      <circle cx="60" cy="60" r={r} className="ring-track" />
      {!!score && <circle cx="60" cy="60" r={r} className="ring-value" strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 60 60)" />}
      <text x="60" y="62" textAnchor="middle" dominantBaseline="middle">{score ?? '–'}</text>
    </svg>
  );
}

/**
 * One column per day against a single axis. `value` fills the column; `ghost`
 * (same unit) draws the faint target behind it.
 */
export function Columns({ title, stats, max, value, ghost, format }: {
  title: string; stats: DayStats[]; max: number;
  value: (d: DayStats) => number | null; ghost?: (d: DayStats) => number; format: (d: DayStats) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const pct = (n: number) => `${(n / max) * 100}%`;
  const dense = stats.length > 10;
  return (
    <figure className="chart">
      <div className="plot" role="list" aria-label={title} onMouseLeave={() => setActive(null)}>
        <span className="grid" style={{ bottom: '100%' }}>{max}</span>
        <span className="grid" style={{ bottom: '50%' }}>{max / 2}</span>
        {stats.map((d, i) => {
          const v = value(d);
          return (
            <div key={d.date} className="col" role="listitem" tabIndex={0} aria-label={`${dayLabel(d.date)}: ${format(d)}`}
              onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
              <div className="bar-space">
                {ghost && ghost(d) > 0 && <div className="bar ghost" style={{ height: pct(ghost(d)) }} />}
                {v !== null && v > 0 && <div className="bar" style={{ height: pct(v) }} />}
              </div>
              <span className="col-label">{dense ? (i % 5 === (stats.length - 1) % 5 ? parseDay(d.date).getDate() : '') : weekday(d.date)}</span>
              {active === i && (
                <div className={`tooltip ${i > stats.length / 2 ? 'flip' : ''}`}>
                  <strong>{format(d)}</strong>
                  <span>{dayLabel(d.date)}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </figure>
  );
}
